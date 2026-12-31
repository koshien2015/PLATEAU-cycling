"""実機（BLE）のバイクと心拍計。通知を受け取るだけで、機器の設定は書き込まない。

バイクと心拍計は互いに関係なくつなぎ、切れたら自動でつなぎ直す。
"""

from __future__ import annotations

import asyncio
import math
import time
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from typing import Any, Literal

from bleak import BleakClient, BleakScanner
from bleak.exc import BleakError

from .base import ConnState, Reading, ReadingKind
from .known import NAME_ONLY, KnownDevices
from .parsers import (
    CrankSample,
    ParseError,
    cadence_from_crank,
    parse_csc,
    parse_cycling_power,
    parse_heart_rate,
    parse_indoor_bike_data,
)

Kind = Literal["bike", "heart_rate"]


def _uuid(short: int) -> str:
    return f"0000{short:04x}-0000-1000-8000-00805f9b34fb"


IBD, CPS, CSC, HRM = _uuid(0x2AD2), _uuid(0x2A63), _uuid(0x2A5B), _uuid(0x2A37)
SERVICES: dict[Kind, set[str]] = {
    "bike": {_uuid(0x1826), _uuid(0x1818)},
    "heart_rate": {_uuid(0x180D)},
}
CHARACTERISTICS: dict[Kind, tuple[str, ...]] = {"bike": (IBD, CPS, CSC), "heart_rate": (HRM,)}
LABELS: dict[Kind, str] = {"bike": "バイク", "heart_rate": "心拍計"}

# スキャンを始めてから MG03 が見えるまで 3〜8 秒かかることがあるので、長めに続ける
SCAN_S = 15.0
# 最初の 1 台が見えてから、ほかの候補を待つ時間
SETTLE_S = 1.0
# 知らない機器しか見えないとき、覚えている機器が見えるのを待つ時間。機器を替えたときは、この後でつながる
PATIENCE_S = 10.0
CONNECT_TIMEOUT_S = 15.0
RETRY_S = 1.0
# つながったまま通知が来ないときに、つなぎ直すまでの時間。MG03 は約 1 秒ごとに送ってくる。
# バイクが黙っている間はレースが止まるので、短くする。心拍計は送る間隔が機種で違うので、長く待つ
SILENT_S: dict[Kind, float] = {"bike": 5.0, "heart_rate": 20.0}
# 通知がこれだけ空いたら、つながり直さずに済んだときも詳しいログに残す。画面では 3 秒で途絶になる
LATE_S = 2.5
# クランクの新しい回転がこの時間なければ、足が止まったとみなす
CRANK_STOP_S = 2.5


@dataclass(frozen=True)
class Found:
    device: Any
    name: str
    rssi: int
    address: str = ""


class BikeDecoder:
    """バイクの通知を計測値にする。同じ種類の値が複数の規格で届くときは、優先度の高い方だけを使う。"""

    _PRIORITY = {IBD: 0, CPS: 1, CSC: 2}

    def __init__(self) -> None:
        self._owner: dict[ReadingKind, str] = {}
        self._crank: dict[str, tuple[CrankSample, float]] = {}

    def decode(self, uuid: str, data: bytes, at: float) -> list[Reading]:
        values: dict[ReadingKind, float | None] = {}
        try:
            if uuid == IBD:
                d = parse_indoor_bike_data(data)
                values = {"power": d.power_w, "cadence": d.cadence_rpm, "speed": d.speed_kph}
            elif uuid == CPS:
                p = parse_cycling_power(data)
                values = {"power": p.power_w, "cadence": self._cadence(uuid, p.crank, at)}
            elif uuid == CSC:
                values = {"cadence": self._cadence(uuid, parse_csc(data), at)}
        except ParseError:
            return []
        return [Reading(k, v, at) for k, v in values.items() if v is not None and self._claim(k, uuid)]

    def _claim(self, kind: ReadingKind, uuid: str) -> bool:
        owner = self._owner.get(kind)
        if owner is None or self._PRIORITY[uuid] < self._PRIORITY[owner]:
            self._owner[kind] = uuid
        return self._owner[kind] == uuid

    def _cadence(self, uuid: str, cur: CrankSample | None, at: float) -> float | None:
        if cur is None:
            return None
        prev = self._crank.get(uuid)
        if prev is None:
            self._crank[uuid] = (cur, at)
            return None
        rpm = cadence_from_crank(prev[0], cur)
        if rpm is None:
            return 0 if at - prev[1] >= CRANK_STOP_S else None
        self._crank[uuid] = (cur, at)
        return rpm


async def scan_nearest(
    wanted: Callable[[], set[Kind]],
    *,
    scanner: Callable[..., Any] = BleakScanner,
    limit_s: float = SCAN_S,
    settle_s: float = SETTLE_S,
    patience_s: float = PATIENCE_S,
    known: KnownDevices | None = None,
) -> dict[Kind, Found]:
    """必要な種類の機器を探す。前につないだ機器を優先し、なければ電波がいちばん強いもの。wanted は途中で変わってよい。

    最後につないだ機器は、見つかりしだい決める。知らない機器は、覚えている機器をしばらく待ってから使う。
    """
    known = known or KnownDevices()
    # 種類ごとの、いちばんよい候補と、それに決めてよい時刻
    best: dict[Kind, tuple[tuple[float, int], Found]] = {}
    due: dict[Kind, float] = {}
    changed = asyncio.Event()
    began = time.monotonic()

    def on_advertisement(device: Any, adv: Any) -> None:
        uuids = {u.lower() for u in adv.service_uuids}
        name = adv.local_name or device.name or "名前なし"
        for kind in wanted():
            rank = known.rank(kind, device.address, name)
            # 最初の広告には規格が入っていないことがある。アドレスを覚えていれば、それでも分かる
            if not SERVICES[kind] & uuids and (rank is None or rank >= NAME_ONLY):
                continue
            order = (math.inf if rank is None else rank, -adv.rssi)
            if kind not in best or order < best[kind][0]:
                best[kind] = (order, Found(device, name, adv.rssi, device.address))
            now = time.monotonic()
            if rank == 0:
                at = now
            elif rank is None and known.has(kind):
                at = max(now + settle_s, began + patience_s)
            else:
                at = now + settle_s
            due[kind] = min(due.get(kind, math.inf), at)
            changed.set()

    async with scanner(on_advertisement):
        while (left := min([began + limit_s, *due.values()]) - time.monotonic()) > 0:
            changed.clear()
            try:
                await asyncio.wait_for(changed.wait(), left)
            except TimeoutError:
                pass
    now = time.monotonic()
    timed_out = now >= began + limit_s
    return {
        kind: found for kind, (order, found) in best.items()
        if timed_out or due[kind] <= now or order[0] < math.inf or not known.has(kind)
    }


def log_file(path: Path, max_bytes: int = 1_000_000) -> Callable[[str], None]:
    """path に 1 行ずつ書き足す。大きくなったら、起動時に 1 つ前の分として .1 に移す。書けなくても走行は止めない"""
    try:
        if path.stat().st_size > max_bytes:
            path.replace(path.with_name(path.name + ".1"))
    except OSError:
        pass

    def write(text: str) -> None:
        try:
            with path.open("a", encoding="utf-8", newline="\n") as f:
                f.write(text + "\n")
        except OSError:
            pass

    return write


class _Client:
    """BleakClient のうち、ここで使う操作だけ。"""

    def __init__(self, device: Any, on_disconnect: Callable[[], None]) -> None:
        self._client = BleakClient(device, disconnected_callback=lambda _: on_disconnect(), timeout=CONNECT_TIMEOUT_S)

    async def __aenter__(self) -> _Client:
        await self._client.__aenter__()
        return self

    async def __aexit__(self, *error: Any) -> None:
        await self._client.__aexit__(*error)

    def has(self, uuid: str) -> bool:
        char = self._client.services.get_characteristic(uuid)
        return char is not None and "notify" in char.properties

    async def start_notify(self, uuid: str, handler: Callable[[Any, bytearray], None]) -> None:
        await self._client.start_notify(uuid, handler)


class BleSource:
    mode: Literal["ble"] = "ble"

    def __init__(
        self,
        *,
        scan: Callable[[Callable[[], set[Kind]]], Awaitable[dict[Kind, Found]]] | None = None,
        connect: Callable[[Any, Callable[[], None]], Any] = _Client,
        retry_s: float = RETRY_S,
        silent_s: Mapping[Kind, float] = SILENT_S,
        late_s: float = LATE_S,
        log: Callable[[str], None] = lambda text: print(text, flush=True),
        detail: Callable[[str], None] = lambda _: None,
        known: KnownDevices | None = None,
    ) -> None:
        self._known = known or KnownDevices()
        self._scan, self._connect = scan or partial(scan_nearest, known=self._known), connect
        self._retry_s, self._silent_s, self._late_s = retry_s, silent_s, late_s
        self._show, self._write = log, detail
        self._state: dict[Kind, ConnState] = {"bike": "disconnected", "heart_rate": "disconnected"}
        self._last_problem = ""
        # 切れた機器から最後に通知が届いた時刻
        self._lost_at: dict[Kind, float] = {}

    def _log(self, text: str) -> None:
        line = f"{time.strftime('%H:%M:%S')} {text}"
        self._show(line)
        self._write(line)

    def _detail(self, text: str) -> None:
        """切れた原因を調べるためのログ。画面には出さない"""
        self._write(f"{time.strftime('%H:%M:%S')} {text}")

    @property
    def bike_state(self) -> ConnState:
        return self._state["bike"]

    @property
    def heart_rate_state(self) -> ConnState:
        return self._state["heart_rate"]

    async def run(self, emit: Callable[[Reading], None]) -> None:
        def missing() -> set[Kind]:
            return {kind for kind, state in self._state.items() if state == "disconnected"}

        async with asyncio.TaskGroup() as tasks:
            while True:
                if missing():
                    # 探す操作とつなぐ操作は、同時に行うと失敗しやすいので 1 つずつにする
                    began = time.monotonic()
                    try:
                        found = await self._scan(missing)
                    except (TimeoutError, BleakError, OSError) as e:
                        self._problem("Bluetooth で機器を探せません。Windows の設定で Bluetooth がオンか確認してください", e)
                        found = {}
                    took = time.monotonic() - began
                    for kind in self._lost_at.keys() - found.keys():
                        self._detail(f"{LABELS[kind]}: {took:.1f} 秒探しても見つかりません")
                    for kind in missing() & found.keys():
                        self._detail(f"{LABELS[kind]}: 見つかりました（探し始めて {took:.1f} 秒、電波 {found[kind].rssi} dBm）")
                        self._state[kind] = "connecting"
                        opened = asyncio.Event()
                        tasks.create_task(self._session(kind, found[kind], opened, emit))
                        await opened.wait()
                await asyncio.sleep(self._retry_s)

    async def _session(
        self, kind: Kind, found: Found, opened: asyncio.Event, emit: Callable[[Reading], None]
    ) -> None:
        """1 台とつないでから切れるまで。opened は、つながったか失敗したときに立てる。"""
        try:
            await self._listen(kind, found, opened, emit)
        except (TimeoutError, BleakError, OSError) as e:
            self._detail(f"{LABELS[kind]}: 接続に失敗（{type(e).__name__}: {str(e)[:80]}）")
            self._problem(f"{LABELS[kind]}: 接続できません。純正アプリなど、ほかの接続を終了してください", e)
        finally:
            self._state[kind] = "disconnected"
            opened.set()

    async def _listen(
        self, kind: Kind, found: Found, opened: asyncio.Event, emit: Callable[[Reading], None]
    ) -> None:
        closed = asyncio.Event()
        decoder = BikeDecoder()
        last = time.monotonic()

        def handler(uuid: str) -> Callable[[Any, bytearray], None]:
            def on_notify(_char: Any, data: bytearray) -> None:
                nonlocal last
                gap, last = time.monotonic() - last, time.monotonic()
                if gap > self._late_s:
                    self._detail(f"{LABELS[kind]}: 通知が {gap:.1f} 秒途切れました")
                readings = decoder.decode(uuid, bytes(data), last) if kind == "bike" else _heart_rate(bytes(data), last)
                for r in readings:
                    emit(r)

            return on_notify

        began = time.monotonic()
        async with self._connect(found.device, closed.set) as client:
            for uuid in CHARACTERISTICS[kind]:
                if client.has(uuid):
                    await client.start_notify(uuid, handler(uuid))
            self._known.remember(kind, found.address, found.name)
            self._state[kind] = "connected"
            self._last_problem = ""
            opened.set()
            lost_at = self._lost_at.pop(kind, None)
            again = "" if lost_at is None else f"、{time.monotonic() - lost_at:.0f} 秒ぶり"
            self._log(f"{LABELS[kind]}: 接続しました（{found.name}{again}）")
            last = time.monotonic()
            self._detail(f"{LABELS[kind]}: 接続にかかった時間 {last - began:.1f} 秒")
            silent_s = self._silent_s[kind]
            while not closed.is_set() and time.monotonic() - last < silent_s:
                try:
                    await asyncio.wait_for(closed.wait(), min(0.5, silent_s))
                except TimeoutError:
                    pass
            self._lost_at[kind] = last
            reason = "接続が切れました" if closed.is_set() else "データが届かなくなりました"
            self._log(f"{LABELS[kind]}: {reason}。つなぎ直します")

    def _problem(self, text: str, error: Exception) -> None:
        """同じ問題を繰り返し表示しない。"""
        if text != self._last_problem:
            self._last_problem = text
            self._log(f"{text}（{type(error).__name__}）")


def _heart_rate(data: bytes, at: float) -> list[Reading]:
    try:
        value = parse_heart_rate(data)
    except ParseError:
        return []
    # 0 は「測れていない」の意味で送られることがある
    return [] if value.contact is False or value.bpm == 0 else [Reading("heart_rate", value.bpm, at)]

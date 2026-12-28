"""BLE 機器の調査用 CLI。読み取りと通知の購読だけを行い、機器の設定値は書き込まない。

python -m gateway.sensors.ble_cli scan
python -m gateway.sensors.ble_cli inspect --address XX:XX:XX:XX:XX:XX
python -m gateway.sensors.ble_cli listen --address XX:XX:XX:XX:XX:XX
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from collections.abc import Awaitable, Callable
from dataclasses import fields, is_dataclass
from datetime import datetime
from pathlib import Path

from bleak import BleakClient, BleakScanner
from bleak.exc import BleakBluetoothNotAvailableError, BleakDeviceNotFoundError, BleakError

from .parsers import (
    ParseError,
    parse_csc,
    parse_cycling_power,
    parse_heart_rate,
    parse_indoor_bike_data,
)

CONNECT_TIMEOUT_S = 15


def _uuid(short: int) -> str:
    return f"0000{short:04x}-0000-1000-8000-00805f9b34fb"


SERVICES = {
    _uuid(0x1826): "Fitness Machine (FTMS)",
    _uuid(0x1818): "Cycling Power",
    _uuid(0x1816): "Cycling Speed and Cadence",
    _uuid(0x180D): "Heart Rate",
}
PARSERS: dict[str, tuple[str, Callable[[bytes], object]]] = {
    _uuid(0x2AD2): ("Indoor Bike Data", parse_indoor_bike_data),
    _uuid(0x2A63): ("Cycling Power Measurement", parse_cycling_power),
    _uuid(0x2A5B): ("CSC Measurement", parse_csc),
    _uuid(0x2A37): ("Heart Rate Measurement", parse_heart_rate),
}


def describe(uuid: str, data: bytes) -> str:
    """通知 1 件の表示。未知の形式は解釈せず 16 進数だけを出す。"""
    raw = data.hex()
    known = PARSERS.get(uuid.lower())
    if known is None:
        return f"{uuid} [未知の形式] raw={raw}"
    name, parse = known
    try:
        value = parse(data)
    except ParseError as e:
        return f"{name} raw={raw} 解析失敗: {e}"
    if is_dataclass(value):
        text = " ".join(f"{f.name}={getattr(value, f.name)}" for f in fields(value))
    else:
        text = str(value)
    return f"{name} raw={raw} {text}"


class Capture:
    """通知の記録。機器のアドレスや名前は書かない。"""

    def __init__(self, folder: Path) -> None:
        folder.mkdir(parents=True, exist_ok=True)
        self.path = folder / f"{datetime.now():%Y%m%d-%H%M%S}.jsonl"

    def __enter__(self) -> Capture:
        self._file = self.path.open("w", encoding="utf-8")
        return self

    def __exit__(self, *_: object) -> None:
        self._file.close()

    def write(self, ms: int, uuid: str, data: bytes) -> None:
        self._file.write(json.dumps({"ms": ms, "uuid": uuid, "hex": data.hex()}) + "\n")


async def _scan(args: argparse.Namespace) -> None:
    print(f"{args.seconds:g} 秒間スキャンします。バイクはペダルを回して起こしてください。")
    found = await BleakScanner.discover(timeout=args.seconds, return_adv=True)
    if not found:
        print("機器が見つかりませんでした。")
    for device, adv in sorted(found.values(), key=lambda x: -x[1].rssi):
        name = adv.local_name or device.name or "(名前なし)"
        print(f"{adv.rssi:>4} dBm  {device.address}  {name}")
        for uuid in adv.service_uuids:
            print(f"            {SERVICES.get(uuid.lower(), '')} {uuid}")


async def _inspect(args: argparse.Namespace) -> None:
    async with BleakClient(args.address, timeout=CONNECT_TIMEOUT_S) as client:
        for service in client.services:
            print(f"[service] {service.uuid} {SERVICES.get(service.uuid.lower(), service.description)}")
            for char in service.characteristics:
                print(f"    {char.uuid} ({', '.join(char.properties)}) {char.description}")


async def _listen(args: argparse.Namespace) -> None:
    async with BleakClient(args.address, timeout=CONNECT_TIMEOUT_S) as client:
        with Capture(Path(args.out)) as capture:
            start = time.monotonic()

            def handler(uuid: str) -> Callable[[object, bytearray], None]:
                def on_notify(_char: object, data: bytearray) -> None:
                    ms = int((time.monotonic() - start) * 1000)
                    capture.write(ms, uuid, bytes(data))
                    print(f"{ms / 1000:7.1f}s {describe(uuid, bytes(data))}")

                return on_notify

            count = 0
            for service in client.services:
                for char in service.characteristics:
                    if {"notify", "indicate"} & set(char.properties):
                        try:
                            await client.start_notify(char, handler(char.uuid))
                            count += 1
                        except BleakError as e:
                            print(f"購読できません: {char.uuid} ({e})")
            print(f"{count} 個の通知を {args.seconds:g} 秒間受信します（Ctrl+C で終了）。")
            end = start + args.seconds
            while client.is_connected and time.monotonic() < end:
                await asyncio.sleep(0.2)
            if not client.is_connected:
                print("機器から切断されました。")
        print(f"記録: {capture.path}")


COMMANDS: dict[str, Callable[[argparse.Namespace], Awaitable[None]]] = {
    "scan": _scan,
    "inspect": _inspect,
    "listen": _listen,
}


def _explain(e: Exception) -> str:
    if isinstance(e, BleakBluetoothNotAvailableError):
        return "Bluetooth を使えません。Windows の設定で Bluetooth がオンか、アダプターがあるか確認してください。"
    if isinstance(e, (TimeoutError, BleakDeviceNotFoundError)):
        return (
            "機器に接続できません。次を確認してください。\n"
            "  - 別のアプリ（純正アプリや iPhone/iPad）が接続中なら終了する\n"
            "  - 機器の電源が入っていて、ペダルを回すなどして起きている\n"
            "  - PC の近くにある。アドレスが変わる機器は scan をやり直す"
        )
    return f"BLE の処理に失敗しました: {e}\n別のアプリが接続中でないか確認し、もう一度試してください。"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="ble_cli", description="BLE 機器の調査")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("scan", help="周囲の機器を一覧表示")
    p.add_argument("--seconds", type=float, default=10)
    p = sub.add_parser("inspect", help="機器の service / characteristic を表示")
    p.add_argument("--address", required=True)
    p = sub.add_parser("listen", help="通知を受信して表示・記録")
    p.add_argument("--address", required=True)
    p.add_argument("--seconds", type=float, default=60)
    p.add_argument("--out", default="captures")
    args = parser.parse_args(argv)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")  # 機器名の絵文字などで落とさない
    try:
        asyncio.run(COMMANDS[args.command](args))  # type: ignore[arg-type]
    except KeyboardInterrupt:
        print("終了しました。")
    except (TimeoutError, BleakError, OSError) as e:
        print(_explain(e), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

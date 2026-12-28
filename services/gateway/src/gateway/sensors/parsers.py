"""標準 BLE characteristic のバイト列を値に変換する純粋関数。すべて little endian。"""

from __future__ import annotations

import struct
from dataclasses import dataclass


class ParseError(ValueError):
    """長さ不足など、仕様どおりに読めないデータ。"""


class _Reader:
    def __init__(self, data: bytes) -> None:
        self._data = data
        self._pos = 0

    def take(self, fmt: str) -> int:
        size = struct.calcsize("<" + fmt)
        end = self._pos + size
        if end > len(self._data):
            raise ParseError(f"データが短すぎます: {len(self._data)} バイト、{end} バイト必要")
        (value,) = struct.unpack_from("<" + fmt, self._data, self._pos)
        self._pos = end
        return value

    def skip(self, size: int) -> None:
        if self._pos + size > len(self._data):
            raise ParseError(f"データが短すぎます: {len(self._data)} バイト")
        self._pos += size


@dataclass(frozen=True)
class IndoorBikeData:
    speed_kph: float | None
    cadence_rpm: float | None
    power_w: int | None
    heart_rate_bpm: int | None


@dataclass(frozen=True)
class CrankSample:
    revs: int
    time_1024: int  # 1/1024 秒単位、16bit で一周する


@dataclass(frozen=True)
class CyclingPower:
    power_w: int
    crank: CrankSample | None


@dataclass(frozen=True)
class HeartRate:
    bpm: int
    contact: bool | None  # None は接触検出に非対応


def parse_indoor_bike_data(data: bytes) -> IndoorBikeData:
    """FTMS Indoor Bike Data (0x2AD2)。"""
    r = _Reader(data)
    flags = r.take("H")

    def has(bit: int) -> bool:
        return bool(flags >> bit & 1)

    # bit0 は More Data。0 のときだけ瞬間速度が入る。
    speed = None if has(0) else r.take("H") * 0.01
    if has(1):
        r.skip(2)  # 平均速度
    cadence = r.take("H") * 0.5 if has(2) else None
    if has(3):
        r.skip(2)  # 平均ケイデンス
    if has(4):
        r.skip(3)  # 総距離 uint24
    if has(5):
        r.skip(2)  # 負荷レベル。資料に uint8 とするものもある（実機で確認）
    power = r.take("h") if has(6) else None
    if has(7):
        r.skip(2)  # 平均パワー
    if has(8):
        r.skip(5)  # エネルギー u16 + u16 + u8
    heart_rate = r.take("B") if has(9) else None
    return IndoorBikeData(speed, cadence, power, heart_rate)


def parse_cycling_power(data: bytes) -> CyclingPower:
    """Cycling Power Measurement (0x2A63)。"""
    r = _Reader(data)
    flags = r.take("H")
    power = r.take("h")
    if flags & 0x01:
        r.skip(1)  # ペダルバランス
    if flags & 0x04:
        r.skip(2)  # 積算トルク
    if flags & 0x10:
        r.skip(6)  # ホイール u32 + u16
    crank = CrankSample(r.take("H"), r.take("H")) if flags & 0x20 else None
    return CyclingPower(power, crank)


def parse_csc(data: bytes) -> CrankSample | None:
    """CSC Measurement (0x2A5B)。クランク情報がなければ None。"""
    r = _Reader(data)
    flags = r.take("B")
    if flags & 0x01:
        r.skip(6)  # ホイール u32 + u16
    return CrankSample(r.take("H"), r.take("H")) if flags & 0x02 else None


def parse_heart_rate(data: bytes) -> HeartRate:
    """Heart Rate Measurement (0x2A37)。"""
    r = _Reader(data)
    flags = r.take("B")
    bpm = r.take("H") if flags & 0x01 else r.take("B")
    contact = bool(flags & 0x02) if flags & 0x04 else None
    return HeartRate(bpm, contact)


def cadence_from_crank(prev: CrankSample, cur: CrankSample) -> float | None:
    """累積クランク回転から rpm を求める。新しい回転がなければ None。"""
    revs = (cur.revs - prev.revs) & 0xFFFF
    ticks = (cur.time_1024 - prev.time_1024) & 0xFFFF
    if revs == 0 or ticks == 0:
        return None
    return revs * 60 * 1024 / ticks

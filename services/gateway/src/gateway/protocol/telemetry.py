"""計測値の集約。古い値・異常値を取り除き、telemetry.v1 の形にする。"""

from __future__ import annotations

import time
from collections.abc import Callable

from ..sensors.base import ConnState, Reading, ReadingKind, SensorSource

# 種類ごとの (最小, 最大, 途絶とみなす秒数)。範囲外は捨てる
LIMITS: dict[ReadingKind, tuple[float, float, float]] = {
    "power": (-50, 2000, 3.0),
    "cadence": (0, 250, 3.0),
    "speed": (0, 120, 3.0),
    "heart_rate": (25, 250, 5.0),
}


class Aggregator:
    def __init__(self, source: SensorSource, clock: Callable[[], float] = time.monotonic) -> None:
        self._source = source
        self._clock = clock
        self._last: dict[ReadingKind, Reading] = {}
        self._seq = 0

    def on_reading(self, r: Reading) -> None:
        low, high, _ = LIMITS[r.kind]
        if low <= r.value <= high:  # NaN もここで落ちる
            self._last[r.kind] = r

    def _read(self, kind: ReadingKind, state: ConnState) -> tuple[float | None, int | None]:
        r = self._last.get(kind)
        if r is None:
            return None, None
        age = max(0.0, self._clock() - r.at)
        fresh = state == "connected" and age <= LIMITS[kind][2]
        return (max(0, r.value) if fresh else None), round(age * 1000)

    def snapshot(self) -> dict:
        self._seq += 1
        bike, heart = self._source.bike_state, self._source.heart_rate_state
        power, power_age = self._read("power", bike)
        cadence, cadence_age = self._read("cadence", bike)
        speed, _ = self._read("speed", bike)
        heart_rate, heart_rate_age = self._read("heart_rate", heart)

        def state(conn: ConnState, value: float | None, age: int | None) -> str:
            return "stale" if conn == "connected" and value is None and age is not None else conn

        return {
            "type": "telemetry",
            "version": 1,
            "seq": self._seq,
            "timestampMs": int(time.time() * 1000),
            "mode": self._source.mode,
            "powerW": power,
            "cadenceRpm": cadence,
            "heartRateBpm": heart_rate,
            "sensorSpeedKph": speed,
            "powerAgeMs": power_age,
            "cadenceAgeMs": cadence_age,
            "heartRateAgeMs": heart_rate_age,
            "bikeState": state(bike, power, power_age),
            "heartRateState": state(heart, heart_rate, heart_rate_age),
        }

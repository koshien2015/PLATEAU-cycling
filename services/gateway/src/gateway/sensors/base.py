from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal, Protocol

ReadingKind = Literal["power", "cadence", "heart_rate", "speed"]
ConnState = Literal["disconnected", "connecting", "connected"]


@dataclass(frozen=True)
class Reading:
    kind: ReadingKind
    value: float
    at: float  # time.monotonic() 秒


class SensorSource(Protocol):
    """mock と実機が共通して実装するインターフェース。"""

    mode: Literal["mock", "ble"]

    @property
    def bike_state(self) -> ConnState: ...

    @property
    def heart_rate_state(self) -> ConnState: ...

    async def run(self, emit: Callable[[Reading], None]) -> None:
        """キャンセルされるまで計測値を emit に渡し続ける。"""

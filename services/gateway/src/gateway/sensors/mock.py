from __future__ import annotations

import asyncio
import time
from collections.abc import Callable
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from .base import ConnState, Reading

INTERVAL_S = 0.25
OUTLIER_W = 5000


class MockScenario(BaseModel):
    model_config = ConfigDict(extra="forbid")

    powerW: int = Field(80, ge=0, le=400)
    cadenceRpm: int | None = Field(75, ge=0, le=200)
    heartRateBpm: int | None = Field(112, ge=30, le=230)
    sensorSpeedKph: float | None = Field(None, ge=0, le=80)
    dropout: bool = False
    outlier: bool = False


class MockSource:
    """実機なしで動作を確かめるための模擬センサー。"""

    mode: Literal["mock"] = "mock"
    bike_state: ConnState = "connected"

    def __init__(self, scenario: MockScenario | None = None) -> None:
        self.scenario = scenario or MockScenario()

    @property
    def heart_rate_state(self) -> ConnState:
        return "disconnected" if self.scenario.heartRateBpm is None else "connected"

    async def run(self, emit: Callable[[Reading], None]) -> None:
        while True:
            s = self.scenario
            if not s.dropout:
                now = time.monotonic()
                emit(Reading("power", OUTLIER_W if s.outlier else s.powerW, now))
                if s.cadenceRpm is not None:
                    emit(Reading("cadence", s.cadenceRpm, now))
                if s.heartRateBpm is not None:
                    emit(Reading("heart_rate", s.heartRateBpm, now))
                if s.sensorSpeedKph is not None:
                    emit(Reading("speed", s.sensorSpeedKph, now))
            await asyncio.sleep(INTERVAL_S)

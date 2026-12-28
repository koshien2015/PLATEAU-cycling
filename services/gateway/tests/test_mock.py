import asyncio

import pytest
from pydantic import ValidationError

from gateway.sensors.mock import MockScenario, MockSource


async def collect(source, seconds):
    got = []
    task = asyncio.create_task(source.run(got.append))
    await asyncio.sleep(seconds)
    task.cancel()
    return got


def values(readings, kind):
    return [r.value for r in readings if r.kind == kind]


async def test_emits_scenario_values_about_4hz():
    got = await collect(MockSource(), 0.6)
    assert values(got, "power") in ([80] * 2, [80] * 3)
    assert values(got, "heart_rate")[0] == 112 and values(got, "cadence")[0] == 75
    assert values(got, "speed") == []


async def test_dropout_stops_and_resumes():
    source = MockSource(MockScenario(dropout=True))
    got = []
    task = asyncio.create_task(source.run(got.append))
    await asyncio.sleep(0.4)
    assert got == []
    source.scenario = MockScenario()
    await asyncio.sleep(0.4)
    task.cancel()
    assert values(got, "power")


async def test_outlier_and_no_heart_rate():
    source = MockSource(MockScenario(outlier=True, heartRateBpm=None))
    got = await collect(source, 0.1)
    assert values(got, "power") == [5000]
    assert values(got, "heart_rate") == [] and source.heart_rate_state == "disconnected"


@pytest.mark.parametrize("bad", [{"powerW": -1}, {"powerW": 401}, {"unknown": 1}])
def test_scenario_rejects_bad_input(bad):
    with pytest.raises(ValidationError):
        MockScenario(**bad)

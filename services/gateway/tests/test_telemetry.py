import json

import jsonschema
import pytest
from conftest import CONTRACTS

from gateway.protocol.telemetry import Aggregator
from gateway.sensors.base import Reading


class Clock:
    t = 1000.0

    def __call__(self):
        return self.t


class ConnectedSource:
    mode = "ble"
    bike_state = "connected"
    heart_rate_state = "connected"

    async def run(self, emit):
        raise NotImplementedError


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def source():
    return ConnectedSource()


@pytest.fixture
def agg(source, clock):
    return Aggregator(source, clock)


@pytest.mark.parametrize("file", sorted((CONTRACTS / "fixtures").glob("*.json")), ids=lambda p: p.stem)
def test_fixtures_match_schema(file, schema):
    jsonschema.validate(json.loads(file.read_text(encoding="utf-8")), schema)


def test_snapshot_matches_schema(agg, clock, schema):
    jsonschema.validate(agg.snapshot(), schema)
    for kind, value in [("power", 80), ("cadence", 75), ("heart_rate", 112), ("speed", 20.5)]:
        agg.on_reading(Reading(kind, value, clock.t))
    s = agg.snapshot()
    jsonschema.validate(s, schema)
    assert (s["powerW"], s["cadenceRpm"], s["heartRateBpm"], s["sensorSpeedKph"]) == (80, 75, 112, 20.5)


def test_power_goes_null_and_stale_after_3s(agg, clock):
    agg.on_reading(Reading("power", 80, clock.t))
    clock.t += 2.9
    assert agg.snapshot()["powerW"] == 80
    clock.t += 0.2
    s = agg.snapshot()
    assert s["powerW"] is None and s["bikeState"] == "stale" and s["powerAgeMs"] == 3100


def test_no_reading_yet_is_null_not_zero(agg):
    s = agg.snapshot()
    assert s["powerW"] is None and s["powerAgeMs"] is None


def test_heart_rate_stale_does_not_affect_bike(agg, clock):
    agg.on_reading(Reading("heart_rate", 112, clock.t))
    clock.t += 6
    agg.on_reading(Reading("power", 80, clock.t))
    s = agg.snapshot()
    assert s["heartRateState"] == "stale" and s["heartRateBpm"] is None and s["bikeState"] == "connected"


def test_outlier_is_dropped_then_becomes_stale(agg, clock):
    agg.on_reading(Reading("power", 80, clock.t))
    clock.t += 1
    agg.on_reading(Reading("power", 5000, clock.t))
    assert agg.snapshot()["powerW"] == 80
    clock.t += 2.5
    assert agg.snapshot()["powerW"] is None


def test_non_finite_value_is_dropped(agg, clock):
    agg.on_reading(Reading("power", float("nan"), clock.t))
    assert agg.snapshot()["powerW"] is None


def test_negative_power_is_zero(agg, clock):
    agg.on_reading(Reading("power", -10, clock.t))
    assert agg.snapshot()["powerW"] == 0


def test_disconnected_source_hides_recent_value(agg, clock, source):
    agg.on_reading(Reading("power", 80, clock.t))
    source.bike_state = "disconnected"
    s = agg.snapshot()
    assert s["bikeState"] == "disconnected" and s["powerW"] is None


def test_seq_increases(agg):
    assert agg.snapshot()["seq"] < agg.snapshot()["seq"]

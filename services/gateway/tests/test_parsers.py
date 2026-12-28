import pytest

from gateway.sensors.parsers import (
    CrankSample,
    HeartRate,
    ParseError,
    cadence_from_crank,
    parse_csc,
    parse_cycling_power,
    parse_heart_rate,
    parse_indoor_bike_data,
)

h = bytes.fromhex


def test_indoor_bike_speed_cadence_power():
    d = parse_indoor_bike_data(h("4400720696005000"))
    assert (d.speed_kph, d.cadence_rpm, d.power_w, d.heart_rate_bpm) == (16.5, 75.0, 80, None)


def test_indoor_bike_more_data_bit_means_no_speed():
    d = parse_indoor_bike_data(h("41005000"))
    assert d.speed_kph is None and d.power_w == 80


def test_indoor_bike_negative_power():
    assert parse_indoor_bike_data(h("4100f6ff")).power_w == -10


def test_indoor_bike_skips_all_optional_fields_before_heart_rate():
    # flags 0x03FE: bit0=0(速度あり), bit1-9 すべてあり
    body = "7206" "7206" "9600" "9600" "010000" "0500" "5000" "5000" "0a00" "6400" "01" "70"
    d = parse_indoor_bike_data(h("fe03" + body))
    assert (d.power_w, d.heart_rate_bpm) == (80, 112)


@pytest.mark.parametrize("raw", ["", "44", "440072069600"])
def test_truncated_raises(raw):
    with pytest.raises(ParseError):
        parse_indoor_bike_data(h(raw))


@pytest.mark.parametrize("parse", [parse_cycling_power, parse_csc, parse_heart_rate])
def test_other_parsers_reject_empty(parse):
    with pytest.raises(ParseError):
        parse(b"")


def test_cycling_power_with_crank():
    d = parse_cycling_power(h("2000500064000004"))
    assert d.power_w == 80 and d.crank == CrankSample(100, 1024)


def test_cycling_power_skips_balance_torque_wheel():
    # flags 0x0035: balance, torque, wheel, crank
    d = parse_cycling_power(h("35005000" "64" "0100" "010000000008" "64000004"))
    assert d.crank == CrankSample(100, 1024)


def test_csc_wheel_and_crank():
    assert parse_csc(h("03" "010000000004" "64000004")) == CrankSample(100, 1024)
    assert parse_csc(h("01" "010000000004")) is None


def test_heart_rate_8bit_16bit_and_contact():
    assert parse_heart_rate(h("0070")) == HeartRate(112, None)
    assert parse_heart_rate(h("017000")) == HeartRate(112, None)
    assert parse_heart_rate(h("0470")).contact is False
    assert parse_heart_rate(h("0670")).contact is True


def test_cadence_normal_rollover_and_no_movement():
    assert cadence_from_crank(CrankSample(100, 1024), CrankSample(101, 1843)) == pytest.approx(75.0, abs=0.1)
    assert cadence_from_crank(CrankSample(65535, 65000), CrankSample(0, 283)) == pytest.approx(75.0, abs=0.1)
    assert cadence_from_crank(CrankSample(100, 1024), CrankSample(100, 1024)) is None

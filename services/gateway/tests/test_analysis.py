"""走行の指標。1 秒ごとの記録から求める。"""

import pytest

from gateway.analysis import Point, power_curve, recovery, section_times, steady


def ride(seconds, power=90, heart=140, speed=22):
    """power と heart は、一定の値か、秒から値を求める関数"""
    def value(v, t):
        return v(t) if callable(v) else v

    return [Point(t, value(speed, t), value(power, t), value(heart, t)) for t in range(seconds)]


def watts(points):
    return {c["durationS"]: c["watts"] for c in power_curve(points)}


# ---- パワーカーブ


def test_curve_finds_the_best_stretch_and_where_it_was():
    curve = {c["durationS"]: c for c in power_curve(ride(120, power=lambda t: 200 if 50 <= t < 65 else 100))}
    assert curve[5]["watts"] == 200
    assert curve[15] == {"durationS": 15, "watts": 200, "fromS": 50}
    assert curve[30]["watts"] == 150
    assert curve[60]["watts"] == 125


def test_curve_has_only_lengths_that_fit_in_the_ride():
    assert list(watts(ride(100))) == [5, 15, 30, 60]
    assert list(watts(ride(1200)))[-1] == 1200
    assert power_curve([]) == []


def test_long_dropout_is_not_bridged():
    # 24 秒の途切れは、10 分の値には長すぎる
    points = ride(620, power=lambda t: None if 200 <= t < 224 else 90)
    assert list(watts(points)) == [5, 15, 30, 60, 180, 300]


def test_short_dropout_counts_as_zero_so_the_value_is_never_too_high():
    points = ride(300, power=lambda t: None if 100 <= t < 103 else 100)
    assert watts(points)[300] == 99


def test_missing_time_between_samples_is_not_squeezed():
    points = [p for p in ride(90) if not 40 <= p.elapsed_s < 60]
    assert 60 not in watts(points)


# ---- 心拍とパワー


def test_steady_leaves_out_the_warm_up():
    s = steady(ride(900, heart=lambda t: 90 if t < 180 else 150))
    assert s["state"] == "ok"
    assert (s["powerW"], s["heartRateBpm"], s["wattsPerBeat"]) == (90, 150, 0.6)
    assert (s["seconds"], s["coverage"]) == (720, 1)


def test_drift_compares_first_and_second_half():
    s = steady(ride(980, heart=lambda t: 150 if t < 580 else 156))
    assert s["drift"] == {"firstBpm": 150, "secondBpm": 156, "firstW": 90, "secondW": 90}


def test_drift_needs_the_same_power_in_both_halves():
    s = steady(ride(980, power=lambda t: 80 if t < 580 else 110))
    assert s["state"] == "ok" and s["drift"] is None


def test_short_ride_has_no_fitness_value():
    assert steady(ride(410)) == {"state": "short"}
    assert steady([]) == {"state": "short"}


def test_one_lap_of_the_gentle_course_is_long_enough():
    # 1 周は 7 分半ほど
    assert steady(ride(450))["state"] == "ok"


def test_heart_rate_is_never_guessed():
    assert steady(ride(900, heart=None)) == {"state": "no-heart-rate"}
    assert steady(ride(900, heart=lambda t: 150 if t % 2 else None)) == {"state": "no-heart-rate"}
    s = steady(ride(900, heart=lambda t: 150 if t % 10 else None))
    assert s["state"] == "ok" and s["coverage"] == 0.9


def test_time_after_dropout_or_pause_is_left_out():
    # 休むと心拍が下がるので、戻ってからの 2 分は使わない
    lost = ride(1000, power=lambda t: None if 400 <= t < 410 else 90, heart=lambda t: 100 if 400 <= t < 530 else 150)
    assert steady(lost)["heartRateBpm"] == 150
    # 一時停止は時計に残らないが、速度が一気に 0 になる
    paused = ride(1000, heart=lambda t: 100 if 400 <= t < 520 else 150, speed=lambda t: 0 if t == 400 else 22)
    assert steady(paused)["heartRateBpm"] == 150


def test_sudden_rise_at_the_same_power_is_flagged():
    stuck = ride(900, heart=lambda t: 85 if t < 300 else min(165, 85 + (t - 300)))
    assert steady(stuck)["state"] == "check"


def test_rise_with_more_power_is_not_flagged():
    harder = ride(900, power=lambda t: 70 if t < 400 else 110, heart=lambda t: 120 if t < 400 else min(160, 120 + (t - 400)))
    assert steady(harder)["state"] == "ok"


def test_returning_to_the_earlier_level_after_a_rest_is_not_flagged():
    rest = ride(1000, power=lambda t: None if 400 <= t < 460 else 90, heart=lambda t: 110 if 400 <= t < 480 else 150)
    assert steady(rest)["state"] == "ok"


def test_slow_drift_is_not_flagged():
    assert steady(ride(1800, heart=lambda t: 130 + t / 40))["state"] == "ok"


# ---- ゴール後の 1 分


def after(bpm, power=0, seconds=61):
    return [(s, bpm(s) if callable(bpm) else bpm, power) for s in range(seconds)]


def test_recovery_is_the_drop_in_one_minute():
    assert recovery(after(lambda s: 170 if s < 5 else 150)) == {"fromBpm": 170, "toBpm": 150, "dropBpm": 20, "pedaling": False}


def test_recovery_says_when_pedaling_went_on():
    assert recovery(after(160, power=60))["pedaling"] is True


@pytest.mark.parametrize("samples", [
    [], after(160, seconds=40), after(None), after(lambda s: 160 if s < 30 else None), after(lambda s: None if s < 30 else 160),
])
def test_recovery_needs_both_ends(samples):
    assert recovery(samples) is None


# ---- 区間タイム


def track(*rows):
    """(秒, 距離) か (途絶も含む秒, 途絶を除いた秒, 距離)"""
    return [r if len(r) == 3 else (r[0], r[0], r[1]) for r in rows]


def test_section_times_are_read_between_the_samples():
    points = track(*[(t, t * 6.0) for t in range(101)])
    assert section_times(points, [300, 450, 600]) == [50, 25, 25]
    assert section_times(points, [301.5]) == [50.25]


def test_sections_not_ridden_to_the_end_have_no_time():
    assert section_times(track((0, 0), (50, 300), (60, 350)), [300, 400, 600]) == [50, None, None]
    assert section_times([], [300]) == [None]


def test_goal_counts_even_when_the_saved_distance_is_rounded():
    assert section_times(track((0, 0), (100, 599.99)), [599.994]) == [100]


def test_standing_still_belongs_to_the_section_where_it_happened():
    assert section_times(track((0, 0), (50, 300), (80, 300), (130, 600)), [300, 600]) == [50, 80]


def test_section_with_a_dropout_has_no_time():
    # 途絶中は時計が止まったまま惰性で進むので、実際より速く見える
    points = track((0, 0, 0), (50, 50, 300), (54, 50, 340), (90, 86, 600), (140, 136, 900))
    assert section_times(points, [300, 600, 900]) == [50, None, 50]

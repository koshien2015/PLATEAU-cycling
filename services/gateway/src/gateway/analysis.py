"""走行の指標。1 秒ごとの記録から、パワーカーブと、心拍とパワーの関係を求める。

医療的な測定ではなく、自分の変化を見る目安。測れなかった値は補わない。
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any, NamedTuple

CURVE_S = (5, 15, 30, 60, 180, 300, 600, 1200)
# 途切れがこの割合までなら 0W として平均に入れる。値が実際より高くなることはない
CURVE_MISSING = 0.02

WARM_UP_S = 180
# 途切れや一時停止のあと、心拍が元の高さに戻るまで待つ時間
SETTLE_S = 120
LOST_S = 3
# ゆるいコースの 1 周（7 分半ほど）で、最初の 3 分を除いても足りる長さ
MIN_STEADY_S = 240
MIN_COVERAGE = 0.8
# 前半と後半を比べるときに許す、パワーの差
DRIFT_POWER = 0.1

# パワーが同じなのに、この時間で心拍がこれだけ上がったら、センサーの誤りを疑う
JUMP_S = 120
JUMP_BPM = 30
JUMP_POWER = 0.1

RECOVERY_S = 60
PEDALING_W = 30

# 保存した距離は丸めてあるので、これだけ手前でも着いたとみなす
ARRIVED_M = 0.05
# 区間の中で途絶がこれより長ければ、その区間のタイムは出さない
SECTION_LOST_S = 0.5


class Point(NamedTuple):
    elapsed_s: float
    speed_kph: float
    power_w: float | None
    heart_rate_bpm: float | None


def _mean(values: Sequence[float]) -> float:
    return sum(values) / len(values)


def power_curve(points: Sequence[Point]) -> list[dict[str, float]]:
    """長さごとの、いちばん高い平均パワー。走行がその長さに足りなければ含めない"""
    total, missing = [0.0], [0]
    for p in points:
        total.append(total[-1] + (p.power_w or 0))
        missing.append(missing[-1] + (p.power_w is None))
    curve = []
    for n in CURVE_S:
        best: tuple[float, float] | None = None
        for i in range(len(points) - n + 1):
            if missing[i + n] - missing[i] > n * CURVE_MISSING:
                continue
            # 記録が飛んでいるところは、つなげて数えない
            if points[i + n - 1].elapsed_s - points[i].elapsed_s > n * 1.03:
                continue
            watts = (total[i + n] - total[i]) / n
            if best is None or watts > best[0]:
                best = (watts, points[i].elapsed_s)
        if best:
            curve.append({"durationS": n, "watts": round(best[0], 1), "fromS": best[1]})
    return curve


def _settled(points: Sequence[Point]) -> list[Point]:
    """ウォームアップと、途切れや一時停止のあとを除いた区間"""
    kept: list[Point] = []
    wait_until = float(WARM_UP_S)
    lost_since: float | None = None
    previous: Point | None = None
    for p in points:
        if p.power_w is None:
            lost_since = p.elapsed_s if lost_since is None else lost_since
        elif lost_since is not None:
            if p.elapsed_s - lost_since >= LOST_S:
                wait_until = max(wait_until, p.elapsed_s + SETTLE_S)
            lost_since = None
        # 一時停止は時計に残らない。速度が一気に 0 近くまで落ちるのは、そのときだけ
        if previous and previous.speed_kph - p.speed_kph > 8 and p.speed_kph < 3:
            wait_until = max(wait_until, p.elapsed_s + SETTLE_S)
        previous = p
        if p.power_w is not None and p.elapsed_s >= wait_until:
            kept.append(p)
    return kept


def _heart_rate_jumps(points: Sequence[Point]) -> bool:
    """同じパワーのまま、それまでの最高を大きく超えて心拍が急に上がったか"""
    ready = [p for p in points if p.elapsed_s >= WARM_UP_S]
    highest = 0.0
    for i, p in enumerate(ready[: -JUMP_S or None]):
        if p.heart_rate_bpm is None:
            continue
        highest = max(highest, p.heart_rate_bpm)
        later = ready[i + JUMP_S].heart_rate_bpm if i + JUMP_S < len(ready) else None
        if later is None or later - highest < JUMP_BPM:
            continue
        before = [q.power_w for q in ready[max(0, i - 30) : i + 1] if q.power_w is not None]
        after = [q.power_w for q in ready[i : i + JUMP_S] if q.power_w is not None]
        if before and after and _mean(before) > 0 and abs(_mean(after) / _mean(before) - 1) <= JUMP_POWER:
            return True
    return False


def steady(points: Sequence[Point]) -> dict[str, Any]:
    """落ち着いて走っている間の、パワーと心拍。state が ok のものだけを、ほかの走行と比べる"""
    settled = _settled(points)
    if len(settled) < MIN_STEADY_S:
        return {"state": "short"}
    measured = [(p.power_w, p.heart_rate_bpm) for p in settled if p.power_w is not None and p.heart_rate_bpm is not None]
    coverage = len(measured) / len(settled)
    if coverage < MIN_COVERAGE:
        return {"state": "no-heart-rate"}

    def averages(part: Sequence[tuple[float, float]]) -> tuple[float, float]:
        return _mean([w for w, _ in part]), _mean([b for _, b in part])

    watts, bpm = averages(measured)
    half = len(measured) // 2
    (w1, b1), (w2, b2) = averages(measured[:half]), averages(measured[half:])
    same_power = w1 > 0 and abs(w2 / w1 - 1) <= DRIFT_POWER
    return {
        "state": "check" if _heart_rate_jumps(points) else "ok",
        "powerW": round(watts, 1), "heartRateBpm": round(bpm, 1), "wattsPerBeat": round(watts / bpm, 3) if bpm else None,
        "seconds": len(measured), "coverage": round(coverage, 2),
        "drift": {"firstBpm": round(b1, 1), "secondBpm": round(b2, 1), "firstW": round(w1, 1), "secondW": round(w2, 1)} if same_power else None,
    }


def recovery(samples: Sequence[tuple[float, float | None, float | None]]) -> dict[str, Any] | None:
    """ゴールから 1 分で心拍がどれだけ下がったか。samples は (ゴールからの秒, 心拍, パワー)"""
    start = [b for s, b, _ in samples if s < 5 and b is not None]
    end = [b for s, b, _ in samples if RECOVERY_S - 5 < s <= RECOVERY_S + 5 and b is not None]
    if not start or not end or max(s for s, _, _ in samples) < RECOVERY_S - 1:
        return None
    before, after = _mean(start), _mean(end)
    watts = [w for s, _, w in samples if s >= 5 and w is not None]
    return {
        "fromBpm": round(before), "toBpm": round(after), "dropBpm": round(before) - round(after),
        "pedaling": bool(watts) and _mean(watts) > PEDALING_W,
    }


def section_times(track: Sequence[tuple[float, float, float]], marks: Sequence[float]) -> list[float | None]:
    """区切りごとの、直前の区切りからのタイム。track は (途絶も含む秒, 途絶を除いた秒, 距離)。

    走り切っていない区間は None。途絶中は時計を止めたまま惰性で進むので、途絶のあった区間も None にする。
    """
    times: list[float | None] = []
    before: tuple[float, float] | None = (0.0, 0.0)
    i = 0
    for mark in marks:
        while i < len(track) and track[i][2] < mark - ARRIVED_M:
            i += 1
        if before is None or i == len(track):
            before = None
            times.append(None)
            continue
        here, last = track[i], track[i - 1] if i else (0.0, 0.0, 0.0)
        step = here[2] - last[2]
        t = min(1.0, (mark - last[2]) / step) if step > 0 else 1.0
        elapsed, clock = (last[k] + (here[k] - last[k]) * t for k in (0, 1))
        lost = (elapsed - before[0]) - (clock - before[1])
        times.append(None if lost > SECTION_LOST_S else round(clock - before[1], 2))
        before = (elapsed, clock)
    return times

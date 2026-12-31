"""走行記録の保存。1 つの SQLite ファイルを正本にし、途中保存を何度送り直しても同じ結果になるようにする。"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from ..analysis import Point, power_curve, recovery, section_times, steady

SCHEMA_VERSION = 2
# 途中保存がこれだけ来なければ、走行が途中で切れたとみなす
INTERRUPTED_AFTER_S = 60

SCHEMA = """
CREATE TABLE rides (
  id TEXT PRIMARY KEY,
  started_at_ms INTEGER NOT NULL,
  mode TEXT NOT NULL,
  route_id TEXT NOT NULL,
  route_version INTEGER NOT NULL,
  length_m REAL NOT NULL,
  laps INTEGER NOT NULL,
  speed_model INTEGER NOT NULL,
  rival_w REAL,
  rivals TEXT NOT NULL,
  status TEXT NOT NULL,
  time_s REAL,
  distance_m REAL,
  average_w REAL,
  results TEXT,
  updated_at REAL NOT NULL
);
CREATE TABLE samples (
  ride_id TEXT NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  i INTEGER NOT NULL,
  elapsed_s REAL NOT NULL,
  time_s REAL NOT NULL,
  distance_m REAL NOT NULL,
  speed_kph REAL NOT NULL,
  power_w REAL,
  heart_rate_bpm REAL,
  cadence_rpm REAL,
  x REAL NOT NULL,
  others TEXT NOT NULL,
  PRIMARY KEY (ride_id, i)
) WITHOUT ROWID;
"""
# 版ごとに足したもの。前の版のファイルには、足りない分だけを順に加える
ADDED = {
    2: """
CREATE TABLE recovery (
  ride_id TEXT PRIMARY KEY REFERENCES rides(id) ON DELETE CASCADE,
  samples TEXT NOT NULL
);
""",
}


def _number(maximum: float, minimum: float = 0) -> object:
    return Field(ge=minimum, le=maximum, allow_inf_nan=False)


Meters = Annotated[float, _number(1_000_000)]
Seconds = Annotated[float, _number(200_000)]
Watts = Annotated[float, _number(5_000)]
Lane = Annotated[float, _number(50, -50)]
Name = Annotated[str, Field(min_length=1, max_length=80)]
RideId = Annotated[str, Field(pattern=r"^[0-9a-f]{32}$")]


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Sample(_Model):
    # 一時停止を除いた時間。途絶中も進むので、再生の時計に使う
    elapsedS: Seconds
    # 途絶も除いたレースの時間
    timeS: Seconds
    distanceM: Meters
    speedKph: Annotated[float, _number(200)]
    # 測れなかった値は 0 ではなく null
    powerW: Watts | None
    heartRateBpm: Annotated[float, _number(300)] | None
    cadenceRpm: Annotated[float, _number(300)] | None
    x: Lane
    # 相手の [距離, 横位置]。rivals と同じ並び
    others: Annotated[list[tuple[Meters, Lane]], Field(max_length=5)]


class Rival(_Model):
    id: Name
    name: Name
    color: Annotated[str, Field(pattern=r"^#[0-9a-f]{6}$")]


class Result(_Model):
    id: Name
    timeS: Seconds
    averageW: Watts


class End(_Model):
    status: Literal["finished", "ended"]
    timeS: Seconds
    distanceM: Meters
    averageW: Watts
    results: Annotated[list[Result], Field(max_length=6)] | None


class RidePart(_Model):
    startedAtMs: Annotated[int, Field(ge=0, le=10**14)]
    routeId: Name
    routeVersion: Annotated[int, Field(ge=0, le=10**6)]
    lengthM: Meters
    laps: Annotated[int, Field(ge=1, le=100)]
    speedModel: Annotated[int, Field(ge=1, le=10**6)]
    rivalW: Watts | None
    rivals: Annotated[list[Rival], Field(max_length=5)]
    # samples の先頭が、走行全体の何番目か
    first: Annotated[int, Field(ge=0, le=10**6)]
    samples: Annotated[list[Sample], Field(max_length=600)]
    end: End | None


class RecoverySample(_Model):
    # ゴールからの秒
    s: Annotated[float, _number(120)]
    heartRateBpm: Annotated[float, _number(300)] | None
    powerW: Watts | None


class RecoveryPart(_Model):
    samples: Annotated[list[RecoverySample], Field(min_length=1, max_length=120)]


class NewerDatabase(Exception):
    pass


class RideStore:
    def __init__(self, path: Path, clock: Callable[[], float] = time.time) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self._clock = clock
        self._lock = threading.Lock()
        self._db = sqlite3.connect(path, check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        version = self._db.execute("PRAGMA user_version").fetchone()[0]
        if version > SCHEMA_VERSION:
            self._db.close()
            raise NewerDatabase(f"走行記録がこの版より新しい形式です: {path}")
        self._db.execute("PRAGMA foreign_keys = ON")
        if version < SCHEMA_VERSION:
            steps = (SCHEMA if version == 0 else "") + "".join(sql for v, sql in ADDED.items() if v > version)
            self._db.executescript(f"BEGIN; {steps} PRAGMA user_version = {SCHEMA_VERSION}; COMMIT;")
        self._insights: dict[str, dict] = {}

    def close(self) -> None:
        self._db.close()

    def save(self, ride_id: str, mode: str, part: RidePart) -> None:
        end = part.end
        with self._lock, self._db:
            self._insights.pop(ride_id, None)
            self._db.execute(
                "INSERT INTO rides VALUES (?,?,?,?,?,?,?,?,?,?,'riding',NULL,NULL,NULL,NULL,?)"
                " ON CONFLICT (id) DO UPDATE SET updated_at = excluded.updated_at",
                (
                    ride_id, part.startedAtMs, mode, part.routeId, part.routeVersion, part.lengthM, part.laps,
                    part.speedModel, part.rivalW, _dump([r.model_dump() for r in part.rivals]), self._clock(),
                ),
            )
            self._db.executemany(
                "INSERT OR IGNORE INTO samples VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                [
                    (
                        ride_id, part.first + i, s.elapsedS, s.timeS, s.distanceM, s.speedKph, s.powerW,
                        s.heartRateBpm, s.cadenceRpm, s.x, _dump(s.others),
                    )
                    for i, s in enumerate(part.samples)
                ],
            )
            if end:
                self._db.execute(
                    "UPDATE rides SET status = ?, time_s = ?, distance_m = ?, average_w = ?, results = ? WHERE id = ?",
                    (
                        end.status, end.timeS, end.distanceM, end.averageW,
                        end.results and _dump([r.model_dump() for r in end.results]), ride_id,
                    ),
                )

    def rides(self, ride_id: str | None = None) -> list[dict]:
        """新しい順。終わりが届いていない走行の値は、残っている記録から求める"""
        with self._lock:
            rows = self._db.execute(
                "SELECT r.*, s.* FROM rides r LEFT JOIN ("
                " SELECT ride_id, max(time_s) last_time_s, max(distance_m) last_distance_m, avg(power_w) mean_w,"
                " max(power_w) max_w, avg(heart_rate_bpm) mean_bpm, max(heart_rate_bpm) max_bpm"
                " FROM samples WHERE :id IS NULL OR ride_id = :id GROUP BY ride_id"
                ") s ON s.ride_id = r.id WHERE :id IS NULL OR r.id = :id ORDER BY r.started_at_ms DESC",
                {"id": ride_id},
            ).fetchall()
        return [self._ride(r) for r in rows]

    def _ride(self, r: sqlite3.Row) -> dict:
        status = r["status"]
        if status == "riding" and self._clock() - r["updated_at"] > INTERRUPTED_AFTER_S:
            status = "interrupted"
        ended = r["time_s"] is not None
        return {
            "id": r["id"], "startedAtMs": r["started_at_ms"], "mode": r["mode"], "status": status,
            "routeId": r["route_id"], "routeVersion": r["route_version"], "lengthM": r["length_m"], "laps": r["laps"],
            "speedModel": r["speed_model"], "rivalW": r["rival_w"],
            "timeS": r["time_s"] if ended else r["last_time_s"] or 0,
            "distanceM": r["distance_m"] if ended else r["last_distance_m"] or 0,
            "averageW": r["average_w"] if ended else r["mean_w"],
            "maxW": r["max_w"], "averageHeartRateBpm": r["mean_bpm"], "maxHeartRateBpm": r["max_bpm"],
            "results": json.loads(r["results"]) if r["results"] else None,
            "rivals": json.loads(r["rivals"]),
        }

    def ride(self, ride_id: str) -> dict | None:
        found = self.rides(ride_id)
        if not found:
            return None
        with self._lock:
            rows = self._db.execute("SELECT * FROM samples WHERE ride_id = ? ORDER BY i", (ride_id,)).fetchall()
        samples = [
            {
                "elapsedS": s["elapsed_s"], "timeS": s["time_s"], "distanceM": s["distance_m"], "speedKph": s["speed_kph"],
                "powerW": s["power_w"], "heartRateBpm": s["heart_rate_bpm"], "cadenceRpm": s["cadence_rpm"], "x": s["x"],
                "others": json.loads(s["others"]),
            }
            for s in rows
        ]
        return {**found[0], "samples": samples}

    def save_recovery(self, ride_id: str, part: RecoveryPart) -> bool:
        """ゴール後の心拍。終わった走行がなければ False"""
        with self._lock, self._db:
            self._insights.pop(ride_id, None)
            return self._db.execute(
                "INSERT INTO recovery SELECT id, ? FROM rides WHERE id = ? AND status = 'finished'"
                " ON CONFLICT (ride_id) DO UPDATE SET samples = excluded.samples",
                (_dump([[s.s, s.heartRateBpm, s.powerW] for s in part.samples]), ride_id),
            ).rowcount > 0

    def insights(self) -> list[dict]:
        """走行ごとの指標。新しい順。走行中のものは含めない"""
        return [self._insight(r) for r in self.rides() if r["status"] != "riding"]

    def _insight(self, ride: dict) -> dict:
        with self._lock:
            known = self._insights.get(ride["id"])
            if known:
                return known
            rows = self._db.execute(
                "SELECT elapsed_s, speed_kph, power_w, heart_rate_bpm FROM samples WHERE ride_id = ? ORDER BY i", (ride["id"],)
            ).fetchall()
            after = self._db.execute("SELECT samples FROM recovery WHERE ride_id = ?", (ride["id"],)).fetchone()
            points = [Point(*r) for r in rows]
            found = self._insights[ride["id"]] = {
                "id": ride["id"], "startedAtMs": ride["startedAtMs"], "mode": ride["mode"],
                "curve": power_curve(points), "steady": steady(points),
                "recovery": recovery(json.loads(after["samples"])) if after else None,
            }
            return found

    def sections(self, route_id: str, route_version: int, speed_model: int, mode: str, cuts: list[float]) -> list[dict]:
        """同じ道と計算式の走行の、周ごとの区間タイム。新しい順。cuts は 1 周の中の区切りで、最後が 1 周の長さ"""
        wanted = (route_id, route_version, speed_model, mode)
        found = []
        for r in self.rides():
            if (r["routeId"], r["routeVersion"], r["speedModel"], r["mode"]) != wanted or r["status"] == "riding":
                continue
            with self._lock:
                track = self._db.execute(
                    "SELECT elapsed_s, time_s, distance_m FROM samples WHERE ride_id = ? ORDER BY i", (r["id"],)
                ).fetchall()
            times = section_times(track, [cuts[-1] * lap + cut for lap in range(r["laps"]) for cut in cuts])
            laps = [times[i : i + len(cuts)] for i in range(0, len(times), len(cuts))]
            found.append({"id": r["id"], "startedAtMs": r["startedAtMs"], "laps": laps})
        return found

    def delete(self, ride_id: str) -> bool:
        with self._lock, self._db:
            self._insights.pop(ride_id, None)
            return self._db.execute("DELETE FROM rides WHERE id = ?", (ride_id,)).rowcount > 0


def _dump(value: object) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))

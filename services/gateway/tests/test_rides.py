import sqlite3

import pytest

from gateway.sensors.mock import MockSource
from gateway.server.app import create_app
from gateway.storage.rides import INTERRUPTED_AFTER_S, NewerDatabase, RideStore

from test_server import CODE, ORIGIN, client_for

ID = "0123456789abcdef0123456789abcdef"
RIVALS = [{"id": "cpu1", "name": "CPU クライマー", "color": "#d8432b"}]


def sample(i, power=80, heart=120, **kw):
    return {
        "elapsedS": i, "timeS": i, "distanceM": i * 6.0, "speedKph": 21.6, "powerW": power, "heartRateBpm": heart,
        "cadenceRpm": 75, "x": -0.6, "others": [[i * 6.5, 0.6]], **kw,
    }


def body(first=0, count=10, end=None, **kw):
    return {
        "startedAtMs": 1_790_000_000_000, "routeId": "sky", "routeVersion": 1, "lengthM": 5000, "laps": 1, "speedModel": 3,
        "rivalW": 80, "rivals": RIVALS, "first": first, "samples": [sample(i) for i in range(first, first + count)], "end": end, **kw,
    }


END = {
    "status": "finished", "timeS": 700.5, "distanceM": 5000, "averageW": 88.4,
    "results": [{"id": "me", "timeS": 700.5, "averageW": 88.4}, {"id": "cpu1", "timeS": 712, "averageW": 80}],
}


@pytest.fixture
def path(tmp_path):
    return tmp_path / "new folder" / "rides.db"


def app_for(path, source=None):
    return create_app(source or MockSource(), code=CODE, origins={ORIGIN}, static_dir=None, store=RideStore(path))


@pytest.fixture
def client(path):
    with client_for(app_for(path)) as c:
        yield c


def put(c, data, ride=ID):
    return c.put(f"/api/rides/{ride}", json=data)


def test_ride_is_saved_in_parts_and_read_back(client):
    assert put(client, body()).status_code == 204
    assert put(client, body(first=10, end=END)).status_code == 204
    [ride] = client.get("/api/rides").json()
    assert ride["id"] == ID and ride["mode"] == "mock" and ride["status"] == "finished"
    assert (ride["timeS"], ride["distanceM"], ride["averageW"]) == (700.5, 5000, 88.4)
    assert ride["averageHeartRateBpm"] == 120 and ride["results"] == END["results"]
    detail = client.get(f"/api/rides/{ID}").json()
    assert detail["rivals"] == RIVALS
    assert [s["elapsedS"] for s in detail["samples"]] == list(range(20))
    assert detail["samples"][3] == sample(3)


def test_resending_the_same_part_does_not_duplicate(client):
    for _ in range(3):
        assert put(client, body()).status_code == 204
    put(client, body(first=5, count=10))
    assert len(client.get(f"/api/rides/{ID}").json()["samples"]) == 15


def test_late_part_does_not_reopen_a_finished_ride(client):
    put(client, body(first=0, end=END))
    put(client, body(first=0))
    assert client.get("/api/rides").json()[0]["status"] == "finished"


def test_missing_values_stay_missing(client):
    part = body(count=0)
    part["samples"] = [sample(0, power=100, heart=None), sample(1, power=None, heart=None), sample(2, power=0, heart=None)]
    put(client, part)
    [ride] = client.get("/api/rides").json()
    assert ride["averageW"] == 50 and ride["averageHeartRateBpm"] is None
    assert [s["powerW"] for s in client.get(f"/api/rides/{ID}").json()["samples"]] == [100, None, 0]


def test_ride_cut_off_midway_is_kept_as_interrupted(path):
    now = 1000.0
    store = RideStore(path, clock=lambda: now)
    with client_for(create_app(MockSource(), code=CODE, origins={ORIGIN}, static_dir=None, store=store)) as c:
        put(c, body())
        assert c.get("/api/rides").json()[0]["status"] == "riding"
    now += INTERRUPTED_AFTER_S + 1
    # 起動し直しても残っている
    [ride] = RideStore(path, clock=lambda: now).rides()
    assert ride["status"] == "interrupted"
    assert ride["distanceM"] == 54 and ride["timeS"] == 9


def test_mode_comes_from_the_gateway(path):
    class Ble(MockSource):
        mode = "ble"

    with client_for(app_for(path, Ble())) as c:
        put(c, body())
        assert c.get("/api/rides").json()[0]["mode"] == "ble"


def test_newest_first_and_delete(client):
    other = "f" * 32
    put(client, body())
    put(client, body(startedAtMs=1_790_000_100_000), other)
    assert [r["id"] for r in client.get("/api/rides").json()] == [other, ID]
    assert client.delete(f"/api/rides/{other}").status_code == 204
    assert client.delete(f"/api/rides/{other}").status_code == 404
    assert client.get(f"/api/rides/{other}").status_code == 404
    assert [r["id"] for r in client.get("/api/rides").json()] == [ID]
    assert len(client.get(f"/api/rides/{ID}").json()["samples"]) == 10


def test_deleting_removes_the_samples(path):
    store = RideStore(path)
    with client_for(create_app(MockSource(), code=CODE, origins={ORIGIN}, static_dir=None, store=store)) as c:
        put(c, body())
        c.delete(f"/api/rides/{ID}")
    assert sqlite3.connect(path).execute("SELECT count(*) FROM samples").fetchone() == (0,)


@pytest.mark.parametrize("bad", [
    {"first": -1}, {"laps": 0}, {"routeId": ""}, {"riderKg": 65}, {"samples": [sample(0, power=-1)]},
    {"samples": [{**sample(0), "distanceM": "NaN"}]}, {"samples": [sample(0)] * 601}, {"end": {**END, "status": "riding"}},
    {"samples": [sample(0, others=[[1, 2]] * 6)]},
])
def test_bad_input_is_rejected(client, bad):
    assert put(client, body(**bad)).status_code == 422
    assert client.get("/api/rides").json() == []


def test_bad_id_is_rejected(client):
    assert put(client, body(), "../etc").status_code in (404, 405)
    assert put(client, body(), "x" * 32).status_code == 422


def test_needs_session_and_origin(client, path):
    with client_for(app_for(path), login=False) as c:
        assert put(c, body()).status_code == 401
        assert c.get("/api/rides").status_code == 401
        assert c.get(f"/api/rides/{ID}").status_code == 401
        assert c.delete(f"/api/rides/{ID}").status_code == 401
    evil = {"Origin": "http://evil.example"}
    assert client.put(f"/api/rides/{ID}", json=body(), headers=evil).status_code == 403
    assert client.delete(f"/api/rides/{ID}", headers=evil).status_code == 403


def test_newer_database_is_left_untouched(path):
    RideStore(path).close()
    db = sqlite3.connect(path)
    db.execute("PRAGMA user_version = 99")
    db.close()
    before = path.read_bytes()
    with pytest.raises(NewerDatabase):
        RideStore(path)
    assert path.read_bytes() == before


# ---- 指標とゴール後の心拍

AFTER = {"samples": [{"s": s, "heartRateBpm": 170 if s < 5 else 150, "powerW": 0} for s in range(61)]}


def put_after(c, data=AFTER, ride=ID, **kw):
    return c.put(f"/api/rides/{ride}/recovery", json=data, **kw)


def test_insights_for_each_ride(client):
    put(client, body(count=600))
    put(client, body(first=600, count=100, end=END))
    [one] = client.get("/api/insights").json()
    assert (one["id"], one["mode"], one["startedAtMs"]) == (ID, "mock", 1_790_000_000_000)
    assert one["curve"][0] == {"durationS": 5, "watts": 80, "fromS": 0}
    assert one["steady"]["state"] == "ok" and one["steady"]["heartRateBpm"] == 120
    assert one["recovery"] is None


def test_insights_leave_out_a_ride_in_progress(client):
    put(client, body())
    assert client.get("/api/insights").json() == []


def test_insights_follow_later_changes(client):
    put(client, body(end=END))
    assert client.get("/api/insights").json()[0]["curve"][-1]["durationS"] == 5
    put(client, body(first=10, count=10))
    assert client.get("/api/insights").json()[0]["curve"][-1]["durationS"] == 15
    client.delete(f"/api/rides/{ID}")
    assert client.get("/api/insights").json() == []


def test_recovery_is_kept_with_the_ride(client, path):
    put(client, body(end=END))
    client.get("/api/insights")
    assert put_after(client).status_code == 204
    assert put_after(client).status_code == 204
    assert client.get("/api/insights").json()[0]["recovery"] == {"fromBpm": 170, "toBpm": 150, "dropBpm": 20, "pedaling": False}
    client.delete(f"/api/rides/{ID}")
    assert sqlite3.connect(path).execute("SELECT count(*) FROM recovery").fetchone() == (0,)


def test_recovery_needs_a_finished_ride_and_valid_values(client):
    assert put_after(client).status_code == 404
    put(client, body())
    assert put_after(client).status_code == 404
    put(client, body(end=END))
    for bad in ({}, {"samples": [{"s": -1, "heartRateBpm": 1, "powerW": 1}]}, {"samples": AFTER["samples"] * 3}):
        assert put_after(client, bad).status_code == 422
    assert put_after(client, headers={"Origin": "http://evil.example"}).status_code == 403


def test_insights_and_recovery_need_a_session(path):
    with client_for(app_for(path), login=False) as c:
        assert c.get("/api/insights").status_code == 401
        assert put_after(c).status_code == 401


def test_rides_saved_by_the_first_version_are_kept(path):
    store = RideStore(path)
    with client_for(create_app(MockSource(), code=CODE, origins={ORIGIN}, static_dir=None, store=store)) as c:
        put(c, body(end=END))
    store.close()
    db = sqlite3.connect(path)
    db.executescript("DROP TABLE recovery; PRAGMA user_version = 1;")
    db.close()
    for _ in range(2):
        with client_for(app_for(path)) as c:
            assert len(c.get(f"/api/rides/{ID}").json()["samples"]) == 10
            assert put_after(c).status_code == 204


SECTIONS = {"routeId": "sky", "routeVersion": 1, "speedModel": 3, "mode": "mock", "cuts": [30, 60]}


def sections(c, **kw):
    return c.get("/api/sections", params={**SECTIONS, **kw})


def test_section_times_for_every_lap_of_rides_on_the_same_course(client):
    put(client, body(count=21, laps=2, lengthM=120, end={**END, "timeS": 20, "distanceM": 120}))
    for i, change in enumerate([{"routeId": "street"}, {"routeVersion": 2}, {"speedModel": 4}]):
        put(client, body(count=21, end=END, **change), ride=f"{i:032x}")
    assert sections(client).json() == [{"id": ID, "startedAtMs": 1_790_000_000_000, "laps": [[5, 5], [5, 5]]}]
    assert sections(client, mode="ble").json() == []


def test_sections_of_an_unfinished_ride_count_but_not_one_in_progress(client):
    put(client, body(count=8))
    assert sections(client).json() == []
    put(client, body(count=8, end={**END, "status": "ended", "timeS": 7, "distanceM": 42}))
    assert sections(client).json()[0]["laps"] == [[5, None]]


def test_section_request_is_checked(client, path):
    for bad in ([], [60, 30], [0, 30], [30, 30], ["x"], list(range(1, 60))):
        assert sections(client, cuts=bad).status_code == 422
    assert sections(client, mode="x").status_code == 422
    with client_for(app_for(path.with_name("other.db")), login=False) as c:
        assert sections(c).status_code == 401

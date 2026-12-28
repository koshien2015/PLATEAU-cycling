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

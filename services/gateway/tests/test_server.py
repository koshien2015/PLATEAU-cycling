import json
from contextlib import contextmanager

import jsonschema
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from gateway.sensors.mock import MockSource
from gateway.server.app import create_app

ORIGIN = "http://127.0.0.1:8000"
CODE = "ABCD2345"
WS_URL = "ws://127.0.0.1:8000/ws/telemetry"  # 相対 URL だと Host が testserver になる


def new_app(**kw):
    return create_app(MockSource(), code=CODE, origins={ORIGIN}, static_dir=None, **kw)


@contextmanager
def client_for(app, origin=ORIGIN, login=True):
    headers = {"Origin": origin} if origin else {}
    with TestClient(app, base_url=ORIGIN, headers=headers) as c:
        if login:
            assert c.post("/api/session", json={"code": CODE}).status_code == 204
        yield c


@pytest.fixture
def client():
    with client_for(new_app()) as c:
        yield c


def close_code(client):
    with client.websocket_connect(WS_URL) as ws:
        with pytest.raises(WebSocketDisconnect) as e:
            ws.receive_json()
    return e.value.code


def test_health_needs_no_auth():
    with client_for(new_app(), login=False) as c:
        r = c.get("/health")
        assert r.status_code == 200 and r.json() == {"status": "ok", "mode": "mock"}


def test_session_cookie_attributes():
    with client_for(new_app(), login=False) as c:
        cookie = c.post("/api/session", json={"code": CODE}).headers["set-cookie"].lower()
        assert "httponly" in cookie and "samesite=strict" in cookie


def test_session_wrong_code_401_then_429():
    with client_for(new_app(), login=False) as c:
        codes = [c.post("/api/session", json={"code": "WRONG"}).status_code for _ in range(10)]
        assert codes == [401] * 10
        assert c.post("/api/session", json={"code": CODE}).status_code == 429


def test_ws_without_cookie_closes_4401():
    with client_for(new_app(), login=False) as c:
        assert close_code(c) == 4401


@pytest.mark.parametrize("origin", ["http://evil.example", None])
def test_ws_bad_origin_rejected(client, origin):
    app = client.app
    with TestClient(app, base_url=ORIGIN, cookies=dict(client.cookies)) as other:
        headers = {"Origin": origin} if origin else {}
        with pytest.raises(WebSocketDisconnect):
            with other.websocket_connect(WS_URL, headers=headers):
                pass


def test_ws_streams_valid_telemetry(client, schema):
    with client.websocket_connect(WS_URL) as ws:
        got = [ws.receive_json() for _ in range(3)]
    for m in got:
        jsonschema.validate(m, schema)
    assert got[0]["seq"] < got[1]["seq"] < got[2]["seq"]


def test_two_clients_both_receive_and_one_can_leave(client):
    with client.websocket_connect(WS_URL) as a:
        with client.websocket_connect(WS_URL) as b:
            a.receive_json()
            assert b.receive_json()["powerW"] == 80
        assert [a.receive_json()["powerW"] for _ in range(3)] == [80] * 3


def test_fifth_client_closes_4429_and_slot_is_reusable(client):
    def connect():
        return client.websocket_connect(WS_URL)

    with connect() as a, connect() as b, connect() as c:
        with connect() as d:
            for ws in (a, b, c, d):
                ws.receive_json()
            assert close_code(client) == 4429
        with connect() as again:
            assert again.receive_json()["type"] == "telemetry"


def test_cookie_from_previous_run_is_4401(client):
    with TestClient(new_app(), base_url=ORIGIN, headers={"Origin": ORIGIN}, cookies=dict(client.cookies)) as c:
        assert close_code(c) == 4401


def test_mock_put_changes_stream(client):
    assert client.get("/api/mock").json()["powerW"] == 80
    with client.websocket_connect(WS_URL) as ws:
        ws.receive_json()
        assert client.put("/api/mock", json={"powerW": 120}).status_code == 200
        assert 120 in [ws.receive_json()["powerW"] for _ in range(4)]


@pytest.mark.parametrize("bad", [{"powerW": -1}, {"unknown": 1}])
def test_mock_put_rejects_bad_input(client, bad):
    assert client.put("/api/mock", json=bad).status_code == 422


def test_mock_needs_session_and_origin(client):
    with client_for(new_app(), login=False) as c:
        assert c.get("/api/mock").status_code == 401
        assert c.put("/api/mock", json={}).status_code == 401
    assert client.put("/api/mock", json={}, headers={"Origin": "http://evil.example"}).status_code == 403


def test_mock_is_404_with_real_sensor():
    class Ble(MockSource):
        mode = "ble"

    app = create_app(Ble(), code=CODE, origins={ORIGIN}, static_dir=None)
    with client_for(app) as c:
        assert c.get("/api/mock").status_code == 404
        assert c.put("/api/mock", json={}).status_code == 404


def test_unknown_host_header_rejected(client):
    assert client.get("/health", headers={"Host": "evil.example"}).status_code == 400


def test_serves_web_app(tmp_path):
    (tmp_path / "index.html").write_text("<p>app</p>", encoding="utf-8")
    app = create_app(MockSource(), code=CODE, origins={ORIGIN}, static_dir=tmp_path)
    with client_for(app, login=False) as c:
        assert "app" in c.get("/?code=x").text
        assert c.get("/api/none").status_code == 404

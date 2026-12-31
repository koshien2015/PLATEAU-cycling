"""BLE の実機ソース。機器は偽物に差し替える。通知のバイト列は MG03 で記録したもの。"""

import asyncio
import contextlib
import re
from types import SimpleNamespace

import pytest
from bleak.exc import BleakError

from gateway.sensors.ble import CPS, CSC, HRM, IBD, SERVICES, SILENT_S, BikeDecoder, BleSource, Found, log_file, scan_nearest
from gateway.sensors.known import KnownDevices

# 58rpm・57W、足を止めた直後（速度だけ残る）
RIDING = bytes.fromhex("6400e405740013003900")
COASTING = bytes.fromhex("64001201000014000000")


def cps(power: int, revs: int, ticks: int) -> bytes:
    return b"\x20\x00" + power.to_bytes(2, "little", signed=True) + revs.to_bytes(2, "little") + ticks.to_bytes(2, "little")


def as_dict(readings):
    return {r.kind: r.value for r in readings}


def test_mg03_indoor_bike_data():
    d = BikeDecoder()
    assert as_dict(d.decode(IBD, RIDING, 10.0)) == {"power": 57, "cadence": 58, "speed": pytest.approx(15.08)}
    assert as_dict(d.decode(IBD, COASTING, 11.0)) == {"power": 0, "cadence": 0, "speed": pytest.approx(2.74)}
    assert all(r.at == 12.0 for r in d.decode(IBD, RIDING, 12.0))


def test_same_value_from_two_services_is_used_once():
    d = BikeDecoder()
    d.decode(IBD, RIDING, 10.0)
    assert d.decode(CPS, cps(99, 1, 0), 10.1) == []


def test_bike_with_cycling_power_only():
    d = BikeDecoder()
    assert as_dict(d.decode(CPS, cps(80, 10, 0), 0.0)) == {"power": 80}
    assert as_dict(d.decode(CPS, cps(82, 11, 1024), 1.0)) == {"power": 82, "cadence": 60}
    # 新しい回転が来ない間は前の値を保ち、しばらく続いたら 0 にする
    assert as_dict(d.decode(CPS, cps(40, 11, 1024), 2.0)) == {"power": 40}
    assert as_dict(d.decode(CPS, cps(0, 11, 1024), 4.0)) == {"power": 0, "cadence": 0}


def test_cadence_sensor_fills_what_the_bike_does_not_send():
    d = BikeDecoder()
    d.decode(CPS, b"\x00\x00\x50\x00", 0.0)
    d.decode(CSC, b"\x02" + b"\x01\x00\x00\x00", 0.1)
    assert as_dict(d.decode(CSC, b"\x02" + b"\x02\x00\x00\x04", 1.1)) == {"cadence": 60}


def test_broken_data_is_ignored():
    assert BikeDecoder().decode(IBD, b"\x64", 0.0) == []


class FakeClient:
    """BleakClient の代わり。"""

    def __init__(self, uuids, on_disconnect, fail=False):
        self.uuids, self.on_disconnect, self.fail = uuids, on_disconnect, fail
        self.handlers = {}
        self.closed = False

    async def __aenter__(self):
        if self.fail:
            raise BleakError("cannot connect")
        return self

    async def __aexit__(self, *_):
        self.closed = True

    def has(self, uuid):
        return uuid in self.uuids

    async def start_notify(self, uuid, handler):
        self.handlers[uuid] = handler


class World:
    """周囲にある機器。devices の中身を変えると、次のスキャンに反映される。"""

    def __init__(self, **devices):
        self.devices = devices  # kind → 通知できる UUID
        self.clients = []
        self.fail_next = 0
        self.scan_steps = 2

    async def scan(self, wanted):
        """実物と同じく、見つかるまで（または時間切れまで）続ける。wanted は途中で変わる。"""
        for _ in range(self.scan_steps):
            await asyncio.sleep(0.005)
            found = {k: Found(k, f"fake {k}", -60, f"address of {k}") for k in wanted() if k in self.devices}
            if found:
                return found
        return {}

    def connect(self, device, on_disconnect):
        fail, self.fail_next = self.fail_next > 0, max(0, self.fail_next - 1)
        client = FakeClient(self.devices[device], on_disconnect, fail)
        self.clients.append((device, client))
        return client

    def client(self, kind):
        return [c for k, c in self.clients if k == kind][-1]


@contextlib.asynccontextmanager
async def running(world, **options):
    out = []
    source = BleSource(scan=world.scan, connect=world.connect, **{"retry_s": 0.01, "log": lambda _: None, **options})
    task = asyncio.create_task(source.run(out.append))
    try:
        yield source, out
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task


async def until(condition):
    async with asyncio.timeout(2):
        while not condition():
            await asyncio.sleep(0.005)


async def test_connects_and_forwards_readings():
    world = World(bike=[IBD, CPS, CSC])
    async with running(world) as (source, out):
        assert source.mode == "ble"
        await until(lambda: source.bike_state == "connected")
        assert source.heart_rate_state == "disconnected"  # 心拍計がなくても走れる
        world.client("bike").handlers[IBD](None, bytearray(RIDING))
        assert as_dict(out)["power"] == 57
    assert world.client("bike").closed


async def test_heart_rate_is_independent_and_can_join_later():
    world = World(bike=[IBD])
    async with running(world) as (source, out):
        await until(lambda: source.bike_state == "connected")
        world.devices["heart_rate"] = [HRM]
        await until(lambda: source.heart_rate_state == "connected")
        world.client("heart_rate").handlers[HRM](None, bytearray(b"\x00\x70"))
        assert as_dict(out) == {"heart_rate": 112}


async def test_heart_rate_without_skin_contact_is_not_used():
    world = World(heart_rate=[HRM])
    async with running(world) as (source, out):
        await until(lambda: source.heart_rate_state == "connected")
        world.client("heart_rate").handlers[HRM](None, bytearray(b"\x04\x00"))
        assert out == []


async def test_reconnects_after_disconnect_and_failed_attempts():
    world = World(bike=[IBD])
    world.fail_next = 2
    async with running(world) as (source, out):
        await until(lambda: source.bike_state == "connected")
        assert len(world.clients) == 3
        world.client("bike").on_disconnect()
        await until(lambda: source.bike_state != "connected")
        await until(lambda: source.bike_state == "connected")
        world.client("bike").handlers[IBD](None, bytearray(RIDING))
        assert as_dict(out)["power"] == 57


async def test_silent_connection_is_renewed():
    world, messages = World(bike=[IBD]), []
    async with running(world, silent_s={"bike": 0.05, "heart_rate": 60}, log=messages.append) as (source, _):
        await until(lambda: len(world.clients) >= 2 and source.bike_state == "connected")
        assert world.clients[0][1].closed
    assert any("バイク: データが届かなくなりました" in m for m in messages)


async def test_quiet_heart_rate_sensor_is_kept_when_the_bike_is_renewed():
    world = World(bike=[IBD], heart_rate=[HRM])
    async with running(world, silent_s={"bike": 0.05, "heart_rate": 60}):
        await until(lambda: sum(kind == "bike" for kind, _ in world.clients) >= 3)
        assert sum(kind == "heart_rate" for kind, _ in world.clients) == 1


def test_silent_bike_is_renewed_within_seconds():
    # MG03 は約 1 秒ごとに送ってくる。走行中に長く待つと、その間レースが止まる
    assert SILENT_S["bike"] <= 5


async def test_log_tells_when_and_how_the_connection_was_lost():
    world, messages = World(bike=[IBD]), []
    async with running(world, log=messages.append) as (source, _):
        await until(lambda: source.bike_state == "connected")
        world.client("bike").on_disconnect()
        await until(lambda: len(world.clients) == 2 and source.bike_state == "connected")
    first, lost, back = messages
    assert all(re.match(r"\d\d:\d\d:\d\d ", m) for m in messages)
    assert "接続しました" in first and "秒ぶり" not in first
    assert "バイク: 接続が切れました" in lost
    assert re.search(r"バイク: 接続しました（.*、\d+ 秒ぶり）", back)


async def test_details_explain_a_slow_reconnection():
    world, shown, details = World(bike=[IBD]), [], []
    async with running(world, log=shown.append, detail=details.append) as (source, _):
        await until(lambda: source.bike_state == "connected")
        world.fail_next = 2
        world.client("bike").on_disconnect()
        await until(lambda: len(world.clients) == 4 and source.bike_state == "connected")
    text = "\n".join(details)
    # 画面には同じ失敗を 1 回しか出さないが、ファイルには毎回残す
    assert sum("接続できません" in m for m in shown) == 1
    assert len(re.findall(r"バイク: 接続に失敗.*BleakError", text)) == 2
    assert len(re.findall(r"バイク: 見つかりました（探し始めて [\d.]+ 秒、電波 -60 dBm）", text)) == 4
    assert re.search(r"バイク: 接続にかかった時間 [\d.]+ 秒", text)
    assert all(m in details for m in shown)


async def test_details_tell_when_notifications_pause_and_come_back():
    world, details = World(bike=[IBD]), []
    async with running(world, detail=details.append, late_s=0.03) as (source, _):
        await until(lambda: source.bike_state == "connected")
        notify = world.client("bike").handlers[IBD]
        notify(None, bytearray(RIDING))
        notify(None, bytearray(RIDING))
        assert not any("途切れました" in m for m in details)
        await asyncio.sleep(0.05)
        notify(None, bytearray(RIDING))
    assert sum(bool(re.search(r"バイク: 通知が [\d.]+ 秒途切れました", m)) for m in details) == 1


async def test_bluetooth_off_is_reported_once_and_retried():
    world, messages, on = World(bike=[IBD]), [], []

    async def scan(wanted):
        if not on:
            raise BleakError("off")
        return await world.scan(wanted)

    source = BleSource(scan=scan, connect=world.connect, retry_s=0.01, log=messages.append)
    task = asyncio.create_task(source.run(lambda _: None))
    await asyncio.sleep(0.1)
    assert sum("Bluetooth" in m for m in messages) == 1
    on.append(True)
    await until(lambda: source.bike_state == "connected")
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task


async def test_bike_is_found_again_during_a_long_search_for_heart_rate():
    world = World(bike=[IBD])
    async with running(world) as (source, _):
        await until(lambda: source.bike_state == "connected")
        world.scan_steps = 10_000  # 心拍計を探し続けている
        await asyncio.sleep(0.05)
        world.client("bike").on_disconnect()
        await until(lambda: len(world.clients) == 2 and source.bike_state == "connected")


def fake_scanner(*adverts):
    """(秒, 規格, 強さ, 名前) の順に広告を流すスキャナー。"""

    class Scanner:
        def __init__(self, callback):
            self.callback = callback

        async def __aenter__(self):
            self.task = asyncio.create_task(self.play())

        async def __aexit__(self, *_):
            self.task.cancel()

        async def play(self):
            now = 0.0
            for at, uuids, rssi, name in adverts:
                await asyncio.sleep(at - now)
                now = at
                device = SimpleNamespace(address=name, name=name)
                self.callback(device, SimpleNamespace(service_uuids=uuids, rssi=rssi, local_name=name))

    return Scanner


BIKE, HEART = [min(SERVICES["bike"])], [min(SERVICES["heart_rate"])]


async def test_scan_picks_the_strongest_of_the_wanted_kind():
    scanner = fake_scanner((0, [], -20, "phone"), (0, HEART, -30, "belt"), (0.01, BIKE, -80, "far"), (0.02, BIKE, -50, "near"))
    found = await scan_nearest(lambda: {"bike"}, scanner=scanner, limit_s=1, settle_s=0.1)
    assert {k: f.name for k, f in found.items()} == {"bike": "near"}


async def test_scan_ends_soon_after_the_first_match():
    scanner = fake_scanner((0.05, BIKE, -50, "bike"))
    async with asyncio.timeout(1):
        assert await scan_nearest(lambda: {"bike", "heart_rate"}, scanner=scanner, limit_s=30, settle_s=0.05)


async def test_scan_gives_up_when_nothing_is_near():
    assert await scan_nearest(lambda: {"bike"}, scanner=fake_scanner(), limit_s=0.05, settle_s=0.01) == {}


def known_as(**names):
    known = KnownDevices()
    for kind, name in names.items():
        known.remember(kind, name, name)
    return known


async def test_known_device_is_chosen_at_once_even_when_another_is_stronger():
    scanner = fake_scanner((0, BIKE, -30, "neighbor"), (0.05, BIKE, -85, "mine"))
    async with asyncio.timeout(1):
        found = await scan_nearest(
            lambda: {"bike"}, scanner=scanner, limit_s=30, settle_s=20, patience_s=25, known=known_as(bike="mine")
        )
    assert found["bike"].name == "mine"


async def test_known_device_is_recognised_before_it_tells_what_it_is():
    async with asyncio.timeout(1):
        found = await scan_nearest(
            lambda: {"bike"}, scanner=fake_scanner((0, [], -80, "mine")), limit_s=30, settle_s=20, known=known_as(bike="mine")
        )
    assert found["bike"].name == "mine"


async def test_another_device_is_used_only_after_waiting_for_the_known_one():
    scanner = fake_scanner((0, BIKE, -30, "new"))
    began = asyncio.get_running_loop().time()
    found = await scan_nearest(lambda: {"bike"}, scanner=scanner, limit_s=1, settle_s=0.01, patience_s=0.2, known=known_as(bike="old"))
    assert found["bike"].name == "new"
    assert asyncio.get_running_loop().time() - began >= 0.19


async def test_finding_the_bike_does_not_let_in_a_strange_heart_rate_sensor():
    scanner = fake_scanner((0, HEART, -30, "stranger"), (0.02, BIKE, -80, "mine"))
    found = await scan_nearest(
        lambda: {"bike", "heart_rate"}, scanner=scanner, limit_s=1, settle_s=0.05, patience_s=0.8,
        known=known_as(bike="mine", heart_rate="belt"),
    )
    assert set(found) == {"bike"}


async def test_same_name_counts_when_the_address_has_changed():
    known = KnownDevices()
    known.remember("heart_rate", "old address", "HeartCast")
    scanner = fake_scanner((0, HEART, -30, "stranger"), (0.01, HEART, -70, "HeartCast"))
    found = await scan_nearest(lambda: {"heart_rate"}, scanner=scanner, limit_s=1, settle_s=0.05, patience_s=0.8, known=known)
    assert found["heart_rate"].name == "HeartCast"


async def test_connected_devices_are_remembered_but_failed_ones_are_not():
    world, known = World(bike=[IBD]), KnownDevices()
    world.fail_next = 1
    async with running(world, known=known) as (source, _):
        await until(lambda: len(world.clients) == 1)
        assert known.rank("bike", "address of bike", "") is None
        await until(lambda: source.bike_state == "connected")
        assert known.rank("bike", "address of bike", "") == 0


def test_known_devices_survive_a_restart_latest_first(tmp_path):
    path = tmp_path / "devices.json"
    known = KnownDevices(path)
    for address in ("a", "b", "a"):
        known.remember("heart_rate", address, f"name {address}")
    again = KnownDevices(path)
    assert [again.rank("heart_rate", x, "") for x in ("a", "b", "c")] == [0, 1, None]
    assert again.rank("bike", "a", "name a") is None
    assert not again.has("bike") and again.has("heart_rate")
    for i in range(20):
        again.remember("bike", str(i), "same")
    assert again.rank("bike", "0", "") is None


@pytest.mark.parametrize("text", ["", "{", "[]", '{"bike": 3}', '{"bike": [{"address": 1}]}', "\ud800"])
def test_broken_memory_is_ignored(tmp_path, text):
    path = tmp_path / "devices.json"
    path.write_text(text, "utf-8", errors="surrogatepass")
    known = KnownDevices(path)
    assert not known.has("bike")
    known.remember("bike", "a", "b")
    assert KnownDevices(path).has("bike")
    KnownDevices(tmp_path / "none" / "devices.json").remember("bike", "a", "b")  # 書けなくても止まらない


def test_log_file_keeps_the_newest_and_never_stops_the_ride(tmp_path):
    path = tmp_path / "ble.log"
    write = log_file(path, max_bytes=100)
    write("古い" * 30)
    write("次")
    log_file(path, max_bytes=100)("新しい")
    assert path.read_text("utf-8") == "新しい\n"
    assert (tmp_path / "ble.log.1").read_text("utf-8").endswith("次\n")
    log_file(tmp_path / "none" / "ble.log")("書けない場所でも止まらない")

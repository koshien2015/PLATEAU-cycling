from gateway.sensors.ble_cli import describe

IBD = "00002ad2-0000-1000-8000-00805f9b34fb"


def test_describe_known_uuid_shows_raw_and_decoded():
    s = describe(IBD, bytes.fromhex("4400720696005000"))
    assert "4400720696005000" in s and "power_w=80" in s


def test_describe_unknown_uuid_shows_raw_only():
    s = describe("0000fff1-0000-1000-8000-00805f9b34fb", b"\x01\x02")
    assert "0102" in s and "未知の形式" in s


def test_describe_malformed_does_not_raise():
    assert "解析失敗" in describe(IBD, b"\x44")


def test_connection_problems_are_explained_without_traceback(capsys, monkeypatch):
    from gateway.sensors import ble_cli

    async def fail(_args):
        raise TimeoutError

    monkeypatch.setitem(ble_cli.COMMANDS, "inspect", fail)
    assert ble_cli.main(["inspect", "--address", "00:00:00:00:00:00"]) == 1
    err = capsys.readouterr().err
    assert "別のアプリ" in err and "Traceback" not in err


def test_capture_has_no_device_identity(tmp_path):
    import json

    from gateway.sensors.ble_cli import Capture

    with Capture(tmp_path) as cap:
        cap.write(12, IBD, b"\x01\x02")
    [file] = tmp_path.iterdir()
    assert json.loads(file.read_text(encoding="utf-8")) == {"ms": 12, "uuid": IBD, "hex": "0102"}


def test_device_name_outside_console_encoding_does_not_crash(monkeypatch):
    import io
    import sys

    from gateway.sensors import ble_cli

    async def show(_args):
        print("🚴 bike")

    out = io.TextIOWrapper(io.BytesIO(), encoding="cp932")
    monkeypatch.setattr(sys, "stdout", out)
    monkeypatch.setitem(ble_cli.COMMANDS, "scan", show)
    assert ble_cli.main(["scan"]) == 0

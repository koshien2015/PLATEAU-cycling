import re
import subprocess
from pathlib import Path

import pytest

from gateway.server.__main__ import build_config, new_code


def config(*args):
    return build_config(["--source", "mock", *args])


def test_source_is_required():
    with pytest.raises(SystemExit):
        build_config([])


def test_source_is_mock_only_when_asked():
    assert config().source == "mock"
    assert build_config(["--source", "ble"]).source == "ble"


def test_default_is_localhost_only():
    c = config()
    assert c.host == "127.0.0.1" and c.port == 8000
    assert c.origins == {"http://127.0.0.1:8000", "http://localhost:8000"}


@pytest.mark.parametrize("ip", ["192.168.1.10", "10.0.0.5", "172.16.3.4"])
def test_lan_binds_only_that_private_address(ip):
    c = config("--lan", ip, "--port", "9000")
    assert c.host == ip and c.origins == {f"http://{ip}:9000"}


@pytest.mark.parametrize("ip", ["0.0.0.0", "8.8.8.8", "172.32.0.1", "169.254.1.1", "::", "abc"])
def test_lan_rejects_other_addresses(ip):
    with pytest.raises(SystemExit):
        config("--lan", ip)


def test_dev_origin_is_added():
    assert "http://localhost:5173" in config("--dev-origin", "http://localhost:5173").origins


def test_code_is_random_and_unambiguous():
    codes = {new_code() for _ in range(50)}
    assert len(codes) == 50
    assert all(re.fullmatch(r"[A-HJKMNP-Z2-9]{8}", c) for c in codes)


def test_rides_are_kept_at_the_repository_root_and_out_of_git(tmp_path):
    root = Path(__file__).parents[3]
    assert config().db == root / "rides.db"
    ignored = subprocess.run(["git", "check-ignore", "rides.db", "rides.db-journal", "devices.json"], cwd=root, capture_output=True, text=True)
    assert ignored.stdout.split() == ["rides.db", "rides.db-journal", "devices.json"]
    assert config("--db", str(tmp_path / "other.db")).db == tmp_path / "other.db"

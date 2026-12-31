"""gateway の起動。python -m gateway.server --source mock|ble [--lan <PC の LAN IPv4>]"""

from __future__ import annotations

import argparse
import os
import sqlite3
import sys
import time
from dataclasses import dataclass
from ipaddress import AddressValueError, IPv4Address, IPv4Network
from pathlib import Path

import uvicorn

from ..sensors.ble import BleSource, log_file
from ..sensors.known import KnownDevices
from ..sensors.mock import MockSource
from ..storage.rides import NewerDatabase, RideStore
from .app import create_app
from .qr import qr_text
from .security import new_code

ROOT = Path(__file__).parents[5]
WEB_DIST = ROOT / "apps" / "web" / "dist"
PRIVATE = [IPv4Network(n) for n in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")]


@dataclass(frozen=True)
class Config:
    source: str
    host: str
    port: int
    lan: bool
    origins: set[str]
    dev: bool
    db: Path


def _lan_address(text: str) -> str:
    try:
        ip = IPv4Address(text)
    except AddressValueError:
        raise argparse.ArgumentTypeError("PC の LAN IPv4 アドレスを指定してください") from None
    if not any(ip in net for net in PRIVATE):
        raise argparse.ArgumentTypeError("家庭内 LAN のアドレス（192.168.x.x など）だけを指定できます")
    return str(ip)


def build_config(argv: list[str] | None = None) -> Config:
    p = argparse.ArgumentParser(prog="gateway.server")
    p.add_argument("--source", required=True, choices=["mock", "ble"], help="mock は模擬センサー、ble は実機")
    p.add_argument("--lan", type=_lan_address, metavar="IPv4", help="LAN に公開するときの PC のアドレス")
    p.add_argument("--port", type=int, default=8000)
    p.add_argument("--dev-origin", help="開発用。Vite など、接続を許可するオリジン")
    p.add_argument("--db", type=Path, default=ROOT / "rides.db", help="走行記録のファイル。省略するとリポジトリの直下の rides.db")
    a = p.parse_args(argv)
    hosts = [a.lan] if a.lan else ["127.0.0.1", "localhost"]
    origins = {f"http://{h}:{a.port}" for h in hosts}
    if a.dev_origin:
        origins.add(a.dev_origin.rstrip("/"))
    return Config(a.source, hosts[0], a.port, bool(a.lan), origins, bool(a.dev_origin), a.db)


def main() -> int:
    config = build_config()
    if not (WEB_DIST / "index.html").exists() and not config.dev:
        print("画面のファイルがありません。先に次を実行してください: pnpm --filter web build", file=sys.stderr)
        return 1
    try:
        store = RideStore(config.db)
    except (NewerDatabase, OSError, sqlite3.Error) as e:
        # 記録できないまま走らせると、走り終えてから気づくことになる
        print(f"走行記録のファイルを開けません: {config.db}\n{e}", file=sys.stderr)
        return 1
    code = new_code()
    if config.source == "ble":
        ble_log = log_file(ROOT / "ble.log")
        ble_log(time.strftime("---- %Y-%m-%d %H:%M:%S 起動"))
        source = BleSource(detail=ble_log, known=KnownDevices(ROOT / "devices.json"))
    else:
        source = MockSource()
    app = create_app(
        source, code=code, origins=config.origins,
        static_dir=WEB_DIST if WEB_DIST.exists() else None, store=store,
    )
    if config.source == "ble":
        print("モード: 実機（BLE）。純正アプリを終了し、ペダルを回してバイクを起こしてください")
    else:
        print("モード: MOCK（模擬センサー。実機ではありません）")
    url = f"http://{config.host}:{config.port}/?code={code}"
    if config.lan and sys.stdout.isatty():
        os.system("")  # 古いコンソールで色の指定を有効にする
        print("iPad のカメラで読み取ると、画面が開きます（コードの入力は不要です）")
        print(qr_text(url, compact="WT_SESSION" in os.environ))
    print(f"走行記録: {config.db}")
    print(f"接続コード: {code}")
    print(f"開く URL: {url}", flush=True)
    # アクセスログには接続コード付きの URL が残るため出さない
    uvicorn.run(app, host=config.host, port=config.port, access_log=False, log_level="warning", ws_max_size=1024)
    return 0


if __name__ == "__main__":
    sys.exit(main())

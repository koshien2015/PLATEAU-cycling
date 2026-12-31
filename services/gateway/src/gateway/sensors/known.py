"""一度つながった機器を覚えて、次からはその機器を優先する。"""

from __future__ import annotations

import json
import os
from pathlib import Path

# 種類ごとに覚える数。心拍計を日によって使い分けても、どれも覚えておける
KEEP = 5
# アドレスが違い、名前だけが同じものは、アドレスまで同じものより後にする
NAME_ONLY = 100


class KnownDevices:
    """新しくつながった順に覚える。path を渡すと、起動し直しても忘れない"""

    def __init__(self, path: Path | None = None) -> None:
        self._path = path
        self._devices: dict[str, list[tuple[str, str]]] = {}
        try:
            saved = json.loads(path.read_text("utf-8")) if path else {}
            self._devices = {
                kind: [(str(d["address"]), str(d["name"])) for d in devices][:KEEP] for kind, devices in saved.items()
            }
        except (OSError, ValueError, TypeError, KeyError, AttributeError):
            pass

    def has(self, kind: str) -> bool:
        return bool(self._devices.get(kind))

    def rank(self, kind: str, address: str, name: str) -> int | None:
        """小さいほど優先。覚えていなければ None。

        iPhone の心拍アプリはアドレスがときどき変わるので、名前だけが同じ機器も覚えているものとして扱う。
        """
        devices = self._devices.get(kind, [])
        for i, (known, _) in enumerate(devices):
            if known == address:
                return i
        for i, (_, known) in enumerate(devices):
            if known and known == name:
                return NAME_ONLY + i
        return None

    def remember(self, kind: str, address: str, name: str) -> None:
        old = self._devices.get(kind, [])
        new = [(address, name), *(d for d in old if d[0] != address)][:KEEP]
        if not address or new == old:
            return
        self._devices[kind] = new
        if not self._path:
            return
        saved = {k: [{"address": a, "name": n} for a, n in devices] for k, devices in self._devices.items()}
        try:
            # 書いている途中で止まっても、前の内容が残るようにする
            temporary = self._path.with_name(self._path.name + ".tmp")
            temporary.write_text(json.dumps(saved, ensure_ascii=False, indent=2), "utf-8")
            os.replace(temporary, self._path)
        except (OSError, ValueError):
            pass

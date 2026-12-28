"""家庭内 LAN 用の簡易認証。起動ごとに変わる接続コードとメモリ上のセッションを使う。"""

from __future__ import annotations

import hmac
import secrets
import time
from collections import deque

COOKIE = "pc_session"
SESSION_S = 12 * 60 * 60
MAX_FAILURES = 10
FAILURE_WINDOW_S = 60
# 見間違えやすい 0/O、1/I/L を除く
CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def new_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(8))


class TooManyAttempts(Exception):
    pass


class Sessions:
    def __init__(self, code: str) -> None:
        self._code = code.encode()
        self._sessions: dict[str, float] = {}
        self._failures: deque[float] = deque()

    def open(self, code: str) -> str | None:
        """正しければ新しいセッション ID、誤りなら None。"""
        now = time.monotonic()
        while self._failures and self._failures[0] <= now - FAILURE_WINDOW_S:
            self._failures.popleft()
        if len(self._failures) >= MAX_FAILURES:
            raise TooManyAttempts
        if not hmac.compare_digest(code.strip().upper().encode(), self._code):
            self._failures.append(now)
            return None
        self._sessions = {k: v for k, v in self._sessions.items() if v > now}
        token = secrets.token_urlsafe(32)
        self._sessions[token] = now + SESSION_S
        return token

    def valid(self, token: str | None) -> bool:
        return token is not None and self._sessions.get(token, 0) > time.monotonic()

"""接続用の URL を、端末に QR コードで出す。"""

from __future__ import annotations

import segno

BLACK, WHITE = 16, 231  # 端末の配色に左右されないよう、色を番号で指定する
RESET = "\x1b[0m"


def qr_text(url: str, *, compact: bool) -> str:
    """compact は 1 文字に縦 2 升を入れる。「▀」が全角になる古いコンソールでは使えない。"""
    # 誤り訂正は最小にして、升目を減らす
    rows = [list(row) for row in segno.make(url, error="l", micro=False).matrix_iter(border=2)]

    def color(dark: int) -> int:
        return BLACK if dark else WHITE

    if not compact:
        return "\n".join("".join(f"\x1b[48;5;{color(m)}m  " for m in row) + RESET for row in rows)
    if len(rows) % 2:
        rows.append([0] * len(rows[0]))
    return "\n".join(
        "".join(f"\x1b[38;5;{color(top)};48;5;{color(low)}m▀" for top, low in zip(upper, lower)) + RESET
        for upper, lower in zip(rows[::2], rows[1::2])
    )

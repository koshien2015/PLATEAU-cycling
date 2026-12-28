import re

import segno

from gateway.server.qr import qr_text

URL = "http://192.168.1.10:8000/?code=ABCDEFGH"


def modules(text: str, compact: bool) -> list[list[int]]:
    """端末の表示を、黒 1・白 0 の升目に戻す。"""
    rows = []
    for line in text.splitlines():
        cells = re.findall(r"\x1b\[([\d;]+)m(▀|  )", line)
        if compact:
            pairs = [re.fullmatch(r"38;5;(\d+);48;5;(\d+)", c).groups() for c, _ in cells]
            rows += [[int(top == "16") for top, _ in pairs], [int(low == "16") for _, low in pairs]]
        else:
            rows.append([int(c == "48;5;16") for c, _ in cells])
    return rows


def test_shows_the_url_as_qr_in_both_styles():
    expected = [list(row) for row in segno.make(URL, error="l", micro=False).matrix_iter(border=2)]
    assert modules(qr_text(URL, compact=False), False) == expected
    # 2 行を 1 行にまとめるので、端数の行は白で埋まる
    assert modules(qr_text(URL, compact=True), True)[: len(expected)] == expected


def test_colors_do_not_leak_and_compact_fits_the_default_window():
    text = qr_text(URL, compact=True)
    assert all(line.endswith("\x1b[0m") for line in text.splitlines())
    assert len(text.splitlines()) <= 20

# Render
#
# Purpose: Present a cell-bounded outline, help and plain text snapshots.
#
# This module:
# - Keep untrusted text separate from terminal control sequences

from unicodedata import east_asian_width, combining

from document import TAGS
from navigation import Navigation

HELP = """j/k   Move down/up
h     Fold or parent
l     Open or child
Arrows also work
Space Toggle fold
Enter Toggle fold
[ ]   Pan long rows
g/G   First/last
PgUp/PgDn Page
/     Search + Enter
n/N   Next/prev hit
f     Cycle filter
open includes tags
r     Reload file
Esc   Cancel
q     Quit"""


def clean(text: str, ascii_only: bool) -> str:
    return "".join(
        c if c.isprintable() and (not ascii_only or c.isascii()) else "?" for c in text
    )


def cells(c: str) -> int:
    if combining(c):
        return 0
    return 2 if east_asian_width(c) in "WF" else 1


def clip(text: str, width: int, offset: int = 0) -> str:
    if width <= 0:
        return ""
    used = 0
    out = ""
    for c in text:
        size = cells(c)
        if offset > 0:
            offset -= size
            continue
        if used + size > width:
            while used >= width:
                used -= cells(out[-1])
                out = out[:-1]
            return out + ">"
        out += c
        used += size
    return out


def label(nav: Navigation, i: int, ascii_only: bool) -> str:
    node = nav.doc.nodes[i]
    if node.status:
        prefix = "[x]" if node.status == "done" else "[ ]"
        if node.status in TAGS:
            prefix += " #" + node.status
    elif i in nav.folded:
        prefix = "+" if ascii_only else "▸"
    else:
        prefix = "-" if ascii_only else "▾"
    return "  " * len(node.parents) + prefix + " " + clean(node.label, ascii_only)


def plain(nav: Navigation, ascii_only: bool) -> str:
    lines = [label(nav, i, ascii_only) for i in nav.rows]
    return "\n".join([clean(nav.doc.title, ascii_only), *lines])


def max_pan(nav: Navigation, columns: int, ascii_only: bool) -> int:
    current = nav.selected
    if current is None:
        return 0
    length = sum(map(cells, label(nav, current, ascii_only)))
    width = max(1, columns - 1)
    return length - width + 1 if length > width else 0


def page_size(height: int) -> int:
    return max(1, height - 2)


def frame(
    nav: Navigation,
    columns: int,
    height: int,
    ascii_only: bool,
    message: str = "",
    pan: int = 0,
    help_row: int | None = None,
) -> str:
    width = max(1, columns - 1)
    page = page_size(height)
    rows: list[str] = []
    if help_row is not None:
        title = "Keys"
        rows = [
            clip(line, width) for line in HELP.splitlines()[help_row : help_row + page]
        ]
        message = "j/k scroll  ? back"
    else:
        position = nav.index + 1 if nav.rows else 0
        title = f"{nav.status} {position}/{len(nav.rows)}  " + clean(
            nav.doc.title, ascii_only
        )
        start = max(0, min(nav.index - page // 3, len(nav.rows) - page))
        for i in nav.rows[start : start + page]:
            selected = i == nav.selected
            text = label(nav, i, ascii_only)
            offset = (
                min(pan, max_pan(nav, columns, ascii_only)) if pan and selected else 0
            )
            text = ("<" if offset else "") + clip(text, width - bool(offset), offset)
            style = "7" if selected else "1" if not nav.doc.nodes[i].status else "0"
            rows.append(f"\x1b[{style}m{text}\x1b[0m")
        if not rows:
            rows.append(clip("No rows. f filter, r reload", width))
    if height >= 3:
        rows.insert(0, "\x1b[1m" + clip(title, width) + "\x1b[0m")
    if height >= 2:
        footer = message or "? keys  q quit  / find  f filter  r reload  Space fold"
        rows.extend([""] * (height - len(rows) - 1))
        rows.append(clip(clean(footer, ascii_only), width))
    return "\x1b[H" + "\r\n".join(row + "\x1b[K" for row in rows) + "\x1b[J"

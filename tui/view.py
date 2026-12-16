# View
#
# Purpose: Run a read-only Markdown viewer on a POSIX terminal.
#
# This module:
# - Connect file loading and ANSI keyboard input to the outline

import argparse
import codecs
import os
from pathlib import Path
import select
import signal
import sys
import termios
import tty
from types import FrameType

from document import Document, parse
from navigation import FILTERS, Navigation
from render import HELP, clean, frame, max_pan, page_size, plain

KEYS = {
    "\r": "enter",
    "\n": "enter",
    "\x7f": "backspace",
    "\b": "backspace",
    "\x1b": "esc",
    "[A": "k",
    "[B": "j",
    "[C": "l",
    "[D": "h",
    "[5~": "pgup",
    "[6~": "pgdn",
    "[H": "g",
    "[F": "G",
}


def load(path: Path) -> Document:
    return parse(path.read_text(encoding="utf-8-sig", errors="replace"))


def keypress() -> str:
    decoder = codecs.getincrementaldecoder("utf-8")("replace")
    char = ""
    while not char:
        byte = os.read(0, 1)
        if not byte or byte in (b"\x03", b"\x04"):
            raise KeyboardInterrupt
        char = decoder.decode(byte)
    if char == "\x1b" and select.select([0], [], [], 0.04)[0]:
        sequence = os.read(0, 1)
        if sequence not in (b"[", b"O"):
            return "esc"
        while len(sequence) < 16 and select.select([0], [], [], 0.04)[0]:
            sequence += os.read(0, 1)
            if 64 <= sequence[-1] <= 126:
                break
        return KEYS.get("[" + sequence[1:].decode("ascii", "replace"), "unknown")
    return KEYS.get(char, char)


def browse(nav: Navigation, path: Path, ascii_only: bool) -> None:
    message = ""
    draft: str | None = None
    help_row: int | None = None
    pan = 0
    while True:
        size = os.get_terminal_size()
        page = page_size(size.lines)
        prompt = message if draft is None else "/" + draft + "_"
        sys.stdout.write(
            frame(nav, size.columns, size.lines, ascii_only, prompt, pan, help_row)
        )
        sys.stdout.flush()
        while not select.select([0], [], [], 0.25)[0]:
            if size != os.get_terminal_size():
                break
        else:
            key = keypress()
            if draft is not None:
                if key == "enter":
                    nav.query = draft.strip()
                    draft = None
                    key = "n"
                else:
                    if key == "esc":
                        draft = None
                    elif key == "backspace":
                        draft = draft[:-1]
                    elif len(key) == 1 and key.isprintable():
                        draft += key
                    continue
            if key == "q":
                return
            if help_row is not None:
                if key in ("j", "k"):
                    last = max(0, len(HELP.splitlines()) - page)
                    help_row = min(last, max(0, help_row + (1 if key == "j" else -1)))
                else:
                    help_row = None
                continue
            message = ""
            if key in ("[", "]"):
                step = max(1, size.columns // 2)
                pan = min(
                    max_pan(nav, size.columns, ascii_only),
                    max(0, pan + (step if key == "]" else -step)),
                )
                continue
            pan = 0
            if key == "?":
                help_row = 0
            elif key == "/":
                draft = ""
            elif key in ("n", "N"):
                if nav.query:
                    message = (
                        "/" if nav.search(1 if key == "n" else -1) else "No match: "
                    ) + nav.query
            elif key == "r":
                try:
                    nav.reload(load(path))
                    message = "Reloaded"
                except OSError as exc:
                    message = f"Reload failed: {exc.strerror}"
            else:
                nav.move(key, page)


def interrupt(signum: int, stack: FrameType | None) -> None:
    raise KeyboardInterrupt


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Read a Markdown task map. Press ? for keys."
    )
    parser.add_argument(
        "file",
        type=Path,
        nargs="?",
        default=Path("todo.md"),
        help="Markdown file (default: ./todo.md)",
    )
    parser.add_argument("--status", choices=FILTERS, default="all")
    parser.add_argument("--plain", action="store_true", help="print once without ANSI")
    parser.add_argument(
        "--ascii", action="store_true", help="use only ASCII characters"
    )
    args = parser.parse_args()
    path: Path = args.file
    ascii_only = bool(args.ascii or sys.stdout.encoding.lower() != "utf-8")
    try:
        nav = Navigation(load(path), args.status)
    except OSError as exc:
        parser.error(clean(str(exc), ascii_only))
    if (
        args.plain
        or not (sys.stdin.isatty() and sys.stdout.isatty())
        or os.getenv("TERM") == "dumb"
    ):
        print(plain(nav, ascii_only))
        return 0
    signal.signal(signal.SIGTERM, interrupt)
    saved = termios.tcgetattr(0)
    try:
        tty.setraw(0)
        sys.stdout.write("\x1b[?1049h\x1b[?25l")
        browse(nav, path, ascii_only)
    except KeyboardInterrupt:
        return 130
    finally:
        termios.tcsetattr(0, termios.TCSADRAIN, saved)
        print("\x1b[0m\x1b[?25h\x1b[?1049l", end="", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())

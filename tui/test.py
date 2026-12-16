# Test
#
# Purpose: Check parsing, navigation, safe output and terminal behavior.
#
# This module:
# - Exercise the viewer with temporary files and a pseudo-terminal

import fcntl
import os
from pathlib import Path
import random
import re
import select
import struct
import subprocess
import sys
from tempfile import TemporaryDirectory
import termios
import unittest

from document import parse
from navigation import Navigation
from render import cells, frame, plain

SAMPLE = """# Checklist
## Home
### Chores
- [ ] Wash towels #now
- [x] Sweep floor
## Errands
- [ ] Buy towels #next
- [ ] Pick up mail
"""
CLI = [sys.executable, "-B", str(Path(__file__).resolve().with_name("view.py"))]


class OutlineTests(unittest.TestCase):
    def test_flat_list(self) -> None:
        doc = parse(
            "\ufeff- [ ] Try this #idea\r\n- [X] Sent #now\n- [ ] #next week\nnotes"
        )
        self.assertEqual([n.status for n in doc.nodes], ["idea", "done", "open"])
        self.assertTrue(all(not n.parents for n in doc.nodes))
        self.assertEqual(doc.nodes[1].label, "Sent #now")
        self.assertEqual(doc.nodes[2].label, "#next week")

    def test_filters(self) -> None:
        doc = parse(SAMPLE)
        self.assertEqual(doc.title, "Checklist")
        self.assertEqual(Navigation(doc, "now").rows, [0, 1, 2])
        self.assertEqual(Navigation(doc, "open").rows, [0, 1, 2, 4, 5, 6])
        self.assertEqual(Navigation(doc, "done").rows, [0, 1, 3])
        self.assertEqual(Navigation(doc, "untagged").rows, [4, 6])
        self.assertEqual(Navigation(doc, "idea").rows, [])

    def test_search_and_reload(self) -> None:
        nav = Navigation(parse(SAMPLE))
        nav.move("h", 2)
        self.assertEqual(nav.rows, [0, 4, 5, 6])
        nav.reload(parse("- [ ] First\n" + SAMPLE))
        self.assertEqual(nav.selected, 1)
        self.assertEqual(nav.folded, {1})
        nav.query = "TOWELS"
        for direction, row in [(1, 3), (1, 6), (1, 3), (-1, 6)]:
            self.assertTrue(nav.search(direction))
            self.assertEqual(nav.selected, row)
        self.assertFalse(nav.folded)
        nav.reload(parse(""))
        self.assertFalse(nav.search(1))
        self.assertIsNone(nav.selected)

    def test_controls_are_text(self) -> None:
        nav = Navigation(parse("# a\x1b]2;title\x07\n- [ ] b\x9b5m\u202e界"))
        output = plain(nav, True)
        self.assertTrue(output.isascii())
        self.assertNotRegex(output, r"[\x07\x1b]")
        self.assertNotRegex(frame(nav, 40, 6, False), r"[\x07\x9b\u202e]|\x1b\]")

    def test_navigation_and_width(self) -> None:
        rng = random.Random(31)
        nav = Navigation(parse(SAMPLE))
        for _ in range(300):
            if rng.random() < 0.1:
                noise = "".join(rng.choices("# []-x\x00\x1b\n界\u0301", k=60))
                nav.reload(parse(SAMPLE + "- [ ] " + noise))
            nav.move(
                rng.choice(["j", "k", "l", "h", "f", " ", "G", "g", "pgdn", "pgup"]), 4
            )
            if nav.rows:
                self.assertIn(nav.selected, nav.rows)
            for i in nav.rows:
                self.assertTrue(set(nav.doc.nodes[i].parents).issubset(nav.rows))
            width, height = rng.randrange(2, 40), rng.randrange(1, 10)
            output = frame(nav, width, height, False, pan=rng.randrange(20))
            lines = re.sub(r"\x1b\[\d*[mHKJ]", "", output).split("\r\n")
            self.assertEqual(len(lines), height)
            self.assertTrue(all(sum(map(cells, line)) < width for line in lines))

    def test_default_file_and_pipe(self) -> None:
        with TemporaryDirectory() as folder:
            path = Path(folder, "todo.md")
            path.write_text("- [ ] Read #now\n- [x] Mail\n", encoding="utf-8")
            data = subprocess.check_output(
                [*CLI, "--status", "now"], cwd=folder, timeout=4
            )
            self.assertEqual(data, b"Mind map\n[ ] #now Read\n")

    def test_long_row(self) -> None:
        nav = Navigation(parse("- [ ] begin " + "word " * 20 + "end"))
        self.assertIn("begin", frame(nav, 20, 4, True))
        self.assertIn("end", frame(nav, 20, 4, True, pan=200))

    def test_terminal(self) -> None:
        master, slave = os.openpty()
        self.addCleanup(os.close, master)
        self.addCleanup(os.close, slave)
        saved = termios.tcgetattr(slave)
        fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 6, 24, 0, 0))

        def wait_for(marker: bytes) -> None:
            output = b""
            while marker not in output:
                self.assertTrue(select.select([master], [], [], 3)[0], output)
                output += os.read(master, 8192)

        with TemporaryDirectory() as folder:
            path = Path(folder, "todo.md")
            path.write_text(SAMPLE, encoding="utf-8")
            proc = subprocess.Popen(
                [*CLI, "--ascii"],
                cwd=folder,
                stdin=slave,
                stdout=slave,
                env={**os.environ, "TERM": "xterm"},
            )
            try:
                wait_for(b"all 1/7")
                os.write(master, b" ")
                wait_for(b"all 1/4")
                os.write(master, b"/wash\r")
                wait_for(b"all 3/7")
                os.write(master, b"\x1b[Bf")
                wait_for(b"open 1/6")
                path.unlink()
                os.write(master, b"r")
                wait_for(b"Reload failed")
                path.write_text("- [ ] Revised", encoding="utf-8")
                os.write(master, b"r")
                wait_for(b"Revised")
                os.write(master, b"q")
                self.assertEqual(proc.wait(timeout=3), 0)
                self.assertEqual(termios.tcgetattr(slave), saved)
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait(timeout=3)


if __name__ == "__main__":
    unittest.main()

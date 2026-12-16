# Mind map

View a Markdown checklist as a foldable tree in a browser or terminal. Both viewers are read-only. Edit the file in your usual editor.

## File format

One task per line is enough.

~~~md
- [ ] Buy seeds
- [x] Find a pot
~~~

Optional headings give the tree a title (`#`), branches (`##`) and groups (`###`). An unchecked task can end with `#now`, `#next` or `#idea`. Open includes all unchecked tasks. Untagged shows only unchecked tasks without these tags. See [todo.md](todo.md).

These viewers read lines, so checkbox examples inside fenced blocks count too. Inline Markdown stays plain text.

## Browser

Open [index.html](index.html) locally. Choose **Open Markdown** to replace the built-in example with a local file. Reopen the file after editing. Use `/` to search, Escape to reset filters and the group headings to fold tasks. No uploads or external dependencies.

When served over HTTP, the page reads `todo.md` beside it on reload. Keep private lists off public servers.

## Terminal

Requires Python 3.10+ on a POSIX terminal. For Termux install Python and Git with `pkg install python git`.

~~~sh
git clone https://github.com/popcat19/mind-map.git
cd mind-map
python3 tui/view.py
python3 tui/view.py ~/notes/todo.md --plain --ascii --status now
~~~

Without a path the viewer opens `todo.md` in the working directory. Omit `--plain` for interactive navigation. Unicode character widths are approximate. Use `--ascii` on limited terminals.

| Keys | Action |
| --- | --- |
| j / k | Move down or up |
| h / l | Fold or descend |
| Space or Enter | Toggle group |
| / then n or N | Search and step through matches |
| f | Cycle status filters |
| [ or ] | Pan long lines |
| r | Reload the file |
| ? / q | Help or quit |

Run `python3 -B tui/test.py` to check the terminal viewer.

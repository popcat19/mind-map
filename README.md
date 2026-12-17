# Mind map

> [!NOTE]
> mah dawg hereby admits to contributing multiple revolutionarily fire ideas into le mind-map repository.
> the code ~~written~~ honerably contributed by yours truly is provided under no psychological guarantee.
> it may, under selectively appawoofed commit(s), deterministically reproduce hot immutable garbage.
>
> le dawg had spent decades in another universe to calculate le owner's mental capacity.
> le results suggest it is currently equivalent to a blazingly fast Intel Core 2 Duo SU9300 with a whopping 512 MB of PC2-5300!
>
> absolutely never trust your own (in)sanity within this vicinity.
> most importantly, have fun experimenting!

View a Markdown checklist as a foldable tree. The browser and standalone terminal viewers are read-only. The Pi extension adds operator-reviewed changes and live task progress.

## File format

One task per line is enough.

~~~md
- [ ] Buy seeds
- [x] Find a pot
~~~

Optional headings give the tree a title (`#`), branches (`##`) and groups (`###`). An unchecked task can end with `#now`, `#next` or `#idea`. Open includes all unchecked tasks. Untagged shows only unchecked tasks without these tags. See [todo.md](todo.md).

These viewers read lines, so checkbox examples inside fenced blocks count too. Inline Markdown stays plain text.

## Pi extension

Install from GitHub with `pi install git:github.com/popcat19/mind-map`. Run `/reload` in an open session. Tested with Pi 1.10.0. Pi supplies the runtime libraries.

- `/map` opens the selected or configured tracker. The fallback is `./todo.md`.
- `/map ~/notes/tasks.md` selects an existing UTF-8 Markdown file up to 1 MiB. The agent can read its tasks through `mind_map`. Use `/map reset` to forget the selection and return to the configured tracker.
- `p` pins a task above the editor. Tool activity and agent updates appear there. `/map off` clears the pin. Pins reset on session changes or reload.

Top-level branches start open and nested groups start folded. Search expands the groups that contain matches. Move with `j/k` or Up and Down. Enter expands a folded group, enters an open group or opens task details. In an empty group it starts a new task. Space toggles a group or reviews a checkbox. Escape leaves details, clears a search, moves to the parent or closes the map at the root. Use `q` to return directly to chat.

Click a group to fold or expand it, or a task to open its details. The wheel moves through the tree and scrolls long details, help and reviews. Click a shortcut such as `[Enter]`, its padding or its label to run the action. Click a filter number, name or count to select it. Changes still require approval.

The tree and group preview follow Markdown order. The left gutter shows the original file line, including gaps after filtering or folding. Alternating backgrounds follow visible rows. The tree heading shows the current position in the filtered list.

The layout follows the terminal dimensions. Quiet bands mark top-level groups and inspector sections. Group details show the Markdown file path. The bottom bar combines the current mode, feedback and shortcuts. It wraps to two rows in narrow terminals. Search and add prompts reuse the same space. Press `?` for the full key list. Set `mindMap.nerdFont` to `true` for extra heading icons with a compatible font. UTF-8 box drawing is the default.

From the tree or task details, use Space to review a checkbox, `p` to pin or unpin, and `a` to add a task. Wide task panes repeat shortcuts from the bottom bar when space permits. In details, scroll with Up and Down or Page Up and Page Down. Use `/` to search, `r` to reload and `?` for help.

Use Left and Right to cycle filter tabs. `Shift+Tab` and `Tab` work too, as do `F` and `f`. The active tab has a distinct background. Narrow terminals hide counts first, then labels, then all but the active tab. The full list stays in `?` help. Jump directly with `1` All, `2` Open, `3` Now, `4` Next, `5` Idea, `6` Done or `7` Untagged. Search and add prompts accept digits as text. In review, Tab switches between Dismiss and Approve.

**Review edits** with Space on a task or `a` to add below the selection. Agent proposals offer Approve, Dismiss and Request revision. Only Approve writes through this extension. It checks the file again before replacing it. Other editors, separate agent tools and Syncthing can still change the file independently.

**Agent workflow** uses `mind_map` with action `list` and optional `status`, `query` or `offset`. Reuse the returned revision and line with `progress`, `complete` or `reopen`. For `add`, supply the revision, text and an optional anchor line. Refresh after edits.

The map uses the alternate screen and restores chat on exit. Folded branches show how many matching tasks they hide. Enter focuses the detail pane and keeps the tree visible from 72 columns up. On smaller screens, Escape returns to the tree. Press `?` for the symbol key. In a review, use the left or right arrow to select Approve, then Enter to confirm. Dismiss is selected by default.

With Pi themes named `pmd-*` or `system`, the tracker reads `$XDG_CONFIG_HOME/stylix/palette.json` (normally `~/.config/stylix/palette.json`) on load. Missing, invalid or opposite-mode palettes fall back to Pi theme colors. Run `/reload` after a palette change.

[PMD color roles](pi/palette.ts) use Base16 slots. Headings use base06, groups base0D, task labels base05, metadata base0F and guides base04. Keyboard focus uses base00 on base06. The inactive selection stays visible on base02. Task markers stay distinct without color.

Shortcuts use [PMD glyph v1](https://dawn.wine/popcat19/project-minimalist-design/src/commit/2a42fe7c9dfce83d5cdbbc73c2937fb9075b64a0/src/ts/pmd/glyph.ts). The [local copy](vendor/pmd/glyph.ts) keeps Pi offline and independent of a PMD checkout. Only the focused brackets and key get a background. Primary actions use heading text, pinned actions use the pin color and disabled hints have no mouse target. One unpainted cell on either side keeps enabled shortcuts easy to click.

| ● Now | → Next | ◇ Idea | ○ Open | ✓ Done | ◆ Pinned |
| --- | --- | --- | --- | --- | --- |
| base0D | base09 | base0E | base05 | base0C | base0C |

### Tracker preferences

Add this section to Pi's `settings.json` and run `/reload`. Pi merges trusted project settings from `.pi/settings.json`. For a project override, set `mindMap.path` there.

~~~json
{
  "mindMap": {
    "defaultPath": "./todo.md",
    "rememberPath": true,
    "defaultFilter": "now",
    "showProgress": true,
    "nerdFont": false,
    "projects": {
      "~/garden": {
        "default": "~/notes/garden.md",
        "termux": "~/storage/shared/notes/garden.md"
      }
    }
  }
}
~~~

The manager and agent share one tracker per session. The first matching choice wins.

1. Explicit `/map path` for this session
2. `mindMap.path`
3. Closest matching project directory in `projects`, including subdirectories
4. Last successful explicit selection in this working directory when `rememberPath` is true
5. `defaultPath`, normally `./todo.md`

Use absolute or home-relative project keys. A path can be a string or a default/termux pair. Relative files in `projects` resolve from the matched directory. Other relative files resolve from the working directory. Termux needs Android storage access for `~/storage/shared`. Run `termux-setup-storage` if needed. Missing files report an error so edits cannot silently switch trackers.

Path memory is off by default. It stores only the path under `$XDG_STATE_HOME/pi/mind-map` or `~/.local/state/pi/mind-map`. The default opening filter is all. The agent can still list all tasks. Set `showProgress` to false to hide the widget.

### Extension tests

In a disposable checkout with Node 22.24+ run the following commands. This keeps development packages outside the installed Pi extension.

~~~sh
npm install --no-save --no-package-lock @earendil-works/pi-coding-agent@1.10.0
node --experimental-strip-types --test tests/pi.test.mjs
~~~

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

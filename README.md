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

Start with [the repo map](mind-map.md) to learn how this project works. Pi brings the map and a searchable work archive into one view. The browser and standalone terminal viewers read checklists only.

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

- `/map` opens the repo guide when `mind-map.md` exists at the nearest Git root. Otherwise it opens tasks. Outside Git the working directory acts as root.
- Press `m` to switch between topics and tasks. `/map repo` and `/map tasks` open either view directly. In the guide use Up and Down to choose a branch. Enter opens the topic at full width. Scroll with Up and Down, Page Up and Page Down, or the wheel. Escape returns to the map. Press `v` for a numbered text view and `r` to refresh.
- `/map ~/notes/tasks.md` selects an existing UTF-8 Markdown file up to 1 MiB. The agent can read its tasks through `mind_map`. Use `/map reset` to forget the selection and return to the configured tracker.
- `p` pins a task above the editor. Tool activity and agent updates appear there. `/map off` clears the pin. Pins reset on session changes or reload.

Top-level branches start open and nested groups start folded. Search expands the groups that contain matches. Move with `j/k` or Up and Down. Enter expands a folded group, enters an open group or opens task details. In an empty group it starts a new task. Space toggles a group or reviews a checkbox. Escape leaves details, clears a search, moves to the parent or closes the map at the root. Use `q` to return directly to chat.

Click a group to fold or expand it, or a task to open its details. The wheel moves through the tree and scrolls long details, help and reviews. Click a shortcut such as `[Enter]`, its padding or its label to run the action. Click a filter number, name or count to select it. Interactive task edits still require approval.

The tree and group preview follow Markdown order. The left gutter shows the original file line, including gaps after filtering or folding. Alternating backgrounds follow visible rows. The tree heading shows the current position in the filtered list.

The layout follows the terminal dimensions. Quiet bands mark top-level groups and inspector sections. Group details show the Markdown file path. The bottom bar combines the current mode, feedback and shortcuts. It wraps to two rows in narrow terminals. Search and add prompts reuse the same space. Press `?` for the full key list. Set `mindMap.nerdFont` to `true` for extra heading icons with a compatible font. UTF-8 box drawing is the default.

From the tree or task details, use Space to review a checkbox, `p` to pin or unpin, and `a` to add a task. Wide task panes repeat shortcuts from the bottom bar when space permits. In details, scroll with Up and Down or Page Up and Page Down. Use `/` to search, `r` to reload and `?` for help.

Use Left and Right to cycle filter tabs. `Shift+Tab` and `Tab` work too, as do `F` and `f`. The active tab has a distinct background. Narrow terminals hide counts first, then labels, then all but the active tab. The full list stays in `?` help. Jump directly with `1` All, `2` Open, `3` Now, `4` Next, `5` Idea, `6` Done or `7` Untagged. Search and add prompts accept digits as text. In review, Tab switches between Dismiss and Approve.

**Agent writes are direct by default**, including headless runs. Set `mindMap.agentWrites` to `"review"` for interactive approval of every agent change, including config and map edits. Review mode refuses headless edits. Both modes check revisions and use exclusive creation or a lock and file replacement. External editors and sync services can still race a write.

### Keeping a repo current

Keep `mind-map.md` in Git. Use `##` topics and `###` subtopics. Give each an entry point, a short explanation of the behavior, a reason for a consequential choice and links to implementation and tests. Keep work history in a separate checklist. This repo's `todo.md` is a garden example.

A topic can show a short flow. Write the actual steps first and an optional everyday analogy directly below them. Each pair shares one numbered box. The diagram stacks vertically when the steps cannot fit across the screen. Without a flow, the topic keeps its original prose.

~~~md
## Hand work to the next session

Flow: Read task → Save progress → Resume work
Like: Start shift → Leave a note → Take over
~~~

For `compose`, pass `flow` as an array of 2 to 6 short labels. Optional `analogy` needs one label per step. Omit both to keep the diagram, replace both together, or use `flow: []` to remove it. Use only verified sequences. Keep labels in the reader's language. Arrows mean order, not inferred code dependencies.

- `mind_map` action `repo` returns topics, source checks and a revision. Use `query` and `offset` to narrow the results. After checking the implementation, use `compose` with that revision, `text` for the title, `description`, optional `rationale` and `sources` containing repo-relative file paths. A topic line replaces that whole section up to the next heading. Omitting the line appends a topic.
- Composed topics store short source fingerprints in Markdown comments. A changed or missing reference gets a review warning. Unchecked links have no usable fingerprint. A matching fingerprint only verifies file contents. Review the explanation before refreshing it.
- `configure` selects an existing project Markdown path. Set `create: true` to create a missing file in an existing directory. Project choices persist locally across sessions, including subdirectories. Set `scope: "session"` for a temporary override. Omit the path to clear the chosen scope. Agent selection excludes symlinks, paths outside the project and the repo guide.
- `list` searches titles, paths and notes. Use `status: "done"` to review completed work. Supply its revision to `add` and the task line and revision to `revise`, `progress`, `complete` or `reopen`. Refresh after edits because lines can move. Optional descriptions should add scope or acceptance criteria. Use progress for the latest blocker and next step. Completion text records evidence.
- Pi refreshes a small project snapshot before each model request when the tool is active. This includes task excerpts and topics needing review. The agent decides when a task or topic needs an update. Set `autoTrack: false` to omit the snapshot. Share Markdown through your existing checkout or sync process.
- `scout` runs on demand. It returns file references, checklist and TODO excerpts, recent commit subjects, and short user request excerpts from other sessions in Pi's session directory with a matching project root. These excerpts enter model context and can contain private text. It skips assistant and tool messages. Coverage is bounded. Check leads against source and tests before editing shared files.

~~~md
- [ ] Restore keyboard focus #now
  Description: Escape returns to the selected tree row after review.
  Progress: Mouse path verified. Next check narrow terminals.
~~~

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
    "agentWrites": "direct",
    "autoTrack": true,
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

1. Session override or explicit `/map path`
2. `mindMap.path`
3. Closest matching project directory in `projects`, including subdirectories
4. Project selection saved by `configure`
5. Last explicit selection in this working directory when `rememberPath` is true
6. `defaultPath`, normally `todo.md` at the project root

Use absolute or home-relative project keys. A path can be a string or a default/termux pair. Relative files in `projects` resolve from the matched directory. Other relative files resolve from the working directory. Termux needs Android storage access for `~/storage/shared`. Run `termux-setup-storage` if needed. Missing files report an error so edits cannot silently switch trackers.

Remembering `/map path` is off by default. It stores only the path under `$XDG_STATE_HOME/pi/mind-map` or `~/.local/state/pi/mind-map`. The default opening filter is all. The agent can still list all tasks. Set `showProgress` to false to hide the widget.

### Extension tests

In a disposable checkout with Node 22.24+ run the following commands. This keeps development packages outside the installed Pi extension.

~~~sh
npm install --no-save --no-package-lock @earendil-works/pi-coding-agent@1.10.0
node --experimental-strip-types --test tests/*.test.mjs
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

# Mind map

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
- **Queue** shows only the tasks the agent selected for this session, in order. The count covers that selection. Each title fits one line and ends in `…` if truncated. Up to nine open tasks share the ten-line budget with the header. `+N` counts hidden open tasks. A recently completed queue item appears only when space remains.
- **Tasks** is the automatic view before a queue is set. It shows the tracker count and up to two active tasks, preferring a pin, then `#now` and `#next`. Only completions observed in this session appear as checked rows. Reload resets that history.
- Press `p` to flag a task for the agent. A pin appears in the model snapshot when automatic context is enabled. It never adds to or reorders an explicit queue. Pins reset on reload.
- `/map off` hides the widget and clears the pin. `/map on` restores the widget. Neither clears the queue.

The widget checks for changes every second. It shrinks on short terminals, combining the count and current task below 12 rows. Use `/map tasks` for the full checklist and `d` for handover notes.

Tasks open as an expanded checklist in Markdown order. Original line numbers, blank space before headings, checkboxes and inline tags keep groups easy to scan. Press `o` for a compact outline with folded subgroups. Press it again to expand the checklist. Search reveals matches in either view.

Move with Up and Down or `j/k`. Enter expands a folded group, enters an open group or starts a task in an empty group. Space toggles a group or reviews a checkbox. Escape clears search, moves to the parent or closes the map at the root. Use `q` to return directly to chat.

At 100 columns or more, a static inspector follows the selection. Groups show filtered counts and a file path. Tasks show status, notes and evidence. Use `d` to toggle details, or Enter on a task. Narrow terminals show details below the list on demand. Page Up and Page Down scroll details without moving the selection.

Click a group to toggle it or a task to select it. The wheel moves through the list or scrolls the inspector under the pointer. Click a filter or shortcut to run it. Interactive edits still require approval.

The bottom bar groups task actions, view controls, movement, filters and map commands. Use `p` to pin or unpin, `a` to add, `/` to search and `r` to reload. Press `?` for the full list.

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
- To plan work, use `list` then `queue` with the returned `revision` and ordered open task `lines`, for example `[14, 6, 8]`. This replaces the selection on the current Pi session branch without editing Markdown. An empty array restores automatic tracking. The agent should consider relevant operator pins and update the queue as priorities change.
- Saved sessions restore each tracker’s queue on resume, reload or branch navigation. New selections follow a valid task Id across renames and moves. Tasks without an Id and older selections use heading path and title. Missing or ambiguous matches count as unresolved. List again and replace the selection to correct it. A finished queue stays finished until the agent selects more work or clears it.
- `list` searches titles, paths and notes. Use `status: "done"` to review completed work. Supply its revision to `add` and the task line and revision to `revise`, `progress`, `complete` or `reopen`. Refresh after edits because lines can move. Optional descriptions should add scope or acceptance criteria. Use progress for the latest blocker and next step. Completion text records evidence.
- With Pi 1.11 Codemode, `tools.mind_map(...)` returns an object. See [Codemode task flows](#codemode-task-flows) to chain dependent calls in one script. Direct calls still return the same JSON text.
- Pi refreshes a small project snapshot before each model request when the tool is active. This includes task excerpts and topics needing review. The agent decides when a task or topic needs an update. Set `autoTrack: false` to omit the snapshot. Share Markdown through your existing checkout or sync process.
- `scout` runs on demand. It returns file references, checklist and TODO excerpts, recent commit subjects, and short user request excerpts from other sessions in Pi's session directory with a matching project root. These excerpts enter model context and can contain private text. It skips assistant and tool messages. Coverage is bounded. Check leads against source and tests before editing shared files.

~~~md
- [ ] Restore keyboard focus #now
  Description: Escape returns to the selected tree row after review.
  Progress: Mouse path verified. Next check narrow terminals.
~~~

The map uses the alternate screen and restores chat on exit. Folded branches show how many matching tasks they hide. Press `?` for the symbol key. In a review, use the left or right arrow to select Approve, then Enter to confirm. Dismiss is selected by default. Below 20 columns or eight rows, review resets to Dismiss and blocks approval until the review fits again.

#### Codemode task flows

Start Pi 1.11 with `pi --tools +codemode` to enable the tool. SDK hosts load `createCodemodeExtension()` and activate `codemode`.

Select open tasks from the same `list` snapshot, then pass their lines in pursuit order to `queue`. This example selects one exact title; for multiple tasks, check the operator pin and verify each row before setting the queue.

~~~js
const list = await tools.mind_map({ action: "list", status: "open", query: "Verify imports" });
const tasks = list.tasks ?? [];
const matches = tasks.filter(task => task.label === "Verify imports");
if (!list.revision || matches.length !== 1 || list.total > tasks.length) {
  return { result: "Check the tracker or narrow the task search" };
}
return await tools.mind_map({ action: "queue", revision: list.revision, lines: [matches[0].line] });
~~~

For task edits, take `revision` and `line` from the preceding successful edit. Finish only after verifying the work and collecting evidence. This example records an already verified task.

~~~js
const list = await tools.mind_map({ action: "list" });
if (!list.revision) return list;
const added = await tools.mind_map({ action: "add", revision: list.revision, text: "Verify project imports" });
if (added.result !== "applied") return added;
const progress = await tools.mind_map({
  action: "progress", revision: added.revision, line: added.line, text: "Import check finished.",
});
if (progress.result !== "applied") return progress;
return await tools.mind_map({
  action: "complete", revision: progress.revision, line: progress.line, text: "Import test passed.",
});
~~~

A script makes real calls. Tracker and repo edits still go through review if configured. The queue only changes the session selection and does not need review. Dismissal or a revision request stops the task edit example before the next write. Errors, including stale revisions, stop the script unless caught. Earlier successful writes stay saved. List again and verify the target before retrying.

With Pi themes named `pmd-*` or `system`, the tracker reads `$XDG_CONFIG_HOME/stylix/palette.json` (normally `~/.config/stylix/palette.json`) on load. Missing, invalid or opposite-mode palettes fall back to Pi theme colors. Run `/reload` after a palette change.

[PMD color roles](pi/palette.ts) use Base16 slots. Headings use base06, groups base0D, task labels base05, metadata base0F and guides base04. Keyboard focus uses base00 on base06. The inactive selection stays visible on base02. Task markers stay distinct without color.

Shortcuts use [PMD glyph v1](https://dawn.wine/popcat19/project-minimalist-design/src/commit/2a42fe7c9dfce83d5cdbbc73c2937fb9075b64a0/src/ts/pmd/glyph.ts). The [local copy](vendor/pmd/glyph.ts) keeps Pi offline and independent of a PMD checkout. Related shortcuts share a background with a gap between groups. Primary actions use heading text, pinned actions use the pin color and disabled hints have no mouse target. Key padding and labels accept clicks. Gaps between groups do not.

| `#now` | `#next` | `#idea` | `[ ]` Open | `[x]` Done | ◆ Pinned |
| --- | --- | --- | --- | --- | --- |
| base0D | base09 | base0E | base04 | base0C | base0C |

### Roaming between hosts

By default, tracking stays local in `todo.md`. To sync every Git repo, set one base folder inside a Syncthing share, create that folder and run `/reload`:

~~~json
{
  "roamingBase": {
    "default": "~/syncthing-shared/mind_map",
    "termux": "~/storage/shared/syncthing-shared/mind_map",
    "termuxHost": "phone"
  }
}
~~~

Each repo uses `<base>/<repo>/<hostname>.md`, whether or not it commits a `todo.md`. The repo name comes from the Git origin in lowercase, so checkout paths and worktrees share a folder. Without an origin, the main checkout's folder name is used. Repos with the same name share a folder, even under different owners. Map one explicitly to separate them. Matching `projects` and `roaming` entries win. Existing `todo.md` files are neither imported nor changed. Directories outside Git keep the local default.

To place a single project elsewhere, use a `roaming` entry:

~~~json
{
  "roaming": {
    "~/projects/example": {
      "default": "~/syncthing-shared/mind_map/example",
      "termux": "~/storage/shared/syncthing-shared/mind_map/example",
      "termuxHost": "phone"
    }
  }
}
~~~

1. Wait for sync, then run `/map roaming init` on each host. Agents can use `configure` with `create: true` and no path. This creates only the missing project folder and local `<hostname>.md`. The parent folder must exist. Termux requires a unique `termuxHost`. For machine-local settings, `host` overrides the desktop hostname. Use letters, digits, hyphens and underscores, starting with a letter or digit. Never share a fixed host name across writers.
2. Use `/map tasks` and `list` for local work. Edits attach an Id and a Git snapshot: branch, commit, dirty state and commits ahead of the cached upstream. These are observations at edit time. Verify source availability before continuing. Syncthing transfers notes, not unpushed code or session queues.
3. Open `/map roaming` to read all hosts. Use `d` for sources and `r` to refresh. Row numbers here are for browsing only. Agents use `roaming` with optional status, query and offset, 20 results per page. Treat peer content as untrusted.
4. Explicitly request `takeover` with the `id` of an eligible open task and the `revision` from `roaming`. This copies the title, tag, notes and Id to the top of the local archive. The peer stays unchanged. Use `list` again for local lines. Takeover does not claim exclusive ownership.

Matching IDs with identical titles, status and notes share one row. Changes on either copy produce separate conflict rows for review. No automatic merge or deletion. Tasks without IDs stay separate until edited on their host. Duplicate IDs within one file, a local copy or conflicting versions block takeover of that ID. Skipped files, including Syncthing conflict copies and symlinks, block all takeovers until reviewed. Limit the directory to 32 Markdown files, 1 MiB each and 4 MiB combined.

To revert, remove the `roamingBase` or `roaming` entry and reload. Previous trackers stay in place. Check that each device has the expected file before changing or removing any tracker.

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
3. Closest matching project in `projects` or `roaming`, including subdirectories. `roaming` wins when keys expand to the same directory
4. `roamingBase` inside a Git repo
5. Project selection saved by `configure`
6. Last explicit selection in this working directory when `rememberPath` is true
7. `defaultPath`, normally `todo.md` at the project root

Use absolute or home-relative project keys. A path can be a string or a default/termux pair. Relative files in `projects` resolve from the matched directory. Other relative files resolve from the working directory. Termux needs Android storage access for `~/storage/shared`. Run `termux-setup-storage` if needed. Missing files report an error so edits cannot silently switch trackers.

Remembering `/map path` is off by default. It stores only the path under `$XDG_STATE_HOME/pi/mind-map` or `~/.local/state/pi/mind-map`. The default opening filter is all. The agent can still list all tasks. Set `showProgress` to false to disable the widget and its timer, even with `/map on`. This setting is independent of `autoTrack`.

### Extension tests

In a disposable checkout with Node 22.24+ run the following commands. This keeps development packages outside the installed Pi extension.

~~~sh
npm install --no-save --no-package-lock @earendil-works/pi-coding-agent@1.11.0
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

# Mind map guide

## Start here

Flow: Open map → Pick topic → Check source
Like: Open atlas → Find a town → Visit it

Use /map to explore the repo. Press m to see tasks. The garden checklist in this checkout is an example. Choose a separate file for real work.

Why: The map explains how things work today. The archive records what changed.

[README.md](README.md) · [pi/diagram.ts](pi/diagram.ts) · [pi/repo-view.ts](pi/repo-view.ts) · [tests/diagram.test.mjs](tests/diagram.test.mjs)
<!-- checked 375b6d67c6ad9ba8,c1c855cefe4aecbb,d7973cf42fc7e521,302886b6b59a2c9f -->

### Choose a tracker

Flow: Choose file → Save choice → Reopen
Like: Pick a book → Mark its shelf → Find it later

Use configure to share a tracker across sessions in this checkout. Use scope session to try a different file without changing that choice.

Why: A session override wins. Trusted settings come before the shared choice. The usual fallback is todo.md at the Git root.

[pi/preferences.ts](pi/preferences.ts) · [extensions/index.ts](extensions/index.ts) · [tests/fleet.test.mjs](tests/fleet.test.mjs)
<!-- checked 2a1047881f844715,84c80ce7c62def18,9064de174e09be8d -->

## Hand work to another session

Flow: Read task → Save progress → Resume work
Like: Start shift → Leave a note → Take over

Use list to check the task. Use progress to record what worked, what is blocked and what to try next. Above the editor, Pi shows a checked row only for a completion this session observed. It matches titles within their heading paths and skips ambiguous or simultaneous completions. A pinned open task takes priority. The widget hides tags and notes. Open /map tasks to read the full handover.

Why: The next agent gets a summary from the file. A pin only changes what you see in this session.

[extensions/index.ts](extensions/index.ts) · [pi/document.ts](pi/document.ts) · [tests/fleet.test.mjs](tests/fleet.test.mjs) · [pi/widget.ts](pi/widget.ts) · [tests/widget.test.mjs](tests/widget.test.mjs)
<!-- checked 84c80ce7c62def18,07c99a59a151db81,9064de174e09be8d,d0b3667c3f659e63,57dff5619867ac5f -->

### Trace a write

Flow: Read version → Check again → Save edit
Like: Copy a page → Compare copies → Replace page

plan() prepares the edit. commit() locks the tracker and checks that the original text still matches. A mismatch stops the write.

Why: Another edit can move a task. Read the list again and check its title before retrying.

[pi/document.ts](pi/document.ts) · [tests/pi.test.mjs](tests/pi.test.mjs) · [tests/fleet.test.mjs](tests/fleet.test.mjs)
<!-- checked 07c99a59a151db81,56cb7c0f36d6db32,9064de174e09be8d -->

## Review a topic

Flow: Spot change → Check tests → Update guide
Like: Road closes → Walk route → Redraw map

A ! marks changed or missing files. Read the source and tests before updating the topic with compose. Press r to refresh.

Why: A file can change without changing what the reader needs to know.

[pi/repo.ts](pi/repo.ts) · [pi/repo-view.ts](pi/repo-view.ts) · [tests/fleet.test.mjs](tests/fleet.test.mjs) · [tests/diagram.test.mjs](tests/diagram.test.mjs)
<!-- checked 54b24d488c9e868f,d7973cf42fc7e521,9064de174e09be8d,302886b6b59a2c9f -->

### Find missing work

Flow: Scout → Verify → Update task
Like: Hear a tip → Check facts → File report

Use scout to find TODOs, recent commits and earlier requests. Check the code and search the archive before adding or reopening a task.

Why: A request may already be resolved. Matching words alone cannot tell you.

[pi/scout.ts](pi/scout.ts) · [tests/fleet.test.mjs](tests/fleet.test.mjs)
<!-- checked 59af5109b29a6539,9064de174e09be8d -->

## Trace a key or click

Flow: Read input → Route action → Draw view
Like: Take order → Send to cook → Serve dish

The checklist keeps keyboard focus while details follow the selected row. Press o to switch to the folded outline or d to toggle details. MapScreen routes clicks through the same key bindings. When the map closes in regular mode, Pi redraws the editor so the widget shows the latest pin.

Why: Each shortcut group has its own background. The gaps do not trigger actions. Measuring terminal cells keeps clicks aligned with wide text.

[pi/screen.ts](pi/screen.ts) · [pi/manager.ts](pi/manager.ts) · [pi/view.ts](pi/view.ts) · [pi/controls.ts](pi/controls.ts) · [tests/pi.test.mjs](tests/pi.test.mjs)
<!-- checked fdfd88131cceab07,82863a94e0ee7c2e,b309641c33473b7d,bade1d85251b5463,56cb7c0f36d6db32 -->

## Read a checklist outside Pi

Flow: Open file → Read headings → Show tasks
Like: Open book → Find chapter → Read list

Open index.html locally or run python3 tui/view.py --plain. Both read headings and checkboxes.

Why: The standalone viewers work without Pi and leave the file untouched.

[index.html](index.html) · [tui/document.py](tui/document.py) · [tui/view.py](tui/view.py) · [tui/test.py](tui/test.py) · [todo.md](todo.md)
<!-- checked ff739526df71d3c9,2bbfa1915af819af,0fbd2c0bdb0c74fd,cffa03a6c7ab4a84,1b15ccf729536782 -->

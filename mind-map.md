# Mind map guide

## Start here

Flow: Open map → Pick topic → Check source
Like: Open atlas → Find a town → Visit it

Use /map to explore the repo. Press m to see tasks. The garden checklist in this checkout is an example. Choose a separate file for real work.

Why: The map explains how things work today. The archive records what changed.

[README.md](README.md) · [pi/diagram.ts](pi/diagram.ts) · [pi/repo-view.ts](pi/repo-view.ts) · [tests/diagram.test.mjs](tests/diagram.test.mjs)
<!-- checked 2e4b7c0ec96dd045,c1c855cefe4aecbb,c2cba1b0ffb51349,302886b6b59a2c9f -->

### Choose a tracker

Flow: Choose file → Save choice → Reopen
Like: Pick a book → Mark its shelf → Find it later

Use configure to share a tracker across sessions in this checkout. Use scope session to try a different file without changing that choice.

Why: A session override wins. Trusted settings come before the shared choice. The usual fallback is todo.md at the Git root.

[pi/preferences.ts](pi/preferences.ts) · [extensions/index.ts](extensions/index.ts) · [tests/fleet.test.mjs](tests/fleet.test.mjs)
<!-- checked 2a1047881f844715,39bc5630e290f1ce,85db3cf83c830000 -->

## Hand work to another session

Flow: Read task → Save progress → Resume work
Like: Start shift → Leave a note → Take over

Use list to check the task. Use progress to record what worked, what is blocked and what to try next.

Why: The next agent gets a summary from the file. A pin only changes what you see in this session.

[extensions/index.ts](extensions/index.ts) · [pi/document.ts](pi/document.ts) · [tests/fleet.test.mjs](tests/fleet.test.mjs)
<!-- checked 39bc5630e290f1ce,07c99a59a151db81,85db3cf83c830000 -->

### Trace a write

Flow: Read version → Check again → Save edit
Like: Copy a page → Compare copies → Replace page

plan() prepares the edit. commit() locks the tracker and checks that the original text still matches. A mismatch stops the write.

Why: Another edit can move a task. Read the list again and check its title before retrying.

[pi/document.ts](pi/document.ts) · [tests/pi.test.mjs](tests/pi.test.mjs) · [tests/fleet.test.mjs](tests/fleet.test.mjs)
<!-- checked 07c99a59a151db81,86ca0011275efff6,85db3cf83c830000 -->

## Review a topic

Flow: Spot change → Check tests → Update guide
Like: Road closes → Walk route → Redraw map

A ! marks changed or missing files. Read the source and tests before updating the topic with compose. Press r to refresh.

Why: A file can change without changing what the reader needs to know.

[pi/repo.ts](pi/repo.ts) · [pi/repo-view.ts](pi/repo-view.ts) · [tests/fleet.test.mjs](tests/fleet.test.mjs) · [tests/diagram.test.mjs](tests/diagram.test.mjs)
<!-- checked 54b24d488c9e868f,c2cba1b0ffb51349,85db3cf83c830000,302886b6b59a2c9f -->

### Find missing work

Flow: Scout → Verify → Update task
Like: Hear a tip → Check facts → File report

Use scout to find TODOs, recent commits and earlier requests. Check the code and search the archive before adding or reopening a task.

Why: A request may already be resolved. Matching words alone cannot tell you.

[pi/scout.ts](pi/scout.ts) · [tests/fleet.test.mjs](tests/fleet.test.mjs)
<!-- checked 59af5109b29a6539,85db3cf83c830000 -->

## Trace a key or click

Flow: Read input → Route action → Draw view
Like: Take order → Send to cook → Serve dish

MapScreen sends input to the current view, prompt or review. The renderer records the clickable area of each shortcut as it draws.

Why: A character can occupy more than one terminal cell. Measuring cells keeps the click area aligned.

[pi/screen.ts](pi/screen.ts) · [pi/manager.ts](pi/manager.ts) · [pi/view.ts](pi/view.ts) · [pi/controls.ts](pi/controls.ts) · [tests/pi.test.mjs](tests/pi.test.mjs)
<!-- checked 60b481c25e061c6e,66d695d39b43d3f6,95798664be97b9de,a432b27a278e24d8,86ca0011275efff6 -->

## Read a checklist outside Pi

Flow: Open file → Read headings → Show tasks
Like: Open book → Find chapter → Read list

Open index.html locally or run python3 tui/view.py --plain. Both read headings and checkboxes.

Why: The standalone viewers work without Pi and leave the file untouched.

[index.html](index.html) · [tui/document.py](tui/document.py) · [tui/view.py](tui/view.py) · [tui/test.py](tui/test.py) · [todo.md](todo.md)
<!-- checked ff739526df71d3c9,2bbfa1915af819af,0fbd2c0bdb0c74fd,cffa03a6c7ab4a84,1b15ccf729536782 -->

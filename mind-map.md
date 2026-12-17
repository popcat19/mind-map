# Mind map guide

## Start here

Open /map in Pi and follow a topic to its source and tests. Press m for the work archive. In this checkout, todo.md is a garden fixture. Select a separate tracker before recording real work.

Why: The guide explains current behavior. The archive keeps decisions, unfinished steps and evidence from completed tasks.

[README.md](README.md) · [extensions/index.ts](extensions/index.ts) · [tests/fleet.test.mjs](tests/fleet.test.mjs)
<!-- checked 14c45290b79659d3,2912adde44717c8a,85db3cf83c830000 -->

## Choose a tracker

Start at source() in the extension. An explicit session choice wins. Trusted settings precede the shared project selection. The fallback is todo.md at the Git root.

Why: Local path memory lets sessions in the same checkout share a file without committing machine-specific settings.

[pi/preferences.ts](pi/preferences.ts) · [extensions/index.ts](extensions/index.ts) · [tests/fleet.test.mjs](tests/fleet.test.mjs)
<!-- checked 2a1047881f844715,2912adde44717c8a,85db3cf83c830000 -->

## Hand work to another session

Read the current task with list. Record the result, blocker and next check using progress. The next agent sees a short snapshot before each model request. Search done tasks for earlier evidence.

Why: The durable record lives beside the checkbox. A pin only changes what the operator sees in the current session.

[extensions/index.ts](extensions/index.ts) · [pi/document.ts](pi/document.ts) · [tests/fleet.test.mjs](tests/fleet.test.mjs)
<!-- checked 2912adde44717c8a,07c99a59a151db81,85db3cf83c830000 -->

## Trace a write

plan() prepares a change against the current snapshot. commit() obtains a lock, checks the source again and replaces it. If a revision is stale, list again and identify the task by content before retrying.

Why: New notes move later lines. Reusing an old line number could change a different task.

[pi/document.ts](pi/document.ts) · [tests/pi.test.mjs](tests/pi.test.mjs) · [tests/fleet.test.mjs](tests/fleet.test.mjs)
<!-- checked 07c99a59a151db81,86ca0011275efff6,85db3cf83c830000 -->

## Review a topic

A ! marks a missing or changed reference. Read the cited source and behavior test, correct the explanation with compose, then press r to check again.

Why: A hash flags edits anywhere in a cited file. Only a reader can tell whether the behavior changed.

[pi/repo.ts](pi/repo.ts) · [pi/repo-view.ts](pi/repo-view.ts) · [tests/fleet.test.mjs](tests/fleet.test.mjs)
<!-- checked ffa269dfff2c1fc5,56526fcf7ec5d1d1,85db3cf83c830000 -->

## Find missing work

Use scout on demand. Cross-check a TODO, commit or earlier request against current behavior. Search list before adding a task or reopening an archived one.

Why: A request can be obsolete. Matching words suggest possible tasks but cannot establish completion.

[pi/scout.ts](pi/scout.ts) · [tests/fleet.test.mjs](tests/fleet.test.mjs)
<!-- checked 59af5109b29a6539,85db3cf83c830000 -->

## Trace a key or click

MapScreen routes input to the repo view, prompt, review or task manager. The renderer registers clickable cell ranges as it draws shortcuts.

Why: Measuring visible terminal cells keeps pointer targets aligned with styled and wide text.

[pi/screen.ts](pi/screen.ts) · [pi/manager.ts](pi/manager.ts) · [pi/view.ts](pi/view.ts) · [pi/controls.ts](pi/controls.ts) · [tests/pi.test.mjs](tests/pi.test.mjs)
<!-- checked b0e0ef50577b531d,66d695d39b43d3f6,95798664be97b9de,a432b27a278e24d8,86ca0011275efff6 -->

## Read a checklist outside Pi

Open index.html locally or run python3 tui/view.py --plain. Both readers use heading and checkbox lines. Test parser changes against the garden example.

Why: The standalone viewers need no Pi runtime and leave the source file untouched.

[index.html](index.html) · [tui/document.py](tui/document.py) · [tui/view.py](tui/view.py) · [tui/test.py](tui/test.py) · [todo.md](todo.md)
<!-- checked ff739526df71d3c9,2bbfa1915af819af,0fbd2c0bdb0c74fd,cffa03a6c7ab4a84,1b15ccf729536782 -->

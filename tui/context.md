# Terminal viewer

- document.py: Parse headings and one-line tasks into an ordered outline.
- navigation.py: Track selection, folds, status filters and search across reloads.
- render.py: Present a cell-bounded outline, help and plain text snapshots.
- view.py: Run a read-only Markdown viewer on a POSIX terminal.
- test.py: Check parsing, navigation, safe output and terminal behavior.

## Vocabulary

The outline is the domain. A document is the aggregate root for its ordered nodes.
The terminal is infrastructure. Only the entry point reads files and keyboard events.

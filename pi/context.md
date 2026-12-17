# Pi tracker

- `document.ts` reads checkbox notes and commits revision-checked Markdown edits.
- `controls.ts` groups clickable PMD glyphs into shortcut islands and measures their hit areas.
- `manager.ts` keeps selection in the checklist across folding, filtering and preview changes.
- `view.ts` lays out the reading view, folded outline, static inspector and bind bar.
- `palette.ts` maps stripes, heading bands, selection and focus to Stylix or Pi theme colors.
- `roaming.ts` compares synced host tasks, records Git state and prepares local takeovers.
- `queue.ts` saves ordered task selections on each Pi session branch and resolves them against the current tracker.
- `widget.ts` fits the queue or automatic checklist above the editor and tracks observed completions.
- `preferences.ts` resolves trusted settings and local path memory.
- `repo.ts` reads and composes topic flows and checks cited files for drift.
- `diagram.ts` lays out numbered steps with matching everyday actions in terminal cells.
- `repo-view.ts` pairs a branch map with topic diagrams, references and review warnings.
- `scout.ts` finds bounded project and session evidence on demand.
- `screen.ts` switches views, handles prompts and reviews, and redraws the editor when the map closes.

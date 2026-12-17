// Purpose: Track observed completions and show the current task above the Pi editor.
import { lstatSync } from "node:fs";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { type Row, readMap, type Snapshot } from "./document.ts";
import { mapInk } from "./palette.ts";

const id = "mind-map";
function title(row: Row) {
	return row.status === "done"
		? row.label.replace(/\s+#(?:now|next|idea)$/u, "")
		: row.label;
}
// A checkbox edit can shift line numbers and leave a status tag on the checked title.
function tasksByName(doc: Snapshot) {
	const tasks = new Map<string, Row | null>();
	for (const row of doc.rows) {
		if (row.status === "group") continue;
		const key = JSON.stringify([...row.path, title(row)]);
		tasks.set(key, tasks.has(key) ? null : row);
	}
	return tasks;
}
export function observedCompletion(
	before?: Snapshot,
	after?: Snapshot,
	last?: Row,
) {
	if (!before || !after || before.file !== after.file) return;
	const prior = tasksByName(before);
	let retained: Row | undefined;
	let completed: Row | undefined;
	for (const [key, row] of tasksByName(after)) {
		if (row?.status !== "done") continue;
		const old = prior.get(key);
		if (!old) continue;
		if (old.status === "done") {
			if (old === last) retained = row;
			continue;
		}
		// A single refresh gives no completion order within a batch.
		if (completed) return;
		completed = row;
	}
	return completed ?? retained;
}
function summary(doc: Snapshot, pin?: Row, recent?: Row) {
	let done = 0,
		total = 0,
		active = 0;
	const now: Row[] = [];
	let fallback: Row | undefined;
	for (const row of doc.rows) {
		if (row.status === "group") continue;
		total++;
		if (row.status === "done") done++;
		else if (row.status === "now") {
			active++;
			if (row.line !== pin?.line && now.length < 2) now.push(row);
		} else if (
			!fallback ||
			(row.status === "next" && fallback.status !== "next") ||
			(row.status === "open" && fallback.status === "idea")
		)
			fallback = row;
	}
	const current = pin && pin.status !== "done" ? pin : (now[0] ?? fallback);
	const previous = current ? recent : undefined;
	const other = now.find((r) => r.line !== current?.line);
	return { done, total, active, current, previous, other };
}
function lines(
	state: ReturnType<typeof summary>,
	width: number,
	height: number,
	ink: ReturnType<typeof mapInk>,
	pin?: Row,
	activity = "",
) {
	const { done, total, active, current, previous, other } = state;
	const compact = height < 12;
	const shown: Row[] = [];
	if (height >= 18 && previous) shown.push(previous);
	if (current) shown.push(current);

	if (height >= 18 && !previous && other) shown.push(other);
	const extra = active - shown.filter((r) => r.status === "now").length;
	const count = `${done}/${total}`;
	const more = extra ? `  +${extra}` : "";
	const label =
		(width >= 28 ? "Tasks  " : "") +
		count +
		(width >= 18 ? " done" : "") +
		more;
	const size = width >= 48 && !compact ? 12 : 0;
	const fill = Math.round((size * done) / total);
	const bar = size
		? "  " +
			ink("done", "━".repeat(fill)) +
			ink("edge", "─".repeat(size - fill))
		: "";
	const head = ink("heading", label) + bar;
	const result = [head];
	for (const row of shown) {
		const pinned = row.line === pin?.line;
		const checked = row.status === "done";
		const prefix = checked
			? ink("done", "[x] ")
			: ink(pinned ? "pin" : "now", "[ ] ");
		const label = title(row);
		const taskTitle = ink(checked ? "edge" : "body", label.slice(0, width * 4));
		let text = prefix + taskTitle;
		if (pinned && activity && !compact) {
			const room = width - visibleWidth(text) - 3;
			if (room >= 12)
				text += ink(
					"detail",
					` · ${truncateToWidth(activity, Math.min(room, 24), "…")}`,
				);
		}
		if (compact) result[0] += `  ${text}`;
		else result.push(text);
	}
	return result.map((l) => truncateToWidth(l, width, "…"));
}

export function showTracker(
	ctx: ExtensionContext,
	doc?: Snapshot,
	pin?: Row,
	activity = "",
	recent?: Row,
) {
	if (!ctx.hasUI) return;
	if (!doc || (ctx.mode !== "tui" && !pin)) {
		ctx.ui.setWidget(id, undefined);
		return;
	}
	const state = summary(doc, pin, recent);
	if (!state.total) ctx.ui.setWidget(id, undefined);
	else if (ctx.mode === "tui")
		ctx.ui.setWidget(id, (tui, theme) => ({
			invalidate() {},
			render(width) {
				return lines(
					state,
					width,
					tui.terminal.rows,
					mapInk(theme),
					pin,
					activity,
				);
			},
		}));
	else if (pin)
		ctx.ui.setWidget(
			id,
			[
				`${state.done}/${state.total} done`,
				`◆ ${pin.label}`,
				activity || pin.progress || "",
			].filter(Boolean),
		);
}

// Check metadata, not the full archive, while idle. Editor saves can replace the inode.
export function followTracker(
	source: () => string,
	update: (doc?: Snapshot) => void,
	currentFile: () => string | undefined,
) {
	let previous: string | undefined;
	function refresh() {
		let doc: Snapshot | undefined;
		try {
			const file = source();
			const stat = lstatSync(file, { throwIfNoEntry: false });
			const stamp = stat
				? [file, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join("\0")
				: "";
			if (stamp === previous && currentFile() === (stat ? file : undefined))
				return;
			previous = stamp;
			if (stat) doc = readMap(file);
		} catch {
			if (previous === "" && !currentFile()) return;
			previous = "";
		}
		update(doc);
	}
	refresh();
	const timer = setInterval(refresh, 1000);
	timer.unref();
	return () => clearInterval(timer);
}

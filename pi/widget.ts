// Purpose: Keep a bounded task summary above the Pi editor while the tracker changes.
import { lstatSync } from "node:fs";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { type Row, readMap, type Snapshot } from "./document.ts";
import { mapInk } from "./palette.ts";

const id = "mind-map";
function summary(doc: Snapshot, pin?: Row) {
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
	if (pin) now.unshift(pin);
	else if (!active && fallback) now.push(fallback);
	return { done, total, active, rows: now.slice(0, 2) };
}
function lines(
	state: ReturnType<typeof summary>,
	width: number,
	height: number,
	ink: ReturnType<typeof mapInk>,
	pin?: Row,
	activity = "",
) {
	const { done, total, active, rows } = state;
	const compact = height < 12;
	const shown = rows.slice(0, height < 18 ? 1 : 2);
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
		const status = pinned
			? "◆"
			: row.status === "open"
				? "[ ]"
				: `#${row.status}`;
		const role = pinned
			? "pin"
			: row.status === "open" || row.status === "group"
				? "edge"
				: row.status;
		const note =
			(pinned && activity) ||
			(row.status === "done" ? row.evidence : row.progress);
		const prefix = `${ink(role, status)} `;
		const left =
			width - visibleWidth(prefix) - (compact ? visibleWidth(head) + 2 : 0);
		const title = truncateToWidth(
			row.label.slice(0, Math.max(0, width * 4)),
			Math.max(0, note && left >= 26 ? Math.floor(left * 0.6) : left),
			"…",
		);
		const text =
			prefix +
			ink("body", title) +
			(note && left >= 26
				? ink("detail", ` · ${note.slice(0, width * 4)}`)
				: "");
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
) {
	if (!ctx.hasUI) return;
	if (!doc || (ctx.mode !== "tui" && !pin)) {
		ctx.ui.setWidget(id, undefined);
		return;
	}
	const state = summary(doc, pin);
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

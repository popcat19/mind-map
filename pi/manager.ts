// Purpose: Browse tasks by branch and inspect them in a fullscreen Pi viewport.
import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	matchesKey,
	truncateToWidth,
	visibleWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import {
	clean,
	type Filter,
	filters,
	matches,
	type Row,
	type Snapshot,
} from "./document.ts";

import { mapInk } from "./palette.ts";

export const MAP_WIDTH = 152;

const symbols = {
	now: "●",
	next: "→",
	idea: "◇",
	done: "✓",
	open: "○",
} as const;
function taskMark(ink: ReturnType<typeof mapInk>, row: Row) {
	const status = row.status;
	if (status === "group") return "";
	return ink(status === "open" ? "body" : status, symbols[status]);
}
export type Action = "search" | "reload" | "check" | "pin" | "add" | "close";
export class Manager {
	filter: Filter;
	query = "";
	folded = new Set<number>();
	cursor = 0;
	detail = false;
	actionIndex = 0;
	feedback = "";
	help = false;
	offset = 0;
	rows: Row[] = [];
	matching: Row[] = [];
	private lastChild = new Map<number, number>();
	private counts = new Map<number, number>();
	doc: Snapshot;
	constructor(doc: Snapshot, filter: Filter = "all") {
		this.filter = filter;
		this.doc = doc;
		this.refresh();
	}
	get selected() {
		return this.rows[this.cursor] as Row | undefined;
	}
	refresh(target = this.selected?.line) {
		const rows = this.doc.rows;
		this.matching = rows.filter((r) => matches(r, this.filter, this.query));
		this.counts.clear();
		const visible = new Set<number>();
		for (const r of this.matching) {
			visible.add(r.line);
			for (const parent of r.parents) {
				visible.add(parent);
				this.counts.set(parent, (this.counts.get(parent) ?? 0) + 1);
			}
		}
		this.rows = rows.filter(
			(r) =>
				(visible.has(r.line) || (!this.query && this.filter === "all")) &&
				!r.parents.some((p) => this.folded.has(p)),
		);
		this.lastChild.clear();
		for (const row of this.rows) {
			const parent = row.parents.at(-1);
			if (parent !== undefined) this.lastChild.set(parent, row.line);
		}
		this.cursor = Math.max(
			0,
			this.rows.findIndex((r) => r.line === target),
		);
		this.offset = 0;
	}
	reload(doc: Snapshot, target?: number) {
		const old = this.selected;
		const previous = this.doc;
		const locate = (r: Row) =>
			doc.rows.find(
				(t) =>
					t.line === r.line &&
					t.label === r.label &&
					t.path.join("\n") === r.path.join("\n"),
			) ??
			doc.rows.find(
				(t) => t.label === r.label && t.path.join("\n") === r.path.join("\n"),
			);
		this.folded = new Set(
			previous.rows
				.filter((r) => this.folded.has(r.line))
				.map((r) => locate(r)?.line)
				.filter((n): n is number => n !== undefined),
		);
		this.doc = doc;
		const line = target ?? (old && locate(old)?.line) ?? old?.line;
		if (target !== undefined)
			for (const parent of doc.rows.find((r) => r.line === target)?.parents ??
				[])
				this.folded.delete(parent);
		this.refresh(line);
		if (
			line !== undefined &&
			this.selected?.line !== line &&
			old?.status !== "group"
		) {
			const nearest =
				this.matching.find((r) => r.line >= line) ?? this.matching.at(-1);
			if (nearest) this.refresh(nearest.line);
		}
		this.detail =
			this.detail &&
			this.selected?.line === line &&
			this.selected?.status !== "group" &&
			!!this.selected;
	}
	get options() {
		const row = this.selected;
		return [
			{
				key: "Space",
				label:
					row?.status === "done" ? "Review reopening" : "Review completion",
				action: "check",
			},
			{ key: "p", label: "Pin", action: "pin" },
			{ key: "a", label: "Add below", action: "add" },
		] as const;
	}
	get backLabel() {
		if (this.detail || this.help) return "Back";
		if (this.query) return "Clear search";
		return this.selected?.parents.length ? "Parent" : "Quit";
	}
	get enterLabel() {
		const row = this.selected;
		if (!row) return "";
		if (row.status !== "group") return "Details";
		if (this.folded.has(row.line)) return "Expand";
		return this.lastChild.has(row.line) ? "Open" : "Add task";
	}
	setQuery(query: string) {
		this.query = clean(query).trim();
		this.folded.clear();
		this.detail = false;
		this.refresh();
		this.feedback = this.query
			? `${this.matching.length} matching ${this.matching.length === 1 ? "task" : "tasks"}`
			: "Search cleared";
	}
	key(data: string): Action | undefined {
		this.feedback = "";
		const up = data === "k" || matchesKey(data, "up"),
			down = data === "j" || matchesKey(data, "down");
		const esc = matchesKey(data, "escape"),
			enter = matchesKey(data, "enter");
		const left = data === "h" || matchesKey(data, "left"),
			right = data === "l" || matchesKey(data, "right");
		if (data === "q" || matchesKey(data, "ctrl+c")) return "close";
		if (this.help) {
			if (up || down) this.offset = Math.max(0, this.offset + (down ? 1 : -1));
			if (esc || left || data === "?") {
				this.help = false;
				this.offset = 0;
			}
			return;
		}
		if (data === "?") {
			this.offset = 0;
			this.help = true;
			return;
		}
		const row = this.selected;
		if (this.detail) {
			if (esc || left) {
				this.detail = false;
				this.offset = 0;
				return;
			}
			if (up || down) {
				this.actionIndex = Math.max(
					0,
					Math.min(this.options.length - 1, this.actionIndex + (down ? 1 : -1)),
				);
				return;
			}
			if (enter) return this.options[this.actionIndex].action;
			if (matchesKey(data, "pageUp") || matchesKey(data, "pageDown")) {
				this.offset = Math.max(
					0,
					this.offset + (matchesKey(data, "pageUp") ? -4 : 4),
				);
				return;
			}
		}
		if (esc) {
			if (this.query) {
				this.setQuery("");
				return;
			}
			const parent = row?.parents.at(-1);
			if (parent !== undefined) {
				this.refresh(parent);
				return;
			}
			return "close";
		}
		if (data === "r") return "reload";
		if (data === "a") return "add";
		if (data === "/") return "search";
		if (data === "f" || data === "F") {
			this.filter =
				filters[
					(filters.indexOf(this.filter) +
						(data === "f" ? 1 : -1) +
						filters.length) %
						filters.length
				];
			this.detail = false;
			this.folded.clear();
			this.refresh();
			this.feedback = `Filter changed to ${this.filter}`;
			return;
		}
		if (!row) return;
		if (up || down) {
			const next = this.cursor + (down ? 1 : -1);
			if (next < 0 || next >= this.rows.length)
				this.feedback = up ? "First row" : "Last row";
			else this.cursor = next;
			return;
		}
		if (row.status !== "group") {
			if (data === "p") return "pin";
			if (data === " ") return "check";
			if ((enter || right) && !this.detail) {
				this.detail = true;
				this.actionIndex = 0;
				this.offset = 0;
				return;
			}
		}
		const folded = this.folded.has(row.line);
		if (left && (row.status !== "group" || folded)) {
			const parent = row.parents.at(-1);
			if (parent !== undefined) this.refresh(parent);
			else this.feedback = "Top level";
			return;
		}
		if (row.status !== "group") return;
		if ((right || enter) && !folded) {
			if (this.lastChild.has(row.line)) this.cursor++;
			else return "add";
			return;
		}
		if (right || left || enter || data === " ") {
			if (!folded && !this.lastChild.has(row.line)) {
				this.feedback = "Empty group";
				return;
			}
			if (folded) this.folded.delete(row.line);
			else this.folded.add(row.line);
			this.refresh();
			this.feedback = (folded ? "Expanded " : "Folded ") + row.label;
		}
	}
	private guides(row: Row) {
		return row.parents
			.map((parent, i) => {
				const child = row.parents[i + 1] ?? row.line;
				const last = this.lastChild.get(parent) === child;
				return child === row.line ? (last ? "└─" : "├─") : last ? "  " : "│ ";
			})
			.join("");
	}
	render(
		columnsAvailable: number,
		rowsAvailable: number,
		theme: Theme,
		pinned?: number,
		blocked = false,
	) {
		const width = Math.min(columnsAvailable, MAP_WIDTH);
		const height = Math.min(
			rowsAvailable,
			Math.max(21, this.help ? 34 : this.rows.length + 11),
		);
		const roomy = height >= 18;
		const footerRows = height >= 12 ? 2 : 1;
		const ink = mapInk(theme);
		const limit = (s: string, w = width) => truncateToWidth(s, Math.max(1, w));
		const fit = (s: string, w: number) => {
			const t = limit(s, w);
			return t + " ".repeat(Math.max(0, w - visibleWidth(t)));
		};
		const row = this.selected;
		const split = width >= 72 && !this.help;
		const framed = width >= 32 && height >= 11;
		const inner = framed ? width - 4 : width;
		const left = split ? Math.floor(inner * 0.51) : inner;
		const right = split ? inner - left - 3 : inner;
		const side = ink("edge", "│");
		const box = (s: string) =>
			framed ? `${side} ${fit(s, inner)} ${side}` : limit(s);
		const rule = (top: boolean) => {
			const bar = (w: number) => "─".repeat(w);
			const center = split
				? bar(left + 2) + (top ? "┬" : "┴") + bar(right + 2)
				: bar(width - 2);
			return ink("edge", (top ? "╭" : "╰") + center + (top ? "╮" : "╯"));
		};
		const columns = (tree: string, details: string) =>
			split
				? box(fit(tree, left) + ink("edge", " │ ") + limit(details, right))
				: box(tree);
		const count = (items: Row[]) =>
			`${items.filter((r) => r.status === "done").length}/${items.length}`;
		const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
		const shortcut = (key: string, action: string) =>
			ink("heading", key, "surface") + ink("body", ` ${action}`);
		const total = this.matching.length;
		const tasks = this.doc.rows.filter((r) => r.status !== "group");
		const complete = tasks.filter((r) => r.status === "done").length;
		const progress = Math.round((12 * complete) / Math.max(1, tasks.length));
		const summary =
			ink("heading", `Filter: ${titleCase(this.filter)}`) +
			ink("body", ` · ${total} ${total === 1 ? "task" : "tasks"}`);
		const overall = ink("body", `Overall: ${complete}/${tasks.length} done`);
		const lines: string[] = [];
		if (height >= 8) {
			const title = ink("heading", `Map: ${this.doc.title}`);
			const file = ink("detail", `File: ${clean(this.doc.file)}`);
			lines.push(
				limit(
					visibleWidth(title + file) + 4 <= width
						? `${title}    ${file}`
						: title,
				),
			);
		}
		if (visibleWidth(summary + overall) + 3 <= width)
			lines.push(
				`${summary}   ${overall}${width >= 72 ? `  ${ink("done", "━".repeat(progress))}${ink("edge", "─".repeat(12 - progress))}` : ""}`,
			);
		else {
			lines.push(limit(summary));
			if (height >= 7) lines.push(limit(overall));
		}
		if (this.query && height >= 7)
			lines.push(limit(ink("body", `Search: ${this.query}`)));
		if (roomy) lines.push("");
		const panel =
			row?.status === "group"
				? "Group details"
				: row
					? "Task details"
					: "Details";
		if (framed) lines.push(rule(true));
		if (height >= 5)
			lines.push(
				this.help
					? box(ink("heading", "?  Keys"))
					: this.detail && !split
						? box(ink("heading", blocked ? "  Task details" : "› Task details"))
						: columns(
								ink(
									"heading",
									this.detail || blocked ? "  Task tree" : "› Task tree",
								),
								ink("heading", this.detail && !blocked ? `› ${panel}` : panel),
							),
			);
		if (framed)
			lines.push(
				ink(
					"edge",
					`├${split ? `${"─".repeat(left + 2)}┼${"─".repeat(right + 2)}` : "─".repeat(width - 2)}┤`,
				),
			);
		const statusRow = height >= 15;
		const h = Math.max(
			1,
			height - lines.length - (framed ? 1 : 0) - footerRows - Number(statusRow),
		);
		const help = [
			ink("heading", "Browse"),
			"↑/↓ or j/k   Move between rows",
			"Enter or →   Expand, go inside or open task actions",
			"Esc          Back one level or clear search",
			"← or h       Fold group or go to parent",
			"Space        Fold group or review checkbox",
			"",
			ink("heading", "Task actions"),
			"↑/↓ or j/k   Choose action",
			"Enter        Use selected action",
			"PgUp/PgDn    Read long task text",
			"p            Pin or unpin and return to chat",
			"a            Add below selection",
			"",
			ink("heading", "Map"),
			"f / F        Next / previous filter",
			"/            Search task or group",
			"r            Reload file",
			"q            Return to chat",
			"● Now  → Next  ◇ Idea  ○ Open  ✓ Done",
			"◆ Pinned  ▸ Folded  ▾ Expanded",
			`File: ${clean(this.doc.file)}`,
		];
		const actions = this.options.map((o) => ({
			...o,
			label: o.action === "pin" && pinned === row?.line ? "Unpin" : o.label,
		}));
		const detail: string[] = [];
		const actionLines: string[] = [];
		const actionWidth = Math.min(right, 34);
		if (row) {
			if (row.path.length) detail.push(ink("group", row.path.join(" › ")));
			detail.push(ink("heading", row.label));
			if (row.status === "group") {
				const group = this.matching.filter((t) => t.parents.includes(row.line));
				const folded = this.folded.has(row.line);
				detail.push(
					ink(
						"body",
						`${folded ? "Folded" : "Expanded"} · ${count(group)} done in view`,
					),
				);
				if (roomy) detail.push("");
				detail.push(
					`${shortcut("Enter", this.enterLabel)}   ${shortcut("a", "Add below")}`,
				);
				if (group.length) detail.push("", ink("detail", "In this group"));
				for (const t of group.slice(0, h))
					detail.push(taskMark(ink, t) + ink("body", ` ${t.label}`));
			} else {
				detail.push(
					taskMark(ink, row) +
						ink(
							"body",
							` Status: ${titleCase(row.status)} · Line ${row.line}`,
						) +
						(row.line === pinned ? ink("pin", "  ◆ Pinned") : ""),
				);
				if (roomy) detail.push("");
				if (h >= 8) detail.push(ink("detail", "Actions"));
				for (const [i, o] of actions.entries()) {
					const active = this.detail && this.actionIndex === i && !blocked;
					const label = `${(active ? "› " : "  ") + o.key} ${o.label}`;
					actionLines.push(
						ink(
							active ? "heading" : "body",
							fit(label, actionWidth),
							active ? "focus" : "surface",
						),
					);
				}
			}
		} else
			detail.push(
				ink("body", "No matching tasks."),
				this.query ? "Esc clears the search." : "Use f to change the filter.",
			);
		const body = (this.help ? help : detail).flatMap((t) =>
			wrapTextWithAnsi(t, right),
		);
		const nActions = this.help
			? 0
			: Math.min(actionLines.length, Math.max(0, h - (this.detail ? 0 : 2)));
		const bodyHeight = h - nActions;
		this.offset = Math.min(this.offset, Math.max(0, body.length - bodyHeight));
		const preview = body.slice(this.offset, this.offset + bodyHeight);
		if (nActions) {
			const first = this.detail
				? Math.max(0, this.actionIndex - nActions + 1)
				: 0;
			preview.push(...actionLines.slice(first, first + nActions));
		}
		const start = Math.min(
			Math.max(0, this.rows.length - h),
			Math.max(0, this.cursor - Math.floor(h / 2)),
		);
		for (let i = 0; i < h; i++) {
			if (this.help || (this.detail && !split)) {
				lines.push(box(preview[i] ?? ""));
				continue;
			}
			const r = this.rows[start + i];
			let label = "";
			if (r) {
				const active = r === row;
				const group = r.status === "group";
				const role = group ? (r.parents.length ? "group" : "heading") : "body";
				const glyph =
					r.status === "group"
						? this.folded.has(r.line)
							? "▸"
							: "▾"
						: symbols[r.status];
				const n = this.counts.get(r.line) ?? 0;
				const folded = group && this.folded.has(r.line);
				const badge = folded ? (left < 30 ? ` [${n}]` : `  [${n} hidden]`) : "";
				const tag =
					r.status !== this.filter && ["now", "next", "idea"].includes(r.status)
						? ` #${r.status}`
						: "";
				const name = badge
					? limit(
							r.label,
							Math.max(1, left - visibleWidth(this.guides(r) + badge) - 4),
						)
					: r.label;
				const prefix =
					(active && !blocked && !this.detail ? "›" : " ") +
					(r.line === pinned ? "◆" : " ") +
					this.guides(r);
				if (active)
					label = ink(
						"heading",
						fit(`${prefix + glyph} ${name}${tag}${badge}`, left),
						this.detail || blocked ? true : "focus",
					);
				else
					label =
						(r.line === pinned ? ink("pin", " ◆") : "  ") +
						ink("edge", this.guides(r)) +
						(group ? ink(role, glyph) : taskMark(ink, r)) +
						ink(role, ` ${name}`) +
						(badge ? ink("key", badge) : "") +
						(tag ? ink("detail", tag) : "");
			} else if (!this.rows.length && !i)
				label = "No matches · / search · f filter";
			lines.push(columns(label, preview[i] ?? ""));
		}
		if (framed) lines.push(rule(false));
		if (statusRow) {
			const note = this.help || blocked ? "" : this.feedback;
			const pos = this.rows.length
				? `Row ${this.cursor + 1} of ${this.rows.length}`
				: "";
			lines.push(
				blocked
					? ""
					: limit(
							note
								? ink("done", `  ${note}`)
								: ink(
										"detail",
										this.help
											? "  Keyboard shortcuts"
											: this.detail
												? "  Choose an action"
												: `  ${pos}`,
									),
						),
			);
		}
		const hints = (pairs: string[][]) => {
			const result: string[] = [];
			for (const [key, action] of pairs) {
				if (!action) continue;
				const s = shortcut(key, action);
				if (visibleWidth([...result, s].join("  ")) <= width) result.push(s);
			}
			return result.join("  ");
		};
		const primary = this.help
			? [
					["Esc", "Back"],
					["j/k", "Scroll"],
				]
			: this.detail
				? [
						["Enter", actions[this.actionIndex].label.split(" ")[0]],
						["Esc", "Back"],
						["j/k", "Choose"],
						["PgUp/Dn", body.length > bodyHeight ? "Scroll" : ""],
					]
				: [
						["Enter", this.enterLabel],
						["Esc", this.backLabel],
						["j/k", row ? "Move" : ""],
						[
							"Space",
							row?.status === "group"
								? this.folded.has(row.line)
									? "Expand"
									: "Fold"
								: row
									? "Review"
									: "",
						],
						["p", row && row.status !== "group" ? actions[1].label : ""],
						["a", "Add"],
					];
		const common = [
			["?", "Keys"],
			["q", "Quit"],
			["f", "Filter"],
			["/", "Find"],
			["r", "Reload"],
		];
		if (footerRows === 2) {
			lines.push(hints(primary));
			lines.push(
				hints(
					this.help
						? [
								["?", "Back"],
								["q", "Quit"],
							]
						: common,
				),
			);
		} else lines.push(hints([...primary, ...common]));
		if (
			!statusRow &&
			this.feedback &&
			!this.help &&
			!blocked &&
			footerRows === 2
		)
			lines[lines.length - 1] = limit(ink("done", this.feedback));
		const margin = " ".repeat(Math.floor((columnsAvailable - width) / 2));
		const top = Math.min(2, Math.floor((rowsAvailable - height) / 2));
		return [
			...Array<string>(top).fill(""),
			...lines.slice(0, height).map((line) => margin + line),
			...Array<string>(rowsAvailable - height - top).fill(""),
		];
	}
}

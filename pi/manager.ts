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
	reload(doc: Snapshot) {
		const old = this.selected;
		this.doc = doc;
		this.folded.clear();
		this.detail = false;
		const same = doc.rows.find(
			(r) =>
				r.label === old?.label && r.path.join("\n") === old.path.join("\n"),
		);
		this.refresh(same?.line ?? old?.line);
	}
	key(data: string): Action | undefined {
		const up = data === "k" || matchesKey(data, "up"),
			down = data === "j" || matchesKey(data, "down");
		const esc = matchesKey(data, "escape");
		const enter = matchesKey(data, "enter");
		if (data === "q" || matchesKey(data, "ctrl+c")) return "close";
		if (this.help) {
			if (up || down) {
				this.offset = Math.max(0, this.offset + (down ? 1 : -1));
				return;
			}
			this.offset = 0;
			this.help = false;
			return;
		}
		if (data === "?") {
			this.offset = 0;
			this.help = true;
			return;
		}
		if (esc) {
			if (this.detail) {
				this.detail = false;
				this.offset = 0;
				return;
			}
			if (this.query) {
				this.query = "";
				this.refresh();
				return;
			}
			return "close";
		}
		if (data === "r") return "reload";
		if (data === "a") return "add";
		if (data === "/") return "search";
		if (data === "f") {
			this.filter =
				filters[(filters.indexOf(this.filter) + 1) % filters.length];
			this.detail = false;
			this.folded.clear();
			this.refresh();
			return;
		}
		const row = this.selected;
		if (!row) return;
		if (this.detail && (up || down)) {
			this.offset = Math.max(0, this.offset + (down ? 1 : -1));
			return;
		}
		if (up || down) {
			this.cursor = Math.min(
				this.rows.length - 1,
				Math.max(0, this.cursor + (down ? 1 : -1)),
			);
			return;
		}
		if (enter && row.status !== "group") {
			this.detail = !this.detail;
			this.offset = 0;
			return;
		}
		if (data === "p" && row.status !== "group") return "pin";
		if (data === " " && row.status !== "group") return "check";
		const right = data === "l" || matchesKey(data, "right"),
			left = data === "h" || matchesKey(data, "left");
		if (this.detail && left) {
			this.detail = false;
			return;
		}
		if (left && (row.status !== "group" || this.folded.has(row.line))) {
			const parent = row.parents.at(-1);
			if (parent) this.refresh(parent);
			return;
		}
		if (right && !this.folded.has(row.line)) {
			if (this.rows[this.cursor + 1]?.parents.includes(row.line)) this.cursor++;
			return;
		}
		if (row.status === "group" && (right || left || enter || data === " ")) {
			if (this.folded.has(row.line)) this.folded.delete(row.line);
			else this.folded.add(row.line);
			this.refresh();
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
	render(width: number, height: number, theme: Theme, pinned?: number) {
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
		const left = split ? Math.min(88, Math.floor(inner * 0.45)) : inner;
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
			ink("key", key) + ink("body", ` ${action}`);
		const total = this.matching.length;
		const summary =
			ink("heading", `Filter: ${titleCase(this.filter)}`) +
			ink("body", ` · ${total} ${total === 1 ? "task" : "tasks"}`);
		const overall = ink(
			"body",
			`Overall: ${count(this.doc.rows.filter((r) => r.status !== "group"))} done`,
		);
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
			lines.push(`${summary}   ${overall}`);
		else {
			lines.push(limit(summary));
			if (height >= 7) lines.push(limit(overall));
		}
		if (this.query && height >= 7)
			lines.push(limit(ink("body", `Search: ${this.query}`)));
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
						? box(ink("heading", "› Task details"))
						: columns(
								ink("heading", this.detail ? "  Task tree" : "› Task tree"),
								ink("heading", this.detail ? `› ${panel}` : panel),
							),
			);
		if (framed)
			lines.push(
				ink(
					"edge",
					`├${split ? `${"─".repeat(left + 2)}┼${"─".repeat(right + 2)}` : "─".repeat(width - 2)}┤`,
				),
			);
		const h = Math.max(1, height - lines.length - (framed ? 2 : 1));
		const help = [
			"j/k or arrows  Move",
			"h/l  Parent or child",
			"Enter  Inspect or fold",
			"Space  Review checkbox",
			"p  Pin or unpin task",
			"a  Add below selection",
			"/  Search    f  Filter",
			"r  Reload    Esc  Back",
			"q  Close",
			"● Now  → Next  ◇ Idea  ○ Open  ✓ Done",
			"◆ Pinned  › Selected",
			"▸ Folded  ▾ Expanded  [n] Hidden tasks",
			`File: ${clean(this.doc.file)}`,
		];
		const detail: string[] = [];
		if (row) {
			if (row.path.length)
				detail.push(ink("group", `⌂ ${row.path.join(" › ")}`));
			detail.push(ink("heading", row.label));
			if (row.status === "group") {
				const group = this.matching.filter((t) => t.parents.includes(row.line));
				detail.push(
					ink(
						"body",
						`${this.folded.has(row.line) ? "Folded" : "Expanded"} · ${count(group)} done`,
					),
					`${shortcut("Enter", this.folded.has(row.line) ? "Expand" : "Fold")}   ${shortcut("a", "Add below")}`,
					"",
				);
				for (const t of group.slice(0, h))
					detail.push(taskMark(ink, t) + ink("body", ` ${t.label}`));
			} else {
				detail.push(
					taskMark(ink, row) +
						ink("body", ` Status: ${titleCase(row.status)} · Line ${row.line}`),
					ink("edge", "─".repeat(Math.min(36, right))),
					shortcut(
						"Space",
						row.status === "done" ? "Review reopening" : "Review completion",
					),
					`${shortcut("p", pinned === row.line ? "Unpin" : "Pin")}   ${shortcut("a", "Add below")}`,
				);
			}
		}
		const body = (this.help ? help : detail).flatMap((t) =>
			wrapTextWithAnsi(t, right),
		);
		this.offset = Math.min(this.offset, Math.max(0, body.length - h));
		const start = Math.min(
			Math.max(0, this.rows.length - h),
			Math.max(0, this.cursor - Math.floor(h / 2)),
		);
		for (let i = 0; i < h; i++) {
			if (this.help || (this.detail && !split)) {
				lines.push(box(body[i + this.offset] ?? ""));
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
					(active ? "›" : " ") +
					(r.line === pinned ? "◆" : " ") +
					this.guides(r);
				if (active)
					label = ink(
						"heading",
						fit(`${prefix + glyph} ${name}${tag}${badge}`, left),
						true,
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
			lines.push(columns(label, body[i + this.offset] ?? ""));
		}
		if (framed) lines.push(rule(false));
		const footer: string[] = [];
		const hint = (key: string, action: string) => {
			const label = shortcut(key, action);
			if (visibleWidth([...footer, label].join("  ")) <= width)
				footer.push(label);
		};
		if (this.help || this.detail) {
			hint("Esc", "Back");
			hint("j/k", "Scroll");
		} else {
			if (split) {
				hint("j/k", "Move");
				hint("h/l", "Fold");
				hint("r", "Reload");
			} else if (row)
				hint(
					"Enter",
					row.status === "group"
						? this.folded.has(row.line)
							? "Expand"
							: "Fold"
						: "Details",
				);
			hint("?", "Keys");
			hint("q", "Quit");
			hint("f", "Filter");
			hint("/", "Find");
			if (!split) hint("j/k", "Move");
		}
		lines.push(footer.join("  "));
		return lines.slice(0, height);
	}
}

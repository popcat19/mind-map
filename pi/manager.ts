// Purpose: Browse tasks by branch and inspect them in a responsive Pi overlay.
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

export const roles = {
	heading: "accent",
	body: "text",
	detail: "muted",
	edge: "border",
	complete: "success",
	current: "accent",
} as const;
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
		const visible = new Set<number>();
		for (const r of rows)
			if (matches(r, this.filter, this.query)) {
				visible.add(r.line);
				for (const parent of r.parents) visible.add(parent);
			}
		this.rows = rows.filter(
			(r) =>
				(visible.has(r.line) || (!this.query && this.filter === "all")) &&
				!r.parents.some((p) => this.folded.has(p)),
		);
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
	render(width: number, height: number, theme: Theme, pinned?: number) {
		const ink = (role: keyof typeof roles, s: string) =>
			theme.fg(roles[role], s);
		const limit = (s: string, w = width) => truncateToWidth(s, Math.max(1, w));
		const fit = (s: string, w: number) => {
			const t = limit(s, w);
			return t + " ".repeat(Math.max(0, w - visibleWidth(t)));
		};
		const row = this.selected;
		const split = width >= 72 && !this.detail;
		const left = split ? Math.min(52, Math.floor(width * 0.45)) : width;
		const right = split ? width - left - 3 : width;
		const h = Math.max(1, height - 3);
		const tasks = this.doc.rows.filter((r) => r.status !== "group");
		const count = (items: Row[]) =>
			`${items.filter((r) => r.status === "done").length}/${items.length}`;
		const title =
			ink("heading", `Map · ${this.filter} · ${count(tasks)} done`) +
			`  ${this.doc.title}`;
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
		];
		const lines = [
			limit(title),
			limit(
				ink(
					"detail",
					this.query
						? `Search: ${this.query}`
						: this.help
							? "Keys"
							: this.detail
								? "Task details"
								: clean(this.doc.file),
				),
			),
		];
		const selectedTasks =
			row?.status === "group"
				? tasks.filter(
						(t) =>
							t.parents.includes(row.line) &&
							matches(t, this.filter, this.query),
					)
				: [];
		const detail = row
			? [
					...row.path,
					ink("heading", row.label),
					row.status === "group"
						? `${count(selectedTasks)} done`
						: `${row.status} · line ${row.line}`,
					...(row.status === "group"
						? selectedTasks
								.slice(0, h)
								.map((t) => `${t.status === "done" ? "✓" : "○"} ${t.label}`)
						: [
								pinned === row.line ? "Pinned" : "p  Pin task",
								"Space  Review change",
							]),
				]
			: ["No matching tasks"];
		const body = (this.help ? help : detail).flatMap((t) =>
			wrapTextWithAnsi(t, right),
		);
		this.offset = Math.min(this.offset, Math.max(0, body.length - h));
		const start = Math.min(
			Math.max(0, this.rows.length - h),
			Math.max(0, this.cursor - Math.floor(h / 2)),
		);
		for (let i = 0; i < h; i++) {
			if (this.help || this.detail) {
				lines.push(limit(body[i + this.offset] ?? ""));
				continue;
			}
			const r = this.rows[start + i];
			let label = "";
			if (r) {
				const active = r === row;
				const mark =
					r.status === "group"
						? this.folded.has(r.line)
							? "▸"
							: "▾"
						: r.line === pinned
							? "◆"
							: r.status === "done"
								? "✓"
								: r.status === "now"
									? "●"
									: "○";
				const tag = ["now", "next", "idea"].includes(r.status)
					? ` #${r.status}`
					: "";
				const prefix = `${active ? "›" : " "} ${"  ".repeat(r.path.length)}${mark} `;
				const role =
					active || r.status === "now"
						? "current"
						: r.status === "done"
							? "complete"
							: r.status === "group"
								? "heading"
								: "body";
				label = ink(role, prefix + r.label + tag);
			} else if (!this.rows.length && !i)
				label = "No matches · / search · f filter";
			lines.push(
				split
					? fit(label, left) + ink("edge", " │ ") + limit(body[i] ?? "", right)
					: limit(label),
			);
		}
		lines.push(
			limit(
				ink(
					"detail",
					this.help
						? "j/k scroll · Esc back"
						: this.detail
							? "Esc back · j/k scroll · ? keys"
							: width < 54
								? "? keys · / find · f filter · q quit"
								: "j/k move  h/l fold  / find  f filter  ? keys  q quit",
				),
			),
		);
		return lines.slice(0, height);
	}
}

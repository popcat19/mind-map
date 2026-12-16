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
	matching: Row[] = [];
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
		const visible = new Set<number>();
		for (const r of this.matching) {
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
		const split = width >= 72 && !this.detail && !this.help;
		const left = split ? Math.min(88, Math.floor(width * 0.45)) : width;
		const right = split ? width - left - 3 : width;
		const columns = (tree: string, details: string) =>
			split
				? fit(tree, left) + ink("edge", " │ ") + limit(details, right)
				: limit(tree);
		const count = (items: Row[]) =>
			`${items.filter((r) => r.status === "done").length}/${items.length}`;
		const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
		const shortcut = (key: string, action: string) =>
			ink("heading", key) + ink("body", ` ${action}`);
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
			const file = ink("body", `File: ${clean(this.doc.file)}`);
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
		if (height >= 5)
			lines.push(
				this.help
					? ink("heading", "Keys")
					: this.detail
						? ink("heading", panel)
						: columns(ink("heading", "Task tree"), ink("heading", panel)),
			);
		const h = Math.max(1, height - lines.length - 1);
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
			`File: ${clean(this.doc.file)}`,
		];
		const detail: string[] = [];
		if (row) {
			if (row.path.length) detail.push(ink("body", row.path.join(" › ")));
			detail.push(ink("heading", row.label));
			if (row.status === "group") {
				const group = this.matching.filter((t) => t.parents.includes(row.line));
				detail.push(
					ink("body", `Matching: ${count(group)} done`),
					`${shortcut("Enter", this.folded.has(row.line) ? "Expand" : "Fold")}   ${shortcut("a", "Add below")}`,
					"",
				);
				for (const t of group.slice(0, h))
					detail.push(
						ink("body", `${t.status === "done" ? "✓" : "○"} ${t.label}`),
					);
			} else {
				detail.push(
					ink("body", `Status: ${titleCase(row.status)} · Line ${row.line}`),
					"",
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
				const tag =
					r.status !== this.filter && ["now", "next", "idea"].includes(r.status)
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
			lines.push(columns(label, body[i] ?? ""));
		}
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

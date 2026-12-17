// Purpose: Browse tasks by branch and inspect them in a fullscreen Pi viewport.
import type { Theme } from "@earendil-works/pi-coding-agent";
import { matchesKey, parseKey } from "@earendil-works/pi-tui";
import { Controls, filterBindings } from "./controls.ts";
import {
	clean,
	type Filter,
	filters,
	matches,
	type Row,
	type Snapshot,
} from "./document.ts";
import { renderMap } from "./view.ts";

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
	readonly counts = new Map<number, number>();
	readonly controls = new Controls();
	readonly nerdFont: boolean;
	detailStart = Infinity;
	setFilter(filter: Filter) {
		if (filter === this.filter) return;
		this.filter = filter;
		this.detail = false;
		this.folded.clear();
		this.refresh();
		this.feedback = `Filter changed to ${filter}`;
	}
	doc: Snapshot;
	constructor(doc: Snapshot, filter: Filter = "all", nerdFont = false) {
		this.nerdFont = nerdFont;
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
		const key = parseKey(data);
		const direct = filterBindings.find((binding) => binding.key === key);
		if (direct) {
			this.setFilter(direct.filter);
			return;
		}
		const next = key === "tab" || key === "f";
		if (next || key === "shift+tab" || key === "F" || key === "shift+f") {
			const index = filters.indexOf(this.filter) + (next ? 1 : -1);
			this.setFilter(filters[(index + filters.length) % filters.length]);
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
	guides(row: Row) {
		return row.parents
			.map((parent, i) => {
				const child = row.parents[i + 1] ?? row.line;
				const last = this.lastChild.get(parent) === child;
				return child === row.line ? (last ? "└─" : "├─") : last ? "  " : "│ ";
			})
			.join("");
	}
	render(
		width: number,
		height: number,
		theme: Theme,
		pinned?: number,
		blocked = false,
	) {
		return renderMap(this, width, height, theme, pinned, blocked);
	}
}

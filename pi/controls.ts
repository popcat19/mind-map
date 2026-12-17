// Purpose: Measure padded shortcuts and their pointer targets in terminal cells.
import { visibleWidth } from "@earendil-works/pi-tui";
import type { Filter } from "./document.ts";
import type { mapInk } from "./palette.ts";

export type Ink = ReturnType<typeof mapInk>;
export type Target = { key: string } | { row: number } | { filter: Filter };
export type Hint = [key: string, label: string];
const inputs: Record<string, string> = {
	Enter: "\r",
	Esc: "\x1b",
	Space: " ",
	"←": "\x1b[D",
	"→": "\x1b[C",
	PgUp: "\x1b[5~",
	PgDn: "\x1b[6~",
};
export const cap = (ink: Ink, key: string, active = false) =>
	ink("heading", ` [${key}] `, active ? "focus" : "surface");

export class Controls {
	private cells: { x: number; y: number; end: number; target: Target }[] = [];
	width = 0;
	height = 0;
	reset(width: number, height: number) {
		this.cells = [];
		this.width = width;
		this.height = height;
	}
	add(x: number, y: number, width: number, target: Target) {
		if (
			width > 0 &&
			x >= 0 &&
			x + width <= this.width &&
			y >= 0 &&
			y < this.height
		)
			this.cells.push({ x, y, end: x + width, target });
	}
	clearRow(y: number) {
		this.cells = this.cells.filter((c) => c.y !== y);
	}
	at(x: number, y: number) {
		return this.cells.find(
			(cell) => cell.y === y && cell.x <= x && x < cell.end,
		)?.target;
	}
	hints(ink: Ink, pairs: Hint[], x: number, y: number, width: number, gap = 2) {
		let line = "";
		for (const [key, action] of pairs) {
			if (!action) continue;
			const text = cap(ink, key) + ink("body", action);
			const start = visibleWidth(line) + (line ? gap : 0);
			const size = visibleWidth(text);
			if (start + size > width) continue;
			this.add(x + start, y, size, { key: inputs[key] ?? key });
			line += (line ? " ".repeat(gap) : "") + text;
		}
		return line;
	}
}

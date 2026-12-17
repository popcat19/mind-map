// Purpose: Measure padded shortcuts and their pointer targets in terminal cells.
import { visibleWidth } from "@earendil-works/pi-tui";
import { type GlyphState, resolveGlyph } from "../vendor/pmd/glyph.ts";
import { filters } from "./document.ts";
import type { mapInk } from "./palette.ts";

export type Ink = ReturnType<typeof mapInk>;
export type Target = { key: string } | { row: number };
export const filterBindings = filters.map((filter, index) => ({
	filter,
	key: String(index + 1),
}));
export type Hint = [key: string, label: string, state?: GlyphState];
const inputs: Record<string, string> = {
	Enter: "\r",
	Tab: "\t",
	"Shift+Tab": "\x1b[Z",
	Esc: "\x1b",
	Space: " ",
	"←": "\x1b[D",
	"→": "\x1b[C",
	PgUp: "\x1b[5~",
	PgDn: "\x1b[6~",
};
const glyphRoles = {
	rest: "key",
	primary: "heading",
	selected: "pin",
	disabled: "edge",
} as const;
export function cap(ink: Ink, key: string, state?: GlyphState) {
	const { emphasis, focused } = resolveGlyph(state);
	const badge = ink(
		glyphRoles[emphasis],
		`[${key}]`,
		focused ? "focus" : false,
	);
	return ` ${badge} `;
}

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
	islands(
		ink: Ink,
		groups: [string, Hint[]][],
		x: number,
		y: number,
		width: number,
	) {
		let line = "";
		const gap = width >= 65 ? "   " : "  ";
		for (const [name, keys] of groups) {
			const start = visibleWidth(line) + (line ? gap.length : 0);
			const label =
				width >= 175 && name ? ink("heading", ` ${name} `, true) : "";
			const offset = start + visibleWidth(label);
			const content = this.hints(
				ink,
				keys,
				x + offset,
				y,
				width - offset - 1,
				0,
			);
			if (!content) continue;
			line += (line ? gap : "") + label + ink("body", `${content} `, "band");
		}
		return line;
	}
	hints(ink: Ink, pairs: Hint[], x: number, y: number, width: number, gap = 2) {
		let line = "";
		for (const [key, action, state] of pairs) {
			if (!action) continue;
			const text =
				cap(ink, key, state) + ink(state?.disabled ? "edge" : "body", action);
			const start = visibleWidth(line) + (line ? gap : 0);
			const size = visibleWidth(text);
			if (start + size > width) continue;
			if (!state?.disabled)
				this.add(x + start, y, size, { key: inputs[key] ?? key });
			line += (line ? " ".repeat(gap) : "") + text;
		}
		return line;
	}
}

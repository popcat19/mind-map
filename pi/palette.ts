// Purpose: Map tracker roles to Stylix Base16 colors or the active Pi theme.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { type Color, parseColor } from "@earendil-works/pi-tui";

const roles = {
	heading: ["base06", "mdHeading"],
	group: ["base0D", "syntaxFunction"],
	body: ["base05", "text"],
	detail: ["base0F", "syntaxComment"],
	edge: ["base04", "mdQuoteBorder"],
	key: ["base04", "accent"],
	now: ["base0D", "syntaxFunction"],
	next: ["base09", "syntaxNumber"],
	idea: ["base0E", "syntaxKeyword"],
	done: ["base0C", "success"],
	pin: ["base0C", "success"],
} as const;
type Role = keyof typeof roles;
type Slot = (typeof roles)[Role][0] | "base02" | "base01" | "base00";
type Palette = Record<Slot, Color>;

export function readPalette(file: string): Palette | undefined {
	try {
		const data = JSON.parse(readFileSync(file, "utf8"));
		const palette = {} as Palette;
		const slots = new Set<Slot>([
			"base00",
			"base01",
			"base02",
			...Object.values(roles).map(([slot]) => slot),
		]);
		for (const slot of slots) {
			const hex = data[slot] ?? data[slot.toLowerCase()];
			if (typeof hex !== "string" || !/^#?[0-9a-f]{6}$/i.test(hex)) return;
			palette[slot] = parseColor(`#${hex.slice(-6)}`);
		}
		return palette;
	} catch {
		// Stylix is optional on devices using only Pi themes.
		return undefined;
	}
}
const local = readPalette(
	join(
		process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
		"stylix",
		"palette.json",
	),
);

export function mapInk(theme: Theme, palette = local) {
	const floor = palette?.base00;
	const usePalette =
		floor?.kind === "rgb" &&
		(floor.r * 0.2126 + floor.g * 0.7152 + floor.b * 0.0722 < 128
			? "dark"
			: "light") === theme.appearance &&
		(theme.name === "system" || theme.name?.startsWith("pmd-"));
	return (
		role: Role,
		text: string,
		selected: boolean | "focus" | "band" = false,
	) => {
		if (selected === "focus")
			return theme.style(text, {
				fg: usePalette && palette ? palette.base00 : theme.colors?.selectedBg,
				bg: usePalette && palette ? palette.base06 : theme.colors?.mdHeading,
				bold: true,
			});
		const [slot, token] = roles[role];
		return theme.style(text, {
			fg: usePalette && palette ? palette[slot] : token,
			bg:
				selected === "band"
					? usePalette && palette
						? palette.base01
						: "customMessageBg"
					: selected
						? usePalette && palette
							? palette.base02
							: "selectedBg"
						: undefined,
			bold: selected === true || role === "heading" || role === "key",
		});
	};
}

// Purpose: Resolves portable action glyph emphasis and badge colors

export const GLYPH_VERSION = 1;

export interface GlyphState {
	primary?: boolean;
	selected?: boolean;
	disabled?: boolean;
	focused?: boolean;
	hovered?: boolean;
	pressed?: boolean;
}

export function resolveGlyph(state: GlyphState = {}) {
	const { disabled, primary, selected, focused, hovered, pressed } = state;
	const emphasis = disabled
		? "disabled"
		: selected
			? "selected"
			: primary
				? "primary"
				: "rest";
	// Press restores the resting CTA color even when pointer and keyboard focus overlap.
	const accent = pressed
		? "base06"
		: focused
			? "base07"
			: hovered
				? "base05"
				: "base06";
	const badge = disabled
		? ({ fill: "base03", text: "base00" } as const)
		: primary || selected
			? ({ fill: "base00", text: accent } as const)
			: ({ fill: "base06", text: "base00" } as const);
	return { emphasis, focused: !disabled && !!focused, badge } as const;
}

// Purpose: Pair each step of a topic flow with an everyday action at terminal cell boundaries.
import { visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";
import type { Ink } from "./controls.ts";

export function flowLines(
	ink: Ink,
	width: number,
	steps: string[],
	analogy?: string[],
	plain = false,
) {
	if (plain || width < 12) {
		return steps.flatMap((step, i) => [
			...wrapTextWithAnsi(`${i + 1}. ${step}`, width).map((s) =>
				ink("heading", s),
			),
			...(analogy
				? wrapTextWithAnsi(`   Like: ${analogy[i]}`, width).map((s) =>
						ink("body", s),
					)
				: []),
		]);
	}
	const sizes = steps.map(
		(step, i) =>
			Math.max(visibleWidth(step), visibleWidth(analogy?.[i] ?? ""), 7) + 4,
	);
	const horizontal =
		sizes.reduce((a, b) => a + b, 0) + 3 * (steps.length - 1) <= width;
	const verticalWidth = Math.min(width, Math.max(...sizes));
	const cards = steps.map((step, i) => {
		const w = horizontal ? sizes[i] : verticalWidth;
		const edge = (s: string) => ink("edge", s);
		const row = (s: string, role: "heading" | "body") => {
			const space = Math.max(0, w - 2 - visibleWidth(s));
			const start = Math.floor(space / 2);
			return (
				edge("│") +
				ink(
					role,
					" ".repeat(start) + s + " ".repeat(space - start),
					role === "heading" ? "band" : false,
				) +
				edge("│")
			);
		};
		const label = (s: string, role: "heading" | "body") =>
			wrapTextWithAnsi(s, w - 4).map((line) => row(line, role));
		const card = [
			edge("╭─ ") + ink("key", String(i + 1)) + edge(` ${"─".repeat(w - 6)}╮`),
			...label(step, "heading"),
		];
		if (analogy) card.push(...label(analogy[i], "body"));
		card.push(edge(`╰${"─".repeat(w - 2)}╯`));
		return card;
	});
	if (horizontal)
		return cards[0].map((_, i) =>
			cards.map((card) => card[i]).join(i === 1 ? ink("group", " → ") : "   "),
		);
	const arrow = ink("group", `${" ".repeat(Math.floor(verticalWidth / 2))}↓`);
	return cards.flatMap((card, i) => (i ? [arrow, ...card] : card));
}

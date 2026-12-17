// Purpose: Browse a topic and its implementation references alongside the repo outline.
import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	matchesKey,
	truncateToWidth,
	visibleWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { Controls } from "./controls.ts";
import { mapInk } from "./palette.ts";
import type { RepoMap } from "./repo.ts";

export class RepoView {
	readonly controls = new Controls();
	cursor = 0;
	offset = 0;
	map: RepoMap;
	constructor(map: RepoMap) {
		this.map = map;
	}
	move(delta: number) {
		this.cursor = Math.max(
			0,
			Math.min(this.map.topics.length - 1, this.cursor + delta),
		);
		this.offset = 0;
	}
	key(data: string) {
		if (data === "j" || matchesKey(data, "down")) this.move(1);
		if (data === "k" || matchesKey(data, "up")) this.move(-1);
		if (matchesKey(data, "pageDown")) this.offset += 4;
		if (matchesKey(data, "pageUp")) this.offset = Math.max(0, this.offset - 4);
	}
	render(w: number, h: number, theme: Theme, warning: string) {
		const { topics, doc } = this.map;
		const ink = mapInk(theme);
		const controls = this.controls;
		controls.reset(w, h);
		const fit = (text: string, width: number) => {
			const s = truncateToWidth(text, width);
			return s + " ".repeat(Math.max(0, width - visibleWidth(s)));
		};
		const wide = w >= 72;
		const left = wide ? Math.min(42, Math.floor(w * 0.34)) : 0;
		const right = wide ? w - left - 3 : w;
		const current = topics[this.cursor];
		const body = current
			? [
					ink("heading", current.title),
					"",
					...current.body
						.split("\n")
						.map((line) =>
							ink(
								line.startsWith("Why:")
									? "group"
									: line.startsWith("[")
										? "detail"
										: "body",
								line.replace(/\[([^\]]+)\]\(\1\)/g, "$1"),
							),
						),
					...current.missing.map((path) => ink("next", `Missing: ${path}`)),
					...current.changed.map((path) =>
						ink("next", `Review changes in ${path}`),
					),
					...current.unverified.map((path) =>
						ink("detail", `Unchecked: ${path}`),
					),
				]
			: ["No topics. Add a ## heading to mind-map.md."];
		const wrapped = body.flatMap((s) => wrapTextWithAnsi(s, right));
		const size = Math.max(0, h - 2);
		this.offset = Math.min(this.offset, Math.max(0, wrapped.length - size));
		const first = Math.max(
			0,
			Math.min(topics.length - size, this.cursor - Math.floor(size / 2)),
		);
		const lines = [
			ink(
				"heading",
				fit(
					` ${doc.title}  ·  ${current ? this.cursor + 1 : 0}/${topics.length}`,
					w,
				),
				"band",
			),
		];
		for (let i = 0; i < size; i++) {
			const index = first + i;
			const topic = topics[index];
			let text = "";
			if (wide) {
				const label = topic
					? `${index === this.cursor ? "›" : " "} ${topic.parent ? "  └─ " : ""}${topic.missing.length || topic.changed.length ? "! " : ""}${topic.title}`
					: "";
				if (topic) controls.add(0, lines.length, left, { row: index });
				text =
					ink(
						topic?.parent ? "body" : "heading",
						fit(label, left),
						index === this.cursor && topic ? "focus" : false,
					) + ink("edge", " │ ");
			}
			lines.push(text + (wrapped[this.offset + i] ?? ""));
		}
		const mode = ink("heading", " REPO ", true);
		lines.push(
			warning
				? truncateToWidth(warning, w)
				: truncateToWidth(mode, w) +
						controls.hints(
							ink,
							[
								["m", "Tasks", { primary: true }],
								["k", "Up"],
								["j", "Down"],
								["q", "Quit"],
								...(wrapped.length > size
									? ([
											["PgUp", "Page up"],
											["PgDn", "Page down"],
										] as [string, string][])
									: []),
								["r", "Reload"],
							],
							visibleWidth(mode),
							h - 1,
							w - visibleWidth(mode),
							1,
						),
		);
		return lines.slice(0, h);
	}
}

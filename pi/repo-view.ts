// Purpose: Pair a navigable branch map with the selected topic's diagram and evidence.
import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	matchesKey,
	truncateToWidth,
	visibleWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { Controls, type Hint, type Ink } from "./controls.ts";
import { flowLines } from "./diagram.ts";
import { mapInk } from "./palette.ts";
import type { RepoMap, Topic } from "./repo.ts";

function fit(text: string, width: number) {
	const s = truncateToWidth(text, width);
	return s + " ".repeat(Math.max(0, width - visibleWidth(s)));
}
function details(ink: Ink, topic: Topic, width: number, plain: boolean) {
	const lines: string[] = [];
	const add = (s: string, role: Parameters<Ink>[0]) => {
		for (const line of wrapTextWithAnsi(s, width)) lines.push(ink(role, line));
	};
	add(topic.title, "heading");
	if (topic.flow) {
		lines.push("");
		if (topic.analogy && !plain) add("Step above, example below", "detail");
		lines.push(...flowLines(ink, width, topic.flow, topic.analogy, plain));
	}
	for (const path of topic.missing) add(`Missing: ${path}`, "next");
	for (const path of topic.changed) add(`Review changes in ${path}`, "next");
	for (const path of topic.unverified) add(`Unchecked: ${path}`, "detail");
	if (topic.body) lines.push("");
	for (const line of topic.body.split("\n")) {
		add(
			line.replace(/\[([^\]]+)\]\(\1\)/g, "$1"),
			line.startsWith("Why:")
				? "group"
				: line.startsWith("[")
					? "detail"
					: "body",
		);
	}
	return lines;
}

export class RepoView {
	readonly controls = new Controls();
	cursor = 0;
	offset = 0;
	map: RepoMap;
	plain = false;
	private reading = false;
	private divider = 0;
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
	select(index: number) {
		this.move(index - this.cursor);
		if (!this.divider) this.reading = true;
	}
	wheel(x: number, delta: number) {
		if (this.reading || (this.divider && x >= this.divider))
			this.offset = Math.max(0, this.offset + delta);
		else this.move(delta);
	}
	key(data: string) {
		if (matchesKey(data, "escape")) {
			if (!this.reading) return "close";
			this.reading = false;
			this.offset = 0;
			return;
		}
		if (matchesKey(data, "enter")) {
			this.reading = !this.reading;
			this.offset = 0;
			return;
		}
		if (data === "v") {
			this.plain = !this.plain;
			this.offset = 0;
			return;
		}
		const down = data === "j" || matchesKey(data, "down");
		if (down || data === "k" || matchesKey(data, "up")) {
			if (this.reading)
				this.offset = Math.max(0, this.offset + (down ? 1 : -1));
			else this.move(down ? 1 : -1);
		}
		if (matchesKey(data, "pageDown") || matchesKey(data, "pageUp")) {
			if (!this.divider) this.reading = true;
			this.offset = Math.max(
				0,
				this.offset + (matchesKey(data, "pageDown") ? 4 : -4),
			);
		}
	}
	render(w: number, h: number, theme: Theme, warning: string) {
		const { topics, doc } = this.map;
		const ink = mapInk(theme);
		const controls = this.controls;
		controls.reset(w, h);
		const current = topics[this.cursor];
		const split = w >= 72 && !this.reading && !!current;
		const outline = !this.reading && !!current;
		const left = split ? Math.min(42, Math.floor(w * 0.34)) : w;
		this.divider = split ? left : 0;
		const right = split ? w - left - 3 : w;
		const compact = w < 88 && h >= 9;
		const size = Math.max(0, h - (compact ? 3 : 2));
		const body = current
			? details(ink, current, right, this.plain)
			: wrapTextWithAnsi("No topics. Add a ## heading to mind-map.md.", right);
		this.offset = Math.min(this.offset, Math.max(0, body.length - size));
		const title = ` ${doc.title}  ·  ${current ? this.cursor + 1 : 0}/${topics.length}`;
		const lines = [ink("heading", fit(title, w), "band")];
		const tree: string[] = [];
		if (outline) {
			const lastRoot = topics.findLastIndex((t) => !t.parent);
			const spaced = topics.length * 2 <= size;
			const first = Math.max(
				0,
				Math.min(topics.length - size, this.cursor - Math.floor(size / 2)),
			);
			for (
				let index = first;
				index < topics.length && tree.length < size;
				index++
			) {
				const topic = topics[index];
				const active = index === this.cursor;
				const child = !!topic.parent;
				const moreRoots = index < lastRoot;
				const branch = child
					? `${moreRoots ? "│" : " "}  ${topics[index + 1]?.parent ? "├" : "└"}─`
					: `${index === 0 ? (moreRoots ? "┌" : "─") : moreRoots ? "├" : "└"}──${topics[index + 1]?.parent ? "┬" : "─"}`;
				const prefix = this.plain ? (child ? "   " : "") : ` ${branch}`;
				const label = `${prefix}${active ? "›" : " "} ${topic.missing.length || topic.changed.length ? "! " : ""}${topic.title}`;
				controls.add(0, tree.length + 1, left, { row: index });
				tree.push(
					ink(
						child ? "body" : "heading",
						fit(label, left),
						active ? "focus" : false,
					),
				);
				if (spaced && index + 1 < topics.length)
					tree.push(
						ink(
							"edge",
							fit(
								this.plain
									? ""
									: ` ${moreRoots ? "│" : " "}${topics[index + 1]?.parent ? "  │" : ""}`,
								left,
							),
						),
					);
			}
		}
		for (let i = 0; i < size; i++) {
			const text = body[this.offset + i] ?? "";
			const branch = tree[i] ?? " ".repeat(left);
			lines.push(
				split ? branch + ink("edge", " │ ") + text : outline ? branch : text,
			);
		}
		const main: Hint[] = [
			this.reading ? ["Esc", "Map"] : ["Enter", split ? "Focus" : "Open"],
			["v", this.plain ? "Diagram" : "Text"],
		];
		const more: Hint[] = [
			["k", "Up"],
			["j", "Down"],
			["q", "Quit"],
			["r", "Reload"],
		];
		if ((split || this.reading) && body.length > size)
			more.push(["PgUp", "Page up"], ["PgDn", "Page down"]);
		const tasks: Hint = ["m", "Tasks", { primary: true }];
		const mode = ink("heading", " REPO ", true);
		if (compact)
			lines.push(controls.islands(ink, [["View", main]], 0, h - 2, w));
		lines.push(
			warning
				? truncateToWidth(warning, w)
				: truncateToWidth(mode, w) +
						controls.islands(
							ink,
							[
								["View", [tasks, ...(compact ? [] : main)]],
								["Move", more.slice(0, 2)],
								["Map", more.slice(2, 4)],
								["Scroll", more.slice(4)],
							],
							visibleWidth(mode),
							h - 1,
							w - visibleWidth(mode),
						),
		);
		return lines.slice(0, h);
	}
}

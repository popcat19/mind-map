// Purpose: Verify readable diagrams, paired analogies and navigation in the repo guide.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { flowLines } from "../pi/diagram.ts";
import { compose, readRepo } from "../pi/repo.ts";
import { RepoView } from "../pi/repo-view.ts";

const ink = (_, text) => text;
const theme = { style: (text) => text };
const steps = ["Read task", "Save progress", "Resume work"];
const everyday = ["Start shift", "Leave a note", "Take over"];
function guide(t) {
	const root = mkdtempSync(join(tmpdir(), "diagram-"));
	t.after(() => rmSync(root, { force: true, recursive: true }));
	writeFileSync(join(root, "guide.ts"), "export const shared = true;");
	const save = (text) => {
		writeFileSync(join(root, "mind-map.md"), text);
		return readRepo(root);
	};
	return { root, save };
}

test("each everyday action aligns with its step, with or without color", () => {
	const wide = flowLines(ink, 100, steps, everyday);
	assert.equal(new Set(wide.map(visibleWidth)).size, 1);
	assert.equal(wide[1].split("→").length, 3);
	for (const [i, step] of steps.entries()) {
		assert(wide[1].split("│")[2 * i + 1].includes(step));
		assert(wide[2].split("│")[2 * i + 1].includes(everyday[i]));
	}
	const narrow = flowLines(ink, 24, steps, everyday).join("\n").split("↓");
	assert.equal(narrow.length, 3);
	for (const [i, step] of steps.entries()) {
		assert(narrow[i].includes(step));
		assert(narrow[i].includes(everyday[i]));
	}
	const plain = flowLines(ink, 80, steps, everyday, true).join("\n");
	assert.match(plain, /2\. Save progress\n +Like: Leave a note/);
	assert.doesNotMatch(plain, /[│╭↓→]/);
});

test("wide and combining labels fit every terminal width without losing a step", () => {
	const labels = ["読む", "Cafe\u0301", "作業内容を確認して引き継ぐ", "बदलाव"];
	for (let w = 12; w <= 160; w++) {
		const lines = flowLines(ink, w, labels);
		assert(
			lines.every((line) => visibleWidth(line) <= w),
			String(w),
		);
		const cards = lines[1].includes("→")
			? lines[0]
					.split("╭")
					.slice(1)
					.map((top, i) => top + lines[1].split("│")[2 * i + 1])
			: lines.join("").split("↓");
		assert.deepEqual(
			cards.map((card) => card.replace(/\s|[╭╮╰╯│─]/gu, "")),
			labels.map((label, i) => `${i + 1}${label}`),
		);
	}
});

test("compose round trips, preserves and clears diagrams without changing source links", (t) => {
	const { root, save } = guide(t);
	const input = {
		text: "Handover",
		description: "Write the next check beside the task.",
		sources: ["guide.ts"],
	};
	const map = save(
		compose(root, undefined, {
			...input,
			flow: steps,
			analogy: everyday,
		}).next.replaceAll("\n", "\r\n"),
	);
	const topic = map.topics[0];
	assert.deepEqual(topic.flow, steps);
	assert.deepEqual(topic.analogy, everyday);
	assert.deepEqual(topic.references, ["guide.ts"]);
	assert.deepEqual(topic.changed, []);
	assert.doesNotMatch(topic.body, /Flow:|Like:/);
	const edit = {
		...input,
		line: topic.line,
		description: "Share the result and the next check.",
	};
	const update = compose(root, map, edit);
	assert.match(
		update.next,
		/Flow: Read task → Save progress → Resume work\r\nLike: Start shift/,
	);
	assert.deepEqual(save(update.next).topics[0].analogy, everyday);
	assert.doesNotMatch(
		compose(root, map, { ...edit, flow: [] }).next,
		/Flow:|Like:/,
	);
	for (const flow of [
		["one"],
		["one", " "],
		["one", "two\n## three"],
		["a → b", "c"],
		Array(7).fill("A"),
	])
		assert.throws(() => compose(root, map, { ...edit, flow }), /flow/);
	assert.throws(
		() => compose(root, map, { ...edit, analogy: ["a", "b"] }),
		/analogy/,
	);
});

test("unrecognized flow text stays readable and the tree distinguishes sibling branches", (t) => {
	const { save } = guide(t);
	const map = save(
		"# Guide\n## Share\nFlow: One → Two\nLike: Just one\n### First\nWords\n### Second\nFlow: Read → Write\n## Verify\nTests",
	);
	assert.match(map.topics[0].body, /Like: Just one/);
	const view = new RepoView(map);
	const draw = (w) => view.render(w, 16, theme, "");
	const frame = draw(108);
	assert.match(frame.join("\n"), /├─ +First/);
	assert.match(frame.join("\n"), /└─ +Second/);
	const y = frame.findIndex((s) => s.includes("Second"));
	assert.deepEqual(view.controls.at(3, y), { row: 2 });
	view.select(2);
	assert.match(draw(108).join("\n"), /Read.*→.*Write/);
	view.key("v");
	assert.match(draw(108).join("\n"), /1\. Read/);
	view.key("v");
	view.key("\r");
	assert.doesNotMatch(draw(108).join("\n"), /First/);
	view.key("\x1b");
	assert.equal(view.cursor, 2);
	draw(24);
	view.select(2);
	assert.match(draw(24).join("\n"), /↓/);
	view.key("\x1b");
	assert.match(draw(24).join("\n"), /Second/);
	for (const width of [20, 24, 32, 44, 71, 72, 88, 120]) {
		const lines = draw(width);
		assert.equal(lines.length, 16);
		assert(lines.every((s) => visibleWidth(s) <= width));
	}
});

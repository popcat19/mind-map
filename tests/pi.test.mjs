// Purpose: Verify the Pi manager and review boundary using disposable files.
import assert from "node:assert/strict";
import {
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
	backgroundAnsi,
	parseColor,
	visibleWidth,
} from "@earendil-works/pi-tui";
import register from "../extensions/index.ts";
import { filters, matches, parse, plan, readMap } from "../pi/document.ts";
import { Manager } from "../pi/manager.ts";
import { mapInk, readPalette } from "../pi/palette.ts";
import { preferences } from "../pi/preferences.ts";
import { MapScreen } from "../pi/screen.ts";

const plain = { style: (s) => s };

const content =
	"# Review\r\n## Main\r\n### Small\r\n- [ ] First #now\r\n- [x] Second\r\nKeep this.";
function setup(t, mindMap = {}) {
	const cwd = mkdtempSync(join(tmpdir(), "map-"));
	t.after(() => rmSync(cwd, { recursive: true, force: true }));
	const file = join(cwd, "todo.md");
	writeFileSync(file, content);
	const doc = readMap(file);
	const hooks = {};
	let tool, command, widget;
	const ctx = {
		cwd,
		mode: "rpc",
		hasUI: true,
		ui: {
			setWidget(_id, w) {
				widget = w;
			},
			notify() {},
			select: async () => "Dismiss",
			input: async () => "Revise the wording",
		},
	};
	register({
		getSettings: () => ({ mindMap }),
		registerCommand(name, c) {
			assert.equal(name, "map");
			command = c;
		},
		registerTool(v) {
			assert.equal(v.name, "mind_map");
			tool = v;
		},
		on(k, fn) {
			hooks[k] = fn;
		},
	});
	const run = async (
		action,
		params = {},
		signal = new AbortController().signal,
	) =>
		(
			await tool.execute(
				"call",
				{ action, line: 4, revision: doc.revision, ...params },
				signal,
				undefined,
				ctx,
			)
		).details;
	return {
		cwd,
		ctx,
		file,
		doc,
		run,
		hooks,
		widget: () => widget,
		command: (args) => command.handler(args, ctx),
		contents: () => readFileSync(file, "utf8"),
	};
}
test("Stylix roles respect the active appearance and foreground hierarchy", (t) => {
	const s = setup(t);
	const file = join(s.cwd, "palette.json");
	const slots = Object.fromEntries(
		Array.from({ length: 16 }, (_, i) => [
			`base0${i.toString(16)}`,
			i === 0 ? "101010" : "#eeeeee",
		]),
	);
	slots.base02 = "343434";
	slots.base06 = "ffffff";
	slots.base0d = "ff9900";
	writeFileSync(file, JSON.stringify(slots));
	const palette = readPalette(file);
	assert(palette);
	const theme = {
		name: "pmd-dark",
		appearance: "dark",
		style: (_, opts) => opts,
	};
	const ink = mapInk(theme, palette);
	assert.deepEqual(ink("heading", "Selected", true), {
		fg: palette.base06,
		bg: palette.base02,
		bold: true,
	});
	assert.equal(ink("heading", "Section", "band").bg, palette.base01);
	assert.equal(ink("group", "").fg, palette.base0D);
	assert.equal(ink("detail", "").fg, palette.base0F);
	assert.equal(
		mapInk({ ...theme, appearance: "light" }, palette)("heading", "").fg,
		"mdHeading",
	);
	assert.equal(
		mapInk({ ...theme, name: "custom" }, palette)("body", "").fg,
		"text",
	);
	writeFileSync(file, "{}");
	assert.equal(readPalette(file), undefined);
	writeFileSync(file, "invalid");
	assert.equal(readPalette(file), undefined);
});
test("striping stays distinct when theme colors resolve to the same background", () => {
	for (const [appearance, hex] of [
		["dark", "#231010"],
		["light", "#fbcac8"],
	]) {
		for (const mode of ["truecolor", "256color"]) {
			const color = parseColor(hex);
			const ink = mapInk({
				name: "custom",
				appearance,
				colors: { customMessageBg: color, userMessageBg: color },
				getColorMode: () => mode,
				style: (_, style) => backgroundAnsi(style.bg, mode),
			});
			assert.notEqual(
				ink("body", "row", "stripe"),
				ink("heading", "header", "band"),
			);
		}
	}
});
test("checklist and inspector keep source lines across filtering and folding", (t) => {
	const m = new Manager(setup(t).doc);
	const text =
		"# List\n\n## Plan\nnotes\n- [ ] First #now\n\n- [x] Second\n\n## More\n- [ ] Third #now";
	m.reload({ ...m.doc, text, ...parse(text) });
	const draw = () => m.render(108, 24, plain).join("\n");
	assert.match(draw(), / 3 › ▾ Plan/);
	assert.match(draw(), / 5 +\[ \] First #now/);
	assert.match(draw(), / 7 +\[x\] Second/);
	assert.equal(draw().match(/First/g).length, 1);
	m.key("3");
	assert.doesNotMatch(draw(), /Second/);
	assert.match(draw(), /10 .*Third #now/);
	m.key(" ");
	assert.match(draw(), / 3 › ▸ Plan/);
	assert.match(draw(), /10 .*Third #now/);
	assert.doesNotMatch(draw(), /First/);
});
test("reading view wraps tasks, keeps all lines clickable and leaves heading gaps inactive", (t) => {
	const m = new Manager(setup(t).doc);
	const text =
		"# Map\n## Plan\n### First part\n- [ ] Two long words that wrap in this narrow list #now\n- [ ] Three";
	m.reload({ ...m.doc, text, ...parse(text) });
	const lines = m.render(32, 22, plain);
	const start = lines.findIndex((s) => s.includes("Two"));
	const end = lines.findIndex((s) => s.includes("#now"));
	assert(start > 0 && end > start);
	for (let y = start; y <= end; y++)
		assert.deepEqual(m.controls.at(12, y), { row: 2 });
	const gap = lines.findIndex((s) => s.includes("First part")) - 1;
	assert.equal(lines[gap].trim(), "");
	assert.equal(m.controls.at(8, gap), undefined);
});
function firstTask(m) {
	m.key("j");
	m.key("j");
	assert.equal(m.selected.line, 4);
}
test("reading starts expanded, outline folds subgroups and h/l leave navigation alone", (t) => {
	const m = new Manager(setup(t).doc);
	assert.deepEqual(
		m.rows.map((r) => r.line),
		[2, 3, 4, 5],
	);
	m.key("o");
	assert.deepEqual(
		m.rows.map((r) => r.line),
		[2, 3],
	);
	const horizontal = ["h", "l"];
	for (const key of horizontal) {
		m.key(key);
		assert.equal(m.selected.line, 2);
		assert.deepEqual([...m.folded], [3]);
	}
	m.key("3");
	assert(m.folded.has(3));
	m.setQuery("First");
	assert.deepEqual(
		m.rows.map((r) => r.line),
		[2, 3, 4],
	);
	m.key("j");
	m.key("j");
	for (const key of horizontal) m.key(key);
	assert(!m.showPreview);
	m.key("\r");
	for (const key of horizontal) m.key(key);
	assert(m.showPreview);
	assert.equal(m.selected.line, 4);
});
test("monochrome guides track visible siblings, pins and task status", (t) => {
	const m = new Manager(setup(t).doc);
	const frame = () => m.render(68, 18, plain, 4).join("\n");
	firstTask(m);
	assert.match(frame(), /›◆ +\[ \] First #now/);
	assert.match(frame(), /\[x\] Second/);
	m.key("o");
	assert.match(frame(), /├─\[ \] First #now/);
	m.key("f");
	assert.match(frame(), /└─\[ \] First/);
	assert.doesNotMatch(frame(), /Second/);
	m.key("o");
	const text =
		"## Root\n### Left\n- [ ] One #next\n### Right\n- [ ] Two #idea\n- [ ] Three";
	m.reload({ ...m.doc, text, ...parse(text) });
	assert.match(frame(), /One #next/);
	assert.match(frame(), /Two #idea/);
	assert.match(frame(), /\[ \] Three/);
});
test("shared sample and heading-free tasks use the same filters", () => {
	const sample = parse(
		readFileSync(new URL("../todo.md", import.meta.url), "utf8"),
	);
	assert.deepEqual(
		filters.map((f) => sample.rows.filter((r) => matches(r, f, "")).length),
		[10, 8, 2, 2, 2, 2, 2],
	);
	assert.deepEqual(
		parse("- [ ] Untagged\n- [X] Done").rows.map((r) => r.status),
		["open", "done"],
	);
});
test("numbered filter shortcuts match their labels, counts and click targets", (t) => {
	const m = new Manager(setup(t).doc);
	const frame = m.render(180, 30, plain);
	const y = frame.findIndex((l) => l.includes("[1] All"));
	assert(y >= 0);
	const strip = frame[y];
	for (const [index, filter] of filters.entries()) {
		const number = String(index + 1);
		const label = filter[0].toUpperCase() + filter.slice(1);
		const text = `[${number}] ${label} ${[2, 1, 1, 0, 0, 1, 0][index]}`;
		const x = strip.indexOf(text);
		assert(x >= 0, text);
		for (let i = -1; i < text.length; i++)
			assert.deepEqual(m.controls.at(x + i, y), { key: number });
		m.key(number);
		assert.equal(m.filter, filter);
	}
	for (const [key, input] of [
		["[→] Next filter", "\x1b[C"],
		["[←] Prev filter", "\x1b[D"],
	]) {
		const x = frame.at(-1).indexOf(key);
		assert(x > 0);
		assert.deepEqual(m.controls.at(x, frame.length - 1), { key: input });
	}
});
test("filter strip marks the active tab with its surface alone", (t) => {
	const m = new Manager(setup(t).doc);
	for (const width of [24, 32, 44, 71, 72, 78, 88, 94, 108, 156]) {
		for (const [i, filter] of filters.entries()) {
			m.setFilter(filter);
			const surfaces = new Map();
			const theme = {
				colors: { mdHeading: "bright" },
				style(text, style) {
					if (style.bg) surfaces.set(text, style.bg);
					return text;
				},
			};
			const frame = m.render(width, 22, theme);
			const key = `[${i + 1}]`;
			const strip = frame.find((line) => line.includes(key));
			assert(visibleWidth(strip) <= width);
			assert(!strip.includes("•"));
			const active = [...surfaces.keys()].find((text) =>
				text.startsWith(` ${key}`),
			);
			assert.equal(surfaces.get(active), "bright");
			if (width >= 35) assert(strip.includes("[7]"));
			if (width >= 72) assert(strip.includes("[7] Untagged"));
			if (width >= 94) {
				assert.equal(
					surfaces.get(" [1] All 2 "),
					i === 0 ? "bright" : "selectedBg",
				);
				assert.equal(
					surfaces.get(" [2] Open 1 "),
					i === 1 ? "bright" : "selectedBg",
				);
			}
			if (width === 72) assert(!strip.includes("All 2"));
			if (width >= 94) assert(strip.includes("All 2"));
		}
	}
});
test("filter navigation wraps, survives empty searches and preserves the active branch", (t) => {
	const m = new Manager(setup(t).doc);
	m.key(" ");
	m.key("1");
	assert(m.folded.has(2));
	m.setQuery("First");
	for (const [key, filter] of [
		["\x1b[D", "untagged"],
		["\x1b[C", "all"],
		["\x1b[Z", "untagged"],
		["\t", "all"],
		["7", "untagged"],
		["f", "all"],
		["F", "untagged"],
		["\x1b[9u", "all"],
		["\x1b[9;2u", "untagged"],
		["\x1b[51u", "now"],
		["8", "now"],
		["0", "now"],
	]) {
		m.key(key);
		assert.equal(m.filter, filter);
		assert.equal(m.query, "First");
	}
	m.key("j");
	m.key("j");
	m.key("\r");
	assert(m.showPreview);
	m.key("\x1b[C");
	assert(m.showPreview);
	assert.equal(m.filter, "next");
	assert.equal(m.rows.length, 0);
	m.key("?");
	m.key("\x1b[D");
	m.key("1");
	m.key("\t");
	assert.equal(m.filter, "next");
	assert.match(m.render(108, 44, plain).join("\n"), /\[7\] Untagged/);
});
test("prompts own digits and review owns both Tab directions", (t) => {
	const s = setup(t);
	const m = new Manager(s.doc);
	const focus = [];
	const screen = new MapScreen(
		m,
		{
			style(text, style) {
				if (style.bg === "bright") focus.push(text);
				return text;
			},
			colors: { mdHeading: "bright" },
		},
		() => undefined,
		() => {},
		() => {},
	);
	const press = (...keys) => {
		for (const k of keys) screen.handleInput(k);
	};
	press("/", "7", "\x1b[D", "3", "\r");
	assert.equal(m.query, "37");
	press("\x1b", "a", "2", "4", "\r");
	assert.match(screen.render(120, 30).join("\n"), /24/);
	press("\x1b");
	press("j", "j", " ");
	for (const [key, label] of [
		["7", "[Dismiss]"],
		["\x1b[C", "[Approve]"],
		["\x1b[D", "[Dismiss]"],
		["\t", "[Approve]"],
		["\x1b[Z", "[Dismiss]"],
	]) {
		press(key);
		focus.length = 0;
		screen.render(120, 30);
		assert.deepEqual(focus, [label]);
	}
	press("\r");
	assert.equal(s.contents(), content);
	assert.equal(m.filter, "all");
});
test("filter count ignores folding and overall progress ignores search", (t) => {
	const m = new Manager(setup(t).doc, "now");
	const frame = (width = 108) => m.render(width, 14, plain).join("\n");
	assert.match(frame(), /Filter: Now · 1 task +Overall: 1\/2 done/);
	assert.match(frame(), /Checklist .*│ Group details/);
	m.key(" ");
	assert.match(frame(), /1 task/);
	assert.match(frame(), /Enter\] Expand/);
	m.key("\r");
	firstTask(m);
	assert.match(frame(), /Task details/);
	assert.match(frame(), /Main › Small/);
	assert.match(frame(), /Status: Now · Line 4/);
	assert.match(frame(), /Space\] Review/);
	assert.match(frame(44), /\[Space\] Review/);
	assert.match(frame(120), /q\] Quit/);
	for (const width of [24, 32, 44, 54, 72, 108]) {
		const footer = frame(width).split("\n").at(-1);
		assert.match(footer, /\?\] Keys/);
		assert.doesNotMatch(footer, /\.\.\.|…/);
	}
	m.query = "missing";
	m.refresh();
	assert.match(frame(32), /0 tasks\n +Overall: 1\/2 done/);
	for (const width of [24, 32, 44, 60, 108, 180]) {
		const progress = frame(width)
			.split("\n")
			.find((line) => line.includes("Overall:"));
		assert.equal(visibleWidth(progress), width);
		assert.equal(progress, progress.trimEnd());
	}
	assert.match(frame(), /Search: missing/);
});
test("fold badges count filtered tasks and wide inspection keeps the tree", (t) => {
	const m = new Manager(setup(t).doc);
	const frame = (w) => m.render(w, 16, plain).join("\n");
	m.key(" ");
	assert.match(frame(88), /▸ Main {2}\[2 hidden\]/);
	assert.match(frame(24), /▸ Main \[2\]/);
	m.key("f");
	m.key(" ");
	assert.match(frame(88), /▸ Main {2}\[1 hidden\]/);
	m.key("\r");
	firstTask(m);
	m.key("\r");
	assert.match(frame(88), /Task details/);
	assert.match(frame(44), /Checklist/);
	for (const w of [24, 32, 44, 71, 72, 108, 240])
		for (const h of [8, 11, 16, 48]) {
			const lines = m.render(w, h, plain);
			assert.equal(lines.length, h);
			assert(lines.every((s) => visibleWidth(s) <= w));
			assert(lines.some((s) => s.includes("First")));
		}
});
test("a hidden review resets approval and only allows cancellation until visible", (t) => {
	const s = setup(t);
	const m = new Manager(s.doc);
	const screen = new MapScreen(
		m,
		plain,
		() => undefined,
		() => {},
		() => {},
	);
	const key = (...keys) => {
		for (const k of keys) screen.handleInput(k);
	};
	key("j", "j");
	for (const [w, h] of [
		[40, 7],
		[19, 12],
	]) {
		key(" ");
		screen.render(40, 12);
		key("\x1b[C");
		assert.match(screen.render(w, h)[0], /Resize to review/);
		key("\r", "\t", "\x1b[C", "\r");
		assert.equal(s.contents(), content);
		assert.match(screen.render(40, 12).join("\n"), /\[Dismiss\]/);
		key("\r");
		assert.equal(s.contents(), content);
		key(" ");
		screen.render(w, h);
		key("q");
		assert.match(screen.render(40, 12).join("\n"), /Checklist/);
	}
});
test("in-map review defaults to dismiss, confirms explicitly and rejects stale edits", (t) => {
	const s = setup(t);
	const m = new Manager(s.doc);
	const screen = new MapScreen(
		m,
		plain,
		() => undefined,
		() => {},
		() => {},
	);
	const key = (...keys) => {
		for (const data of keys) screen.handleInput(data);
	};
	key("j", "j", " ");
	assert.match(screen.render(44, 19).join("\n"), /\[Dismiss\]/);
	key("\r");
	assert.equal(s.contents(), content);
	key(" ", "\x1b[C", "\r");
	assert.equal(s.contents(), content.replace("[ ]", "[x]"));
	key(" ", "\x1b[C");
	writeFileSync(s.file, "newer edit");
	key("\r");
	assert.equal(s.contents(), "newer edit");
	assert.match(screen.render(80, 16).at(-1), /Map changed/);
});
test("details use direct shortcuts and Escape backs out one level", (t) => {
	const m = new Manager(setup(t).doc);
	const screen = new MapScreen(
		m,
		plain,
		() => undefined,
		() => {},
		() => {},
	);
	const press = (...keys) => {
		for (const key of keys) screen.handleInput(key);
	};
	const frame = () => screen.render(44, 19).join("\n");
	press("\r", "\r", "d");
	assert.match(frame(), /Task details/);
	assert.match(frame(), /\[p\] Pin.*\[a\] Add/);
	press("j");
	assert.equal(m.selected.line, 5);
	assert.match(frame(), /Second/);
	press("k");
	assert(m.showPreview);
	assert.equal(m.selected.line, 4);
	assert.equal(m.key("p"), "pin");
	press(" ");
	assert.match(frame(), /Review change/);
	assert.doesNotMatch(frame(), /Choose an action|Task tree|Keys|Quit/);
	press("\x1b");
	assert.match(frame(), /Dismissed/);
	assert.match(frame(), /\[Space\]/);
	assert.equal(m.selected.line, 4);
	press("\x1b");
	assert.equal(m.selected.line, 3);
	press(" ");
	assert.match(frame(), /Enter\] Expand/);
	press("\r");
	assert.equal(m.selected.line, 3);
	press("\r");
	assert.equal(m.selected.line, 4);
});
test("one focused target besides the active tab across tree, details and review with filtered edit feedback", (t) => {
	const m = new Manager(setup(t).doc, "now");
	const focus = [];
	const theme = {
		style: (text, style) => {
			if (style.bg === "bright" && !/^ \[\d\]/.test(text)) focus.push(text);
			return text;
		},
		colors: { mdHeading: "bright", selectedBg: "surface" },
	};
	const screen = new MapScreen(
		m,
		theme,
		() => undefined,
		() => {},
		() => {},
	);
	const draw = () => {
		focus.length = 0;
		return screen.render(160, 40).join("\n");
	};
	firstTask(m);
	draw();
	assert.equal(focus.length, 1);
	assert.match(focus[0], /First/);
	screen.handleInput("\r");
	draw();
	assert.equal(focus.length, 1);
	assert.match(focus[0], /First/);
	screen.handleInput("d");
	draw();
	assert.match(focus[0], /First/);
	screen.handleInput(" ");
	draw();
	assert.deepEqual(focus, ["[Dismiss]"]);
	screen.handleInput("\x1b[C");
	draw();
	assert.deepEqual(focus, ["[Approve]"]);
	screen.handleInput("\r");
	assert.match(draw(), /Completed · Hidden by now filter/);
	assert.equal(m.selected, undefined);
	assert.equal(m.rows.length, 0);
	screen.handleInput("F");
	assert.equal(m.filter, "open");
	screen.handleInput("F");
	assert.equal(m.filter, "all");
	assert.match(draw(), /\[x\] First/);
});
test("search feedback counts tasks and keeps the selected result on clear", (t) => {
	const m = new Manager(setup(t).doc);
	m.setQuery("First");
	assert.equal(m.feedback, "1 matching task");
	m.key("j");
	m.key("j");
	m.key("\x1b");
	assert.equal(m.feedback, "Search cleared");
	assert.equal(m.selected.line, 4);
});
test("pointer tracks the current frame and uses the reviewed write path", (t) => {
	const s = setup(t);
	const m = new Manager(s.doc);
	const screen = new MapScreen(
		m,
		plain,
		() => undefined,
		() => {},
		() => {},
	);
	let width = 188,
		height = 38;
	const draw = () => screen.render(width, height);
	const point = (label, dx = 0) => {
		const frame = draw();
		const y = frame.findIndex((line) => line.includes(label));
		assert(y >= 0, label);
		return {
			width,
			height,
			x: visibleWidth(frame[y].slice(0, frame[y].indexOf(label))) + dx,
			y,
			button: "left",
		};
	};
	const click = (where) => {
		for (const type of ["press", "release", "click"])
			screen.handleMouse({ ...where, type });
	};
	click(point("Now 1"));
	assert.equal(m.filter, "now");
	click(point("▾ Main"));
	assert(m.folded.has(2));
	click(point("▸ Main"));
	assert(!m.folded.has(2));
	screen.handleMouse({ ...point("▾ Main"), type: "wheel", wheelDelta: 1 });
	assert.equal(m.selected.line, 3);
	click(point("[ ] First"));
	assert.equal(m.selected.line, 4);
	assert(m.showPreview);
	click(point("[Space] Review", -1));
	assert.equal(s.contents(), content);
	const old = point("[Approve]");
	screen.handleMouse({ ...old, type: "press" });
	width = 44;
	height = 19;
	draw();
	screen.handleMouse({ ...old, type: "click" });
	assert.equal(s.contents(), content);
	click(point("[Dismiss]", -1));
	assert.equal(s.contents(), content);
	click(point("[Space] Review", "[Space]".length));
	click(point("[Approve]", "[Approve]".length));
	assert.equal(s.contents(), content.replace("[ ]", "[x]"));
	width = 108;
	click(point("[→] Next filter", 7));
	assert.equal(m.filter, "next");
});
test("reading fits 35 tasks and 16 headings once in a tall terminal", (t) => {
	const source = ["# Work"];
	let n = 0;
	for (const counts of [
		[2, 3, 3, 4],
		[3, 4, 2],
		[2, 2, 3],
		[3, 4],
	]) {
		source.push("", `## Area ${n}`);
		for (const count of counts) {
			source.push("", `### Section ${n}`);
			for (let i = 0; i < count; i++)
				source.push(
					`- [${++n <= 9 ? "x" : " "}] Item ${n}${n > 9 ? " #next" : ""}`,
				);
		}
	}
	const text = source.join("\n");
	const m = new Manager({ ...setup(t).doc, text, ...parse(text) });
	const render = () => m.render(300, 78, plain).join("\n");
	const full = render();
	assert.equal(m.rows.length, 51);
	assert.equal(full.match(/Item \d+/g).length, 35);
	assert.equal(full.match(/#next/g).length, 26);
	assert.match(full, /Overall: 9\/35 done/);
	assert.doesNotMatch(full, /hidden\]|In this group/);
	m.key("o");
	assert.equal(m.rows.length, 16);
	assert.match(render(), /hidden\]/);
	m.key("o");
	assert.equal(m.rows.length, 51);
});
test("static inspector follows selection without accepting task actions", (t) => {
	const m = new Manager(setup(t).doc);
	firstTask(m);
	for (const width of [100, 108, 144, 180, 300]) {
		const frame = m.render(width, 22, plain, 4);
		const y = frame.findIndex((l) => l.includes("Status: Now"));
		assert(y > 0);
		assert.equal(m.controls.at(m.detailStart + 2, y), undefined);
		assert(!frame.slice(0, -2).some((line) => line.includes("[Space]")));
		for (const [label, key] of [
			["[Space] Review", " "],
			["[p] Unpin", "p"],
			["[a] Add", "a"],
		]) {
			const y = frame.findIndex((s) => s.includes(label));
			assert(y >= frame.length - 2);
			assert.deepEqual(m.controls.at(frame[y].indexOf(label), y), { key });
		}
	}
	m.key("j");
	assert.match(m.render(120, 22, plain).join("\n"), /Status: Done · Line 5/);
});
test("shortcut islands group related actions with inert gaps", (t) => {
	const m = new Manager(setup(t).doc);
	const surfaces = [];
	const theme = {
		style(text, style) {
			if (style.bg) surfaces.push(text);
			return text;
		},
	};
	firstTask(m);
	const frame = m.render(300, 78, theme);
	const row = frame.length - 1;
	assert.match(frame[row], /\[Space\] Review.*\[p\] Pin.*\[a\] Add/);
	assert(
		surfaces.some(
			(s) => s.includes("[Space]") && s.includes("[p]") && !s.includes("[d]"),
		),
	);
	assert(
		surfaces.some(
			(s) => s.includes("[d]") && s.includes("[o]") && !s.includes("[p]"),
		),
	);
	assert.match(frame[row], / Task .* View .* Move .* Filter .* Map /);
	for (const [y, key, label, input] of [
		[row, "a", "Add", "a"],
		[row, "d", "Hide details", "d"],
	]) {
		const value = ` [${key}] ${label}`;
		const start = frame[y].indexOf(value);
		assert(start >= 0);
		const x = visibleWidth(frame[y].slice(0, start));
		for (let i = 0; i < visibleWidth(value); i++)
			assert.deepEqual(m.controls.at(x + i, y), { key: input });
		assert.equal(m.controls.at(x + visibleWidth(value), y), undefined);
	}
});
test("primary, pinned and disabled shortcuts keep separate roles", (t) => {
	const m = new Manager(setup(t).doc);
	firstTask(m);
	const styles = new Map();
	const frame = m.render(
		240,
		36,
		{
			style(text, style) {
				styles.set(text, style);
				return text;
			},
			colors: { mdHeading: "bright" },
		},
		4,
	);
	assert.equal(styles.get("[Space]").fg, "mdHeading");
	assert.equal(styles.get("[p]").fg, "success");
	for (const key of ["[Space]", "[p]", "[k]", "[j]", "[d]"])
		assert.equal(styles.get(key).bg, undefined);
	const y = frame.length - 1;
	assert.deepEqual(m.controls.at(frame[y].indexOf("[j]"), y), { key: "j" });
	m.key("k");
	m.key("k");
	const first = m.render(240, 36, {
		style(text, style) {
			styles.set(text, style);
			return text;
		},
	});
	assert.equal(styles.get("[k]").fg, "mdQuoteBorder");
	assert.equal(m.controls.at(first[y].indexOf("[k]"), y), undefined);
});
test("quiet group and inspector bands separate the path from the title", (t) => {
	const m = new Manager(setup(t).doc);
	const spans = [];
	const theme = {
		colors: { mdHeading: "bright" },
		style(text, style) {
			spans.push({ text, style });
			return text;
		},
	};
	const draw = () => {
		spans.length = 0;
		return m.render(100, 24, theme);
	};
	const styleOf = (label) => spans.find((s) => s.text.trim() === label)?.style;
	m.key("j");
	draw();
	assert.equal(styleOf("1/2 done in view").fg, "text");
	assert.equal(styleOf(m.doc.file).fg, "syntaxComment");
	m.key("j");
	const frame = draw();
	assert(!styleOf("Actions"));
	assert.equal(styleOf("Main › Small").fg, "syntaxComment");
	assert.equal(styleOf("First").bold, true);
	const path = frame.findIndex((s) => s.includes("Main › Small"));
	const inspector = (i) => frame[path + i].split("│").at(-1).trim();
	assert.equal(inspector(1), "");
	assert.equal(inspector(2), "First");
	assert.equal(inspector(3), "");
	assert.match(inspector(4), /Status: Now/);
});
test("context bar swaps modes, feedback and prompts without moving the frame", (t) => {
	const s = setup(t);
	const m = new Manager(s.doc);
	const screen = new MapScreen(
		m,
		plain,
		() => undefined,
		() => {},
		() => {},
	);
	for (const width of [24, 44, 71, 72, 120]) {
		const draw = () => screen.render(width, 19);
		const border = () =>
			draw().findIndex((line) => line.startsWith("Checklist"));
		const bottom = border();
		assert(bottom > 0);
		screen.handleInput("?");
		assert.match(draw().at(-1), /HELP.*\[\?\] Back/);
		screen.handleInput("?");
		for (const [key, label] of [
			["/", "Find:"],
			["a", "Add:"],
		]) {
			screen.handleInput(key);
			const prompt = draw();
			assert(prompt.at(-1).includes(label));
			assert(!prompt.at(-1).includes("[?]"));
			assert(prompt.every((line) => visibleWidth(line) <= width));
			assert.equal(border(), bottom);
			screen.handleInput("\x1b");
			assert.match(draw().at(-1), /cancel|…/);
		}
		const last = draw().at(-1);
		const index = last.indexOf("[?]");
		assert(index >= 0);
		const x = visibleWidth(last.slice(0, index));
		assert.deepEqual(m.controls.at(x, 18), { key: "?" });
		screen.handleInput("j");
		assert.match(draw().at(-1), /READ/);
	}
});
test("wide and dense maps use the available cells and bracket every shortcut", (t) => {
	const s = setup(t);
	const m = new Manager(s.doc);
	for (const [width, height] of [
		[24, 12],
		[44, 19],
		[72, 17],
		[156, 32],
		[300, 78],
	]) {
		const frame = m.render(width, height, plain);
		assert.equal(frame.length, height);
		assert(frame.every((line) => visibleWidth(line) <= width));
		assert.match(frame.at(width < 174 ? -2 : -1), /\[Enter\]/);
		assert.match(frame.at(-1), /READ/);
		assert.match(frame.at(-1), /\[\?\]/);
		assert(!frame.some((s) => s.startsWith("╭")));
	}
	const full = m.render(300, 78, plain);
	assert(full.some((line) => line.includes("Untagged")));
	for (const lines of [full, m.render(44, 19, plain)])
		assert.equal(
			lines.findIndex((s) => s.includes("▾ Small")) -
				lines.findIndex((s) => s.includes("▾ Main")),
			2,
		);
	assert.equal(preferences({}, s.cwd).nerdFont, false);
	assert(preferences({ mindMap: { nerdFont: true } }, s.cwd).nerdFont);
	const icons = new Manager(s.doc, "all", true).render(104, 24, plain);
	assert(icons.some((line) => line.includes("󰙅")));
	assert(icons.every((line) => visibleWidth(line) <= 104));
});
test("keyboard and responsive layout preserve selection", (t) => {
	const { doc } = setup(t);
	const m = new Manager(doc);
	const theme = plain;
	m.key(" ");
	assert.equal(m.rows.length, 1);
	m.key("\r");
	firstTask(m);
	assert.equal(m.selected.line, 4);
	for (const width of [24, 44, 71, 72, 108]) {
		const frame = m.render(width, 12, theme);
		assert.equal(frame.length, 12);
		assert(frame.every((s) => visibleWidth(s) <= width));
		assert.equal(
			frame.some((s) => s.includes(" │ ")),
			width >= 100,
		);
	}
	m.key("d");
	assert(!m.showPreview);
	m.key("d");
	assert.equal(m.selected.line, 4);
	m.key("f");
	assert.equal(m.rows.length, 3);
	assert.equal(m.key(" "), "check");
	m.query = "unmatched";
	m.refresh();
	assert.equal(m.rows.length, 0);
	m.key("\x1b");
	assert.equal(m.rows.length, 3);
});
test("review can dismiss, request revision, approve or reopen", async (t) => {
	const s = setup(t, { agentWrites: "review" });
	assert.equal((await s.run("list", { status: "now" })).total, 1);
	assert.equal((await s.run("complete")).result, "dismissed");
	s.ctx.ui.select = async () => "Request revision";
	assert.equal((await s.run("complete")).feedback, "Revise the wording");
	assert.equal(s.contents(), content);
	s.ctx.ui.select = async () => "Approve";
	assert.equal((await s.run("complete")).result, "applied");
	assert.equal(s.contents(), content.replace("[ ]", "[x]"));
	await assert.rejects(s.run("reopen"), /stale/);
	await s.run("reopen", { revision: readMap(s.file).revision });
	assert.equal(s.contents(), content);
});
test("reject a concurrent change after approval", async (t) => {
	const s = setup(t, { agentWrites: "review" });
	s.ctx.ui.select = async () => {
		writeFileSync(s.file, "another edit");
		return "Approve";
	};
	await assert.rejects(s.run("complete"), /Map changed/);
	assert.equal(s.contents(), "another edit");
	assert.deepEqual(readdirSync(s.cwd), ["todo.md"]);
});
test("add after a heading, preserve CRLF, reject multiline changes", async (t) => {
	const s = setup(t);
	s.ctx.ui.select = async () => "Approve";
	await assert.rejects(s.run("add", { text: "A\n- [ ] B" }));
	await s.run("add", { line: 3, text: "Third #idea" });
	assert.equal(
		s.contents(),
		content.replace("Small", "Small\r\n- [ ] Third #idea"),
	);
	assert.throws(() => plan(s.doc, { action: "complete", line: 2 }));
});
test("cancelled or noninteractive proposals do not write", async (t) => {
	const s = setup(t, { agentWrites: "review" });
	s.ctx.ui.select = async () => "Approve";
	await s.run("complete", {}, AbortSignal.abort());
	s.ctx.hasUI = false;
	await assert.rejects(s.run("complete"), /operator/);
	assert.equal(s.contents(), content);
});
test("progress survives unpinning while the widget stays session-local", async (t) => {
	const s = setup(t);
	await s.run("progress", { text: "Measuring" });
	assert(s.widget().includes("Measuring"));
	s.hooks.tool_execution_start({ toolName: "read" }, s.ctx);
	assert(s.widget().includes("Running read"));
	s.hooks.tool_execution_end({}, s.ctx);
	assert(s.widget().includes("Measuring"));
	await s.command("off");
	assert.equal(s.widget(), undefined);
	assert.match(s.contents(), / {2}Progress: Measuring/);
	writeFileSync(join(s.cwd, "custom.md"), "- [ ] Another");
	await s.command("custom.md");
	assert.equal((await s.run("list")).total, 1);
	s.hooks.session_shutdown({}, s.ctx);
	assert.equal((await s.run("list")).total, 2);
});
test("remember only valid selections, reset and isolate working directories", async (t) => {
	const prefs = { rememberPath: true, defaultPath: "default.md" };
	const s = setup(t, prefs);
	const original = process.env.XDG_STATE_HOME;
	process.env.XDG_STATE_HOME = join(s.cwd, "state");
	t.after(() => {
		if (original === undefined) delete process.env.XDG_STATE_HOME;
		else process.env.XDG_STATE_HOME = original;
	});
	for (const name of ["default", "chosen", "mapped", "override"])
		writeFileSync(join(s.cwd, `${name}.md`), `# ${name}\n- [ ] Test`);
	const restart = async () => {
		s.hooks.session_shutdown({}, s.ctx);
		return (await s.run("list")).title;
	};
	assert.equal(await restart(), "default");
	await s.command("chosen.md");
	await s.command("missing.md");
	assert.equal(await restart(), "chosen");
	assert.equal(
		(await setup(t, { rememberPath: true }).run("list")).title,
		"Review",
	);
	prefs.projects = { [s.cwd]: "mapped.md" };
	assert.equal(await restart(), "mapped");
	prefs.path = "override.md";
	assert.equal(await restart(), "override");
	await s.command("chosen.md");
	assert.equal((await s.run("list")).title, "chosen");
	await s.command("reset");
	assert.equal((await s.run("list")).title, "override");
	delete prefs.path;
	delete prefs.projects;
	assert.equal(await restart(), "default");
});
test("device-specific paths, nested project roots and sibling boundaries", () => {
	const home = "/data/data/com.termux/files/home";
	const settings = {
		mindMap: {
			projects: {
				"~/code": "root.md",
				"~/code/app": {
					default: "~/sync/tasks.md",
					termux: "~/storage/shared/sync/tasks.md",
				},
			},
		},
	};
	const folder = join(home, "code/app/src");
	assert.equal(
		preferences(settings, folder, home, true).configured,
		join(home, "storage/shared/sync/tasks.md"),
	);
	assert.equal(
		preferences(settings, folder, home, false).configured,
		join(home, "sync/tasks.md"),
	);
	assert.equal(
		preferences(settings, join(home, "code/apple"), home, true).configured,
		join(home, "code/root.md"),
	);
	assert.equal(
		preferences(settings, join(home, "code2"), home, true).configured,
		undefined,
	);
	assert.throws(
		() => preferences({ mindMap: { defaultFilter: "other" } }, folder),
		/defaultFilter/,
	);
});
test("opening filter only affects the manager and progress can be hidden", async (t) => {
	const s = setup(t, { defaultFilter: "done", showProgress: false });
	let frame;
	s.ctx.mode = "tui";
	s.ctx.ui.custom = async (factory) => {
		const map = factory({ terminal: { rows: 20 }, requestRender() {} }, plain);
		assert.match(map.render(50).join("\n"), /▾ Small/);
		frame = map.render(50).join("\n");
		return "close";
	};
	await s.command("");
	assert.match(frame, /Filter: Done · 1 task/);
	assert.match(frame, /Second/);
	assert.doesNotMatch(frame, /First/);
	assert.equal((await s.run("list")).total, 2);
	await s.run("progress", { text: "Testing" });
	assert.equal(s.widget(), undefined);
});

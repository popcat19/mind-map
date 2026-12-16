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
import { visibleWidth } from "@earendil-works/pi-tui";
import register from "../extensions/index.ts";
import { filters, matches, parse, plan, readMap } from "../pi/document.ts";
import { Manager } from "../pi/manager.ts";
import { preferences } from "../pi/preferences.ts";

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
test("filter count ignores folding and overall progress ignores search", (t) => {
	const m = new Manager(setup(t).doc, "now");
	const frame = (width = 108) =>
		m.render(width, 14, { fg: (_, s) => s }).join("\n");
	assert.match(frame(), /Filter: Now · 1 task +Overall: 1\/2 done/);
	assert.match(frame(), /Task tree +│ Group details/);
	m.key("h");
	assert.match(frame(), /1 task/);
	assert.match(frame(), /Enter Expand/);
	m.key("l");
	m.key("j");
	m.key("j");
	assert.match(frame(), /Task details/);
	assert.match(frame(), /Main › Small/);
	assert.match(frame(), /Status: Now · Line 4/);
	assert.match(frame(), /Space Review completion/);
	assert.match(frame(44), /Enter Details.*q Quit/);
	for (const width of [24, 32, 44, 54, 72, 108]) {
		const footer = frame(width).split("\n").at(-1);
		assert.match(footer, /\? Keys/);
		assert.doesNotMatch(footer, /\.\.\.|…/);
	}
	m.query = "missing";
	m.refresh();
	assert.match(frame(32), /0 tasks\nOverall: 1\/2 done/);
	assert.match(frame(), /Search: missing/);
});
test("keyboard and responsive layout preserve selection", (t) => {
	const { doc } = setup(t);
	const m = new Manager(doc);
	const theme = { fg: (_, s) => s };
	m.key("h");
	assert.equal(m.rows.length, 1);
	m.key("l");
	m.key("j");
	m.key("j");
	assert.equal(m.selected.line, 4);
	for (const width of [24, 44, 71, 72, 108]) {
		const frame = m.render(width, 12, theme);
		assert.equal(frame.length, 12);
		assert(frame.every((s) => visibleWidth(s) <= width));
		assert.equal(
			frame.some((s) => s.includes(" │ ")),
			width >= 72,
		);
	}
	m.key("\r");
	assert(m.detail);
	m.key("\x1b");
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
	const s = setup(t);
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
	const s = setup(t);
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
	const s = setup(t);
	s.ctx.ui.select = async () => "Approve";
	await s.run("complete", {}, AbortSignal.abort());
	s.ctx.hasUI = false;
	await assert.rejects(s.run("complete"), /operator/);
	assert.equal(s.contents(), content);
});
test("live progress is session-local and follows the selected file", async (t) => {
	const s = setup(t);
	await s.run("progress", { text: "Measuring" });
	assert(s.widget().includes("Measuring"));
	s.hooks.tool_execution_start({ toolName: "read" }, s.ctx);
	assert(s.widget().includes("Running read"));
	s.hooks.tool_execution_end({}, s.ctx);
	assert(s.widget().includes("Measuring"));
	await s.command("off");
	assert.equal(s.widget(), undefined);
	assert.equal(s.contents(), content);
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
		frame = factory({ terminal: { rows: 20 } }, { fg: (_, s) => s })
			.render(50)
			.join("\n");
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

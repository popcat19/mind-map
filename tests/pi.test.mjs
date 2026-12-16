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

const content =
	"# Review\r\n## Main\r\n### Small\r\n- [ ] First #now\r\n- [x] Second\r\nKeep this.";
function setup(t) {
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

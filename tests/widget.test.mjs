// Purpose: Verify live tracker updates, fixed height and session isolation in Pi.
import assert from "node:assert/strict";
import { mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import register from "../extensions/index.ts";

function tracker(t, content, prefs = {}) {
	const cwd = mkdtempSync(join(tmpdir(), "widget-"));
	const file = join(cwd, "todo.md");
	if (content) writeFileSync(file, content);
	const hooks = {};
	let command,
		tool,
		widget,
		changes = 0;
	const theme = { style: (s) => s };
	const terminal = { rows: 24 };
	const ctx = {
		mode: "tui",
		cwd,
		hasUI: true,
		ui: {
			setWidget(key, w) {
				assert.equal(key, "mind-map");
				widget = w?.({ terminal }, theme);
				changes++;
			},
			notify() {},
			async custom(factory) {
				const view = factory({ terminal, requestRender() {} }, theme);
				view.handleInput("j");
				return "pin";
			},
		},
	};
	register({
		on: (name, fn) => {
			hooks[name] = fn;
		},
		getSettings: () => ({ mindMap: prefs }),
		registerCommand: (_, c) => {
			command = c;
		},
		registerTool: (v) => {
			tool = v;
		},
	});
	const event = (name, data = {}) => hooks[name](data, ctx);
	t.mock.timers.enable({ apis: ["setInterval"] });
	t.after(() => {
		event("session_shutdown");
		rmSync(cwd, { recursive: true, force: true });
	});
	event("session_start");
	return {
		cwd,
		file,
		event,
		tick: () => t.mock.timers.tick(1000),
		changes: () => changes,
		draw(width = 80, height = 24) {
			terminal.rows = height;
			return widget?.render(width) ?? [];
		},
		cmd: (arg) => command.handler(arg, ctx),
		run: async (action, args = {}) =>
			(
				await tool.execute(
					"call",
					{ action, ...args },
					undefined,
					undefined,
					ctx,
				)
			).details,
	};
}
test("large trackers never wrap or occupy more than the height budget", (t) => {
	const s = tracker(
		t,
		`## Work\n- [x] Done\n${Array.from({ length: 1000 }, (_, i) => `- [ ] Item ${i}${" 界".repeat(75)} #now`).join("\n")}`,
	);
	assert.match(s.draw()[0], /1\/1001 done +\+998/);
	for (const h of [8, 11, 12, 17, 18, 24, 80])
		for (const w of [1, 3, 8, 17, 22, 32, 47, 48, 79, 120, 300]) {
			const lines = s.draw(w, h);
			assert.equal(lines.length, h < 12 ? 1 : h < 18 ? 2 : 3);
			for (const line of lines) assert(visibleWidth(line) <= w);
			if (w >= 48) assert.match(lines[0], h < 18 ? /\+999/ : /\+998/);
		}
	assert.match(s.draw(80, 11)[0], /#now Item 0/);
});
test("idle tracker follows creation, replacement, missing files and completion without repaints on unchanged ticks", (t) => {
	const s = tracker(t, undefined, { autoTrack: false });
	assert.deepEqual(s.draw(), []);
	writeFileSync(s.file, "- [ ] Idea #idea\n- [ ] Other\n- [ ] Plan #next");
	s.tick();
	assert.match(s.draw()[1], /#next Plan/);
	const n = s.changes();
	s.tick();
	assert.equal(s.changes(), n);
	const replace = (text) => {
		writeFileSync(`${s.file}.tmp`, text);
		renameSync(`${s.file}.tmp`, s.file);
		s.tick();
	};
	replace("- [ ] Live #now\n  Progress: check it");
	assert.match(s.draw()[1], /Live · check it/);
	replace("- [x] Live");
	assert.equal(s.draw().length, 1);
	assert.match(s.draw()[0], /1\/1 done/);
	replace("# Empty");
	assert.deepEqual(s.draw(), []);
	replace("- [ ] New");
	assert.match(s.draw()[1], /New/);
	rmSync(s.file);
	s.tick();
	assert.deepEqual(s.draw(), []);
});
test("pin takes priority, follows shifts and unpins back to the overview", async (t) => {
	const s = tracker(t, "- [ ] First #now\n- [ ] Focus\n- [ ] Third #now");
	await s.cmd("tasks");
	await s.cmd("on");
	assert.match(s.draw()[1], /◆ Focus/);
	assert.match(s.draw()[0], /\+1/);
	await s.cmd("tasks");
	assert.match(s.draw()[1], /#now First/);
	const { revision } = await s.run("list");
	await s.run("progress", { revision, line: 2, text: "Next: verify" });
	assert.match(s.draw()[1], /◆ Focus · Next: verify/);
	s.event("tool_execution_start", { toolName: "read" });
	assert.match(s.draw()[1], /Running read/);
	s.event("tool_execution_end");
	assert.match(s.draw()[1], /Next: verify/);
	writeFileSync(
		s.file,
		"- [ ] Before\n- [ ] Focus #now\n- [ ] Extra #now\n- [ ] More #now",
	);
	s.tick();
	assert.match(s.draw()[1], /◆ Focus/);
	assert.equal(s.draw().filter((l) => l.includes("Focus")).length, 1);
	const next = await s.run("add", {
		revision: (await s.run("list")).revision,
		text: "Insert",
	});
	assert.equal((await s.run("list")).pinned, 3);
	await s.run("complete", { revision: next.revision, line: 3 });
	assert.match(s.draw()[0], /1\/5 done/);
	assert.match(s.draw()[1], /#now Extra/);
});
test("session off survives writes and tracker switches until on, shutdown stops polling", async (t) => {
	const s = tracker(t, "- [ ] First");
	await s.cmd("off");
	assert.deepEqual(s.draw(), []);
	await s.run("progress", {
		line: 1,
		text: "New note",
		revision: (await s.run("list")).revision,
	});
	writeFileSync(join(s.cwd, "work.md"), "- [ ] Other #now");
	await s.run("configure", { scope: "session", path: "work.md" });
	s.tick();
	assert.deepEqual(s.draw(), []);
	await s.cmd("on");
	assert.match(s.draw()[1], /Other/);
	await s.run("configure", { scope: "session" });
	assert.match(s.draw()[1], /First · New note/);
	s.event("session_shutdown");
	writeFileSync(s.file, "- [ ] Replacement");
	s.tick();
	assert.deepEqual(s.draw(), []);
	s.event("session_start");
	assert.match(s.draw()[1], /Replacement/);
});
test("disabled progress never starts a live widget", async (t) => {
	const s = tracker(t, "- [ ] Hidden #now", { showProgress: false });
	await s.cmd("on");
	s.tick();
	await s.run("list");
	assert.deepEqual(s.draw(), []);
});

// Purpose: Verify shared project context, topic drift, agent edits and scout isolation across Pi instances.
import assert from "node:assert/strict";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import register from "../extensions/index.ts";
import { parse, plan, readMap } from "../pi/document.ts";
import { readRepo } from "../pi/repo.ts";

function project(t) {
	const root = mkdtempSync(join(tmpdir(), "fleet-"));
	const old = process.env.XDG_STATE_HOME;
	process.env.XDG_STATE_HOME = join(root, "state");
	t.after(() => {
		if (old === undefined) delete process.env.XDG_STATE_HOME;
		else process.env.XDG_STATE_HOME = old;
		rmSync(root, { recursive: true, force: true });
	});
	mkdirSync(join(root, ".git"));
	mkdirSync(join(root, "src"));
	const put = (path, value) => writeFileSync(join(root, path), value);
	const get = (path) => readFileSync(join(root, path), "utf8");
	const agent = (mindMap = {}, cwd = root) => {
		const hooks = {};
		let tool, command;
		register({
			getSettings: () => ({ mindMap }),
			getActiveTools: () => ["mind_map"],
			on: (name, handler) => {
				hooks[name] = handler;
			},
			registerTool: (t) => {
				tool = t;
			},
			registerCommand: (_, c) => {
				command = c;
			},
		});
		const ctx = {
			cwd,
			mode: "rpc",
			hasUI: false,
			sessionManager: {
				getSessionDir: () => join(root, "sessions"),
				getSessionFile: () => join(root, "sessions", "current.jsonl"),
			},
			ui: { notify() {} },
		};
		const run = async (
			action,
			args = {},
			signal = new AbortController().signal,
		) =>
			(await tool.execute("id", { action, ...args }, signal, undefined, ctx))
				.details;
		const context = () =>
			hooks.context({ messages: [] }, ctx)?.messages.at(-1).content;
		return { run, context, ctx, command: (arg) => command.handler(arg, ctx) };
	};
	return { root, agent, put, get };
}

test("headless agents see project choices, stale revisions, progress and completion evidence", async (t) => {
	const { root, agent, get, put } = project(t);
	const a = agent(),
		b = agent({}, join(root, "src"));
	assert.match((await a.run("list")).result, /No tracker/);
	const selected = await a.run("configure", { path: "work.md", create: true });
	const task = await a.run("add", {
		revision: selected.revision,
		text: "Validate imports #now",
		description: "Reject paths outside the checkout",
	});
	assert.equal(task.result, "applied");
	assert.equal((await b.run("list")).file, join(root, "work.md"));
	const note = await b.run("progress", {
		revision: task.revision,
		line: task.line,
		text: "Parser done. Next: cover symlinks.",
	});
	assert.match(a.context(), /cover symlinks/);
	await assert.rejects(a.run("complete", task), /stale/);
	await assert.rejects(
		a.run("revise", { ...note, description: "Validate imports!" }),
		/repeating/,
	);
	const revised = await a.run("revise", {
		...note,
		text: "Validate project imports #now",
	});
	const done = await b.run("complete", {
		...revised,
		text: "tests/imports passed",
	});
	const archive = await a.run("list", {
		status: "done",
		query: "imports passed",
	});
	assert.equal(archive.total, 1);
	assert.equal(
		archive.tasks[0].description,
		"Reject paths outside the checkout",
	);
	assert.equal(archive.tasks[0].progress, "Parser done. Next: cover symlinks.");
	assert.match(a.context(), /imports passed/);
	const extra = await b.run("add", { ...done, text: "Check links" });
	assert.equal(extra.line, task.line + 4);
	assert.match(
		get("work.md"),
		/Evidence: tests\/imports passed\n- \[ \] Check links/,
	);
	put("other.md", get("work.md"));
	await a.run("configure", { scope: "session", path: "other.md" });
	await assert.rejects(
		a.run("reopen", { line: task.line, revision: extra.revision }),
		/stale/,
	);
	assert.equal((await b.run("list")).file, join(root, "work.md"));
	await a.run("configure", { scope: "session" });
	assert.equal((await a.run("list")).file, join(root, "work.md"));
	assert.equal(agent({ autoTrack: false }).context(), undefined);
});

test("only project Markdown can be agent-selected, never symlinks or the guide", async (t) => {
	const { agent, root, put } = project(t);
	const { run } = agent();
	put("todo.md", "- [ ] Keep");
	symlinkSync(join(root, "todo.md"), join(root, "link.md"));
	symlinkSync(join(root, "src"), join(root, "alias"));
	for (const path of [
		"../escape.md",
		"alias/escape.md",
		"link.md",
		".git/notes.md",
		"mind-map.md",
		"file.json",
	])
		await assert.rejects(run("configure", { path, create: true }));
	const review = agent({ agentWrites: "review" });
	await assert.rejects(
		review.run("configure", { path: "work.md", create: true }),
		/operator/,
	);
	await assert.rejects(
		review.run("progress", {
			revision: (await run("list")).revision,
			line: 1,
			text: "Update",
		}),
		/operator/,
	);
	const aborted = await run(
		"complete",
		{ revision: (await run("list")).revision, line: 1 },
		AbortSignal.abort(),
	);
	assert.equal(aborted.result, "dismissed");
	assert.equal((await run("list")).tasks[0].status, "open");
});

test("topic updates preserve neighbors, detect source drift and drive map-first navigation", async (t) => {
	const { agent, root, put, get } = project(t);
	const a = agent();
	put("todo.md", "- [ ] Inspect rendering");
	put("src/main.ts", "run();");
	put("test.ts", "assert(run());");
	const topic = {
		text: "Startup",
		description: "The CLI registers tools before rendering.",
		rationale: "Avoid a blank first frame.",
		sources: ["src/main.ts", "test.ts"],
	};
	const empty = await a.run("repo");
	assert.equal(empty.revision, "new");
	await assert.rejects(
		a.run("compose", { ...topic, revision: "new", sources: ["../test.ts"] }),
	);
	const start = await a.run("compose", { ...topic, revision: "new" });
	const next = await a.run("compose", {
		...topic,
		text: "Testing",
		revision: start.revision,
	});
	await assert.rejects(a.run("compose", { ...topic, ...start }), /Stale/);
	await a.run("compose", {
		...topic,
		revision: next.revision,
		line: start.line,
		description: "Register tools at startup.",
	});
	const map = readRepo(root);
	assert.deepEqual(
		map.topics.map((t) => t.title),
		["Startup", "Testing"],
	);
	assert.deepEqual(map.topics[0].changed, []);
	assert.match(map.topics[0].body, /Register tools/);
	put("src/main.ts", "start();");
	rmSync(join(root, "test.ts"));
	const updated = (await a.run("repo")).topics[0];
	assert.deepEqual(updated.changed, ["src/main.ts"]);
	assert.deepEqual(updated.missing, ["test.ts"]);
	assert.match(a.context(), /"review":\["Startup"/);
	a.ctx.mode = "tui";
	a.ctx.hasUI = true;
	let component;
	a.ctx.ui.custom = async (factory) => {
		component = factory(
			{ terminal: { rows: 17 }, requestRender() {} },
			{ style: (s) => s },
		);
		return "close";
	};
	await a.command("");
	assert(component);
	for (const w of [24, 44, 72, 108, 160]) {
		const lines = component.render(w);
		assert.equal(lines.length, 17);
		assert(lines.every((s) => visibleWidth(s) <= w));
		assert.match(lines.at(-1), /REPO.*Tasks/);
	}
	assert.match(
		component.render(108).join("\n"),
		/Review changes in src\/main.ts/,
	);
	component.handleInput("j");
	assert.match(component.render(108)[0], /2\/2/);
	component.handleInput("m");
	assert.match(component.render(108).join("\n"), /Task tree/);
	component.handleInput("m");
	assert.match(component.render(108)[0], /2\/2/);
	assert.equal(get("todo.md"), "- [ ] Inspect rendering");
});

test("scout returns only project user excerpts, skips tool content and does not write", async (t) => {
	const { agent, root, put, get } = project(t);
	mkdirSync(join(root, "sessions"));
	put("todo.md", "- [ ] Validate imports");
	put("src/example.ts", "// TODO: Validate imports in CLI");
	for (const [name, cwd] of [
		["here", root],
		["away", tmpdir()],
		["current", root],
	]) {
		const header = { type: "session", id: name, cwd };
		const message = (role, content) => ({
			type: "message",
			id: "entry",
			message: { role, content },
		});
		put(
			`sessions/${name}.jsonl`,
			[
				header,
				message("user", [{ type: "text", text: `${name} request` }]),
				message("assistant", "private response"),
				message("toolResult", "private tool data"),
			]
				.map((e) => JSON.stringify(e))
				.join("\n"),
		);
	}
	const { report } = await agent().run("scout");
	assert(
		report.leads.some(
			(l) => l.source === "src/example.ts:1" && l.possibleTasks[0] === 1,
		),
	);
	assert(
		report.leads.some(
			(l) => l.source === "session:here#entry" && l.excerpt === "here request",
		),
	);
	assert.doesNotMatch(
		JSON.stringify(report.leads),
		/private|away request|current request/,
	);
	assert.equal(get("todo.md"), "- [ ] Validate imports");
});

test("notes stay attached across newline styles and anchored inserts", (t) => {
	const { put, root } = project(t);
	for (const eol of ["\n", "\r\n"])
		for (const ending of ["", eol]) {
			let text =
				["# Work", "- [ ] Test", "  Description: Verify behavior"].join(eol) +
				ending;
			for (const change of [
				{ action: "progress", text: "Next: CI", line: 2 },
				{ action: "add", line: 2, text: "Follow up" },
				{ action: "complete", line: 2, text: "CI passed" },
			]) {
				put("todo.md", text);
				text = plan(readMap(join(root, "todo.md")), change).next;
			}
			const [first, last] = parse(text).rows;
			assert.equal(first.evidence, "CI passed");
			assert.equal(first.progress, "Next: CI");
			assert.equal(last.label, "Follow up");
			assert.equal(text.endsWith("\n"), !!ending);
			assert.equal(text.split(eol).length, ending ? 7 : 6);
		}
});

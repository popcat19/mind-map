// Purpose: Verify shared project context, topic drift, agent edits and scout isolation across Pi instances.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import * as piSdk from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { Value } from "typebox/value";
import register from "../extensions/index.ts";
import { parse, plan, readMap } from "../pi/document.ts";
import { preferences, repoName } from "../pi/preferences.ts";
import { readRepo } from "../pi/repo.ts";
import { sourceNote } from "../pi/roaming.ts";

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
		const branch = [];
		const tools = new Map();
		let command;
		const pi = {
			appendEntry: (customType, data) =>
				branch.push({ type: "custom", customType, data }),
			getSettings: () => ({ mindMap }),
			getActiveTools: () => ["mind_map"],
			on: (name, handler) => {
				hooks[name] = handler;
			},
			getAllTools: () => [...tools.values()],
			getPendingNamespaces: () => [],
			registerTool: (t) => tools.set(t.name, t),
			registerCommand: (_, c) => {
				command = c;
			},
		};
		register(pi);
		const tool = tools.get("mind_map");
		const ctx = {
			cwd,
			mode: "rpc",
			hasUI: false,
			sessionManager: {
				getBranch: () => branch,
				getSessionDir: () => join(root, "sessions"),
				getSessionFile: () => join(root, "sessions", "current.jsonl"),
			},
			ui: { notify() {} },
		};
		const execute = (
			action,
			args = {},
			signal = new AbortController().signal,
		) => tool.execute("id", { action, ...args }, signal, undefined, ctx);
		const run = async (...args) => (await execute(...args)).details;
		const runStructured = async (action, args, signal) => {
			assert(tool.outputSchema, "mind_map must declare an output schema");
			const { content, details, structuredContent } = await execute(
				action,
				args,
				signal,
			);
			assert(Value.Check(tool.outputSchema, structuredContent), action);
			assert.deepEqual(
				structuredContent,
				JSON.parse(JSON.stringify(details)),
				action,
			);
			assert.equal(content.length, 1, action);
			assert.equal(content[0].type, "text", action);
			assert.deepEqual(structuredContent, JSON.parse(content[0].text), action);
			return structuredContent;
		};
		const context = () =>
			hooks.context({ messages: [] }, ctx)?.messages.at(-1).content;
		return {
			run,
			runStructured,
			get outputSchema() {
				return tool.outputSchema;
			},
			async codemode(code) {
				piSdk.createCodemodeExtension({ models: false })(pi);
				const script = tools.get("codemode");
				const signal = new AbortController().signal;
				return script.execute("script", { code }, signal, undefined, {
					...ctx,
					tools: pi.getAllTools(),
					async executeTool(name, args, { signal }) {
						assert.equal(name, "mind_map");
						const toolCall = { id: "nested" };
						try {
							const result = await execute(args.action, args, signal);
							return { toolCall, result, isError: false };
						} catch (error) {
							const content = [{ type: "text", text: error.message }];
							return { toolCall, result: { content }, isError: true };
						}
					},
				});
			},
			context,
			ctx,
			restore: () => hooks.session_tree({}, ctx),
			command: (arg) => command.handler(arg, ctx),
		};
	};
	return { root, agent, put, get };
}

test("structured results chain list to queue and task writes without parsing text", async (t) => {
	const { agent, put } = project(t);
	const { runStructured: run, outputSchema } = agent();
	assert.match((await run("list")).result, /No tracker/);
	put("todo.md", "- [ ] First\n- [ ] Second\n");
	const list = await run("list");
	const [first, second] = list.tasks;
	assert.equal(Value.Check(outputSchema, { ...list, revision: 42 }), false);
	assert.equal(
		Value.Check(outputSchema, { ...list, tasks: [{ ...first, line: "1" }] }),
		false,
	);
	const queued = await run("queue", {
		revision: list.revision,
		lines: [second.line, first.line],
	});
	assert.deepEqual(queued.queue, [second.line, first.line]);
	assert.equal(queued.revision, list.revision);

	const added = await run("add", {
		revision: queued.revision,
		text: "Test Codemode",
	});
	const progress = await run("progress", {
		revision: added.revision,
		line: added.line,
		text: "Verified structured results",
	});
	await assert.rejects(
		run("queue", { revision: list.revision, lines: [] }),
		/stale/,
	);
	await assert.rejects(
		run("complete", { revision: added.revision, line: added.line }),
		/stale/,
	);
	const done = await run("complete", {
		revision: progress.revision,
		line: progress.line,
		text: "Chained writes passed",
	});
	assert.equal(done.result, "applied");
	const after = await run("list");
	assert.equal(after.revision, done.revision);
	assert.deepEqual(
		after.queue.map(
			(line) => after.tasks.find((task) => task.line === line)?.label,
		),
		[second.label, first.label],
	);
	const completed = after.tasks.find((task) => task.line === done.line);
	assert.equal(completed?.status, "done");
	assert.equal(completed?.progress, "Verified structured results");
	assert.equal(completed?.evidence, "Chained writes passed");
});

test("Pi Codemode discovers structured mind_map results and rejects stale nested writes", async (t) => {
	if (!piSdk.createCodemodeExtension)
		return t.skip("Requires Pi 1.11 Codemode");
	const { agent, put } = project(t);
	const { codemode, run } = agent();
	put("todo.md", "# Work archive\n- [ ] Verify imports\n");
	const result = await codemode(`
		const declaration = await api("mind_map");
		const list = await tools.mind_map({ action: "list", status: "open" });
		const queued = await tools.mind_map({ action: "queue", revision: list.revision, lines: [list.tasks[0].line] });
		const added = await tools.mind_map({ action: "add", revision: queued.revision, line: queued.queue[0], text: "Test Codemode" });
		const progress = await tools.mind_map({ action: "progress", revision: added.revision, line: added.line, text: "Script ran" });
		const done = await tools.mind_map({ action: "complete", revision: progress.revision, line: progress.line, text: "Sandbox passed" });
		return { declaration, queue: queued.queue, done };
	`);
	assert(!result.isError, JSON.stringify(result.content));
	const value = JSON.parse(result.content.at(-1).text);
	assert.match(JSON.stringify(value.declaration), /revision\?: string/);
	assert.deepEqual(value.queue, [2]);
	assert.equal(value.done.result, "applied");
	assert.equal(
		(await run("list", { status: "done" })).tasks[0].evidence,
		"Sandbox passed",
	);
	const failure = await codemode(`
		await tools.mind_map({ action: "queue", revision: "stale", lines: [] });
		throw Error("Script continued after a stale call");
	`);
	assert.equal(failure.isError, true);
	assert.match(failure.content.at(-1).text, /Missing or stale revision/);
	assert.deepEqual((await run("list")).queue, [2]);
});

test("structured task writes preserve review dismissal, revision requests and cancellation", async (t) => {
	const { agent, get, put } = project(t);
	const { ctx, runStructured: run } = agent({ agentWrites: "review" });
	const original = "- [ ] Test approval\n";
	put("todo.md", original);
	const { revision, tasks } = await run("list");
	const args = { revision, line: tasks[0].line, text: "Checked" };
	ctx.hasUI = true;
	ctx.ui.select = async () => "Dismiss";
	assert.deepEqual(await run("complete", args), { result: "dismissed" });
	ctx.ui.select = async () => "Request revision";
	ctx.ui.input = async () => "Include the test command";
	assert.deepEqual(await run("complete", args), {
		result: "revise",
		feedback: "Include the test command",
	});
	const controller = new AbortController();
	ctx.ui.select = async () => {
		controller.abort();
		return "Approve";
	};
	assert.deepEqual(await run("complete", args, controller.signal), {
		result: "dismissed",
	});
	assert.equal(get("todo.md"), original);
	assert.equal((await run("list")).revision, revision);
	ctx.ui.select = async () => "Approve";
	assert.equal((await run("complete", args)).result, "applied");
	assert.equal((await run("list")).tasks[0].status, "done");
});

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
	assert.match(component.render(108).join("\n"), /Checklist/);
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

function roaming(t) {
	const f = project(t);
	const dir = join(f.root, "hosts");
	mkdirSync(dir);
	const host = (name, mode = "direct") =>
		f.agent({
			agentWrites: mode,
			roaming: { [f.root]: { default: dir, host: name } },
		});
	const a = host("desktop"),
		b = host("thor0");
	f.put("hosts/desktop.md", "# Work archive\n");
	f.put("hosts/thor0.md", "# Work archive\r\n");
	const add = async () =>
		a.run("add", {
			revision: (await a.run("list")).revision,
			text: "Fix focus #now",
			description: "Test narrow screens",
		});
	return { ...f, dir, host, a, b, add };
}
test("roaming wins equivalent roots but respects nested mappings and explicit overrides", () => {
	const home = "/home/test",
		root = join(home, "projects/app");
	const mindMap = {
		projects: { [root]: "todo.md", [join(root, "nested")]: "inner.md" },
		roaming: { "~/projects/app": { default: "~/shared/app", host: "desk" } },
	};
	const read = (cwd) => preferences({ mindMap }, cwd, home, false);
	assert.equal(read(root).roaming, join(home, "shared/app/desk.md"));
	assert.equal(read(join(root, "src")).configured, read(root).roaming);
	assert.equal(
		read(join(root, "nested")).configured,
		join(root, "nested/inner.md"),
	);
	assert.equal(read(join(root, "nested")).roaming, undefined);
	mindMap.path = "override.md";
	assert.equal(read(root).configured, join(root, "override.md"));
	assert.equal(read(root).roaming, undefined);
});
test("roaming resolves host at runtime, honours Termux storage and rejects unsafe names", () => {
	const home = "/home/test",
		cwd = join(home, "code/app/src");
	const mapping = {
		default: "~/shared/app",
		termux: "~/storage/shared/app",
		termuxHost: "thor0",
	};
	const opts = { mindMap: { roaming: { "~/code/app": mapping } } };
	assert.equal(
		preferences(opts, cwd, home, false).configured,
		join(home, "shared/app", `${hostname()}.md`),
	);
	assert.equal(
		preferences(opts, cwd, home, true).roaming,
		join(home, "storage/shared/app/thor0.md"),
	);
	assert.equal(
		preferences(opts, join(home, "code/apple"), home, true).configured,
		undefined,
	);
	for (const name of [undefined, "../escape", "host.sync-conflict", ""]) {
		mapping.termuxHost = name;
		assert.throws(() => preferences(opts, cwd, home, true), /host name/);
	}
});
test("a queued takeover survives rename, branch restore and completion beside a namesake", async (t) => {
	const { a, b, add, get } = roaming(t);
	const created = await add();
	await a.run("progress", { ...created, text: "Check touch" });
	const original = get("hosts/desktop.md");
	const fleet = await b.run("roaming");
	const id = fleet.tasks[0].id;
	const copy = await b.run("takeover", { id, revision: fleet.revision });
	await b.run("queue", { revision: copy.revision, lines: [copy.line] });
	const renamed = await b.run("revise", {
		line: copy.line,
		revision: copy.revision,
		text: "Touch input #now",
	});
	await b.run("add", { revision: renamed.revision, text: "Touch input #now" });
	b.restore();
	const list = await b.run("list");
	const task = list.tasks.find((row) => row.id === id);
	assert.equal(task.progress, "Check touch");
	assert.deepEqual(list.queue, [task.line]);
	assert.equal(list.queueMissing, 0);
	await b.run("complete", {
		revision: list.revision,
		line: task.line,
		text: "Verified",
	});
	b.restore();
	const done = await b.run("list");
	assert.equal(done.queueDone, 1);
	assert.equal(done.queueMissing, 0);
	assert.deepEqual(done.queue, []);
	assert.equal(get("hosts/desktop.md"), original);
});
test("roaming copies one open task with notes and identity while preserving the peer and local queue", async (t) => {
	const { a, b, add, get } = roaming(t);
	const added = await add();
	const first = (await a.run("list")).tasks[0];
	assert.match(first.id, /^[a-f0-9-]{36}$/);
	const edit = await a.run("revise", { ...added, text: "Fix cursor #now" });
	const note = await a.run("progress", { ...edit, text: "Next: test Termux" });
	const done = await a.run("complete", { ...note, text: "Desktop passed" });
	await a.run("reopen", { ...done, text: "Verify touch" });
	const original = get("hosts/desktop.md");
	const local = get("hosts/thor0.md");
	const snapshot = await b.run("roaming");
	const [peer] = snapshot.tasks;
	assert.equal(peer.id, first.id);
	assert.equal(peer.canTake, true);
	assert.equal(peer.origins[0].host, "desktop");
	assert.equal(peer.origins[0].source, "Git unknown");
	assert.equal(snapshot.total, 1);
	assert.equal(get("hosts/thor0.md"), local);
	assert.equal((await b.run("list")).total, 0);
	assert.match(b.context(), /roaming/);
	assert.doesNotMatch(b.context(), /Verify touch/);
	const copy = await b.run("takeover", {
		id: peer.id,
		revision: snapshot.revision,
	});
	const listed = await b.run("list");
	const [row] = listed.tasks;
	assert.equal(copy.line, row.line);
	assert.equal(copy.revision, listed.revision);
	assert.equal(listed.queue, undefined);
	assert.equal(row.status, "now");
	assert.equal(row.id, peer.id);
	assert.equal(row.label, "Fix cursor");
	assert.equal(row.description, "Test narrow screens");
	assert.equal(row.evidence, "Desktop passed");
	assert.equal(row.progress, "Verify touch");
	assert.doesNotMatch(get("hosts/thor0.md"), /(?<!\r)\n/);
	assert.equal(get("hosts/desktop.md"), original);
	const combined = await b.run("roaming");
	assert.equal(combined.total, 1);
	assert.equal(combined.tasks[0].origins.length, 2);
	await assert.rejects(
		b.run("takeover", { id: peer.id, revision: combined.revision }),
		/local copy/,
	);
	await b.run("complete", {
		line: copy.line,
		revision: copy.revision,
		text: "Passed on both",
	});
	const conflict = await a.run("roaming");
	assert.equal(conflict.total, 2);
	assert(conflict.tasks.every((t) => t.conflict && !t.canTake));
	assert.equal(
		(await a.run("roaming", { status: "done", query: "both" })).total,
		1,
	);
	assert.equal(get("hosts/desktop.md"), original);
});
test("roaming keeps legacy titles separate and refuses skipped files, duplicates and closed work", async (t) => {
	const { dir, b, put, get, add, a } = roaming(t);
	const added = await add();
	const [task] = (await a.run("list")).tasks;
	const original = get("hosts/desktop.md");
	put("hosts/legacy.md", "- [ ] Fix focus\n- [ ] Fix focus");
	assert.equal((await b.run("roaming")).total, 3);
	put("hosts/desktop.md", original + original);
	const ambiguous = await b.run("roaming");
	assert.equal(ambiguous.tasks[0].conflict, true);
	assert(ambiguous.tasks.every((t) => !t.canTake));
	put("hosts/desktop.md", original);
	await a.run("complete", added);
	assert.equal((await b.run("roaming")).tasks[0].canTake, false);
	put("hosts/desktop.md", original);
	put("outside.md", "- [ ] unrelated");
	symlinkSync(join(dir, "../outside.md"), join(dir, "redirect.md"));
	put("hosts/other.sync-conflict-2026.md", "- [ ] conflict file");
	put("hosts/bad.md", Buffer.from([255]));
	const skipped = await b.run("roaming");
	assert.equal(skipped.warnings.length, 3);
	assert.doesNotMatch(JSON.stringify(skipped), /unrelated|conflict file/);
	await assert.rejects(
		b.run("takeover", { id: task.id, revision: skipped.revision }),
		/skipped/,
	);
});
test("takeover checks both host snapshots across review and respects cancellation", async (t) => {
	const { a, add, host, put, get } = roaming(t);
	const b = host("thor0", "review");
	await add();
	const [task] = (await a.run("list")).tasks;
	const args = { revision: (await b.run("roaming")).revision, id: task.id };
	await assert.rejects(b.run("takeover", args), /interactive/);
	b.ctx.hasUI = true;
	b.ctx.ui.select = async () => "Dismiss";
	assert.equal((await b.run("takeover", args)).result, "dismissed");
	b.ctx.ui.select = async () => {
		put("hosts/desktop.md", `${get("hosts/desktop.md")}\n`);
		return "Approve";
	};
	await assert.rejects(b.run("takeover", args), /changed/);
	await assert.rejects(b.run("takeover", args), /Stale/);
	assert.equal(get("hosts/thor0.md"), "# Work archive\r\n");
	const latest = await b.run("roaming");
	put("hosts/thor0.md", "- [ ] New");
	await assert.rejects(
		b.run("takeover", { ...args, revision: latest.revision }),
		/Stale/,
	);
});
test("roaming view reloads read-only, never selects a peer or changes local tracker", async (t) => {
	const { b, add, put, dir, host, agent } = roaming(t);
	await add();
	await assert.rejects(agent().run("roaming"), /No active/);
	await assert.rejects(
		b.run("configure", { scope: "session", path: "hosts/desktop.md" }),
		/read only/,
	);
	const messages = [];
	b.ctx.ui.notify = (m) => messages.push(m);
	await b.command(join(dir, "desktop.md"));
	assert.match(messages[0], /read only/);
	const init = host("new");
	await init.command("roaming init");
	assert.equal((await init.run("list")).total, 0);
	const notices = [];
	b.ctx.mode = "tui";
	b.ctx.hasUI = true;
	b.ctx.ui.setWidget = () => {};
	b.ctx.ui.notify = (m) => notices.push(m);
	b.ctx.ui.custom = async (factory) => {
		const screen = factory(
			{ terminal: { rows: 24 }, requestRender() {} },
			{ style: (s) => s },
			null,
			() => notices.push("closed"),
		);
		const draw = () => screen.render(100).join("\n");
		assert.match(draw(), /read only/);
		assert.match(draw(), /Fix focus/);
		assert.match(screen.render(52).join("\n"), /Details/);
		screen.handleInput("d");
		assert.match(screen.render(52).join("\n"), /Git unknown/);
		for (const k of ["a", "p", " "]) {
			screen.handleInput(k);
			assert.match(draw(), /Read only/);
		}
		put("hosts/desktop.md", "- [ ] Replaced");
		screen.handleInput("r");
		assert.match(draw(), /Replaced/);
		for (const width of [32, 52, 100, 160])
			assert(screen.render(width).every((s) => visibleWidth(s) <= width));
		return "close";
	};
	await b.command("roaming");
	assert.deepEqual(notices, []);
	assert.equal((await b.run("list")).file, join(dir, "thor0.md"));
});
test("Git handover reports dirty work and cached ahead count without contacting a remote", (t) => {
	const { root } = project(t);
	const git = (...args) =>
		execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
	git("init", "-q", "-b", "main");
	const record = () =>
		git(
			"-c",
			"user.name=Test",
			"-c",
			"user.email=test@example.invalid",
			"-c",
			"commit.gpgsign=false",
			"commit",
			"-q",
			"--allow-empty",
			"-m",
			"test",
		);
	record();
	git("branch", "baseline");
	git("branch", "--set-upstream-to=baseline");
	record();
	const note = sourceNote(root);
	assert(note.includes(git("rev-parse", "HEAD")));
	assert.match(note, /clean · 1 ahead/);
	writeFileSync(join(root, "local.txt"), "uncommitted");
	assert.match(sourceNote(root), /dirty/);
});

test("roamingBase shares one folder per origin across paths and worktrees", (t) => {
	const { root } = project(t);
	const git = (cwd, ...args) =>
		execFileSync(
			"git",
			["-c", "user.name=t", "-c", "user.email=t@t", ...args],
			{
				cwd,
				stdio: "ignore",
			},
		);
	const one = join(root, "one"),
		two = join(root, "two"),
		tree = join(root, "tree");
	for (const dir of [one, two]) {
		mkdirSync(dir);
		git(dir, "init");
	}
	assert.equal(repoName(one), "one");
	git(one, "commit", "--allow-empty", "-m", "init");
	git(one, "worktree", "add", tree);
	assert.equal(repoName(tree), "one");
	git(one, "remote", "add", "origin", "https://example.com/me/My-App.git");
	git(two, "remote", "add", "origin", "git@example.com:My-App.git/");
	for (const dir of [one, two, tree]) assert.equal(repoName(dir), "my-app");
	git(two, "remote", "set-url", "origin", "https://example.com/me/..");
	assert.equal(repoName(two), "two");

	const roamingBase = {
		default: "~/sync",
		termux: "~/storage/sync",
		host: "desk",
		termuxHost: "thor0",
	};
	const read = (mindMap, cwd = one, termux = false) =>
		preferences({ mindMap: { roamingBase, ...mindMap } }, cwd, root, termux);
	assert.equal(read({}).configured, join(root, "sync/my-app/desk.md"));
	assert.equal(
		read({}, one, true).roaming,
		join(root, "storage/sync/my-app/thor0.md"),
	);
	assert.equal(read({ path: "own.md" }).roaming, undefined);
	assert.equal(
		read({ projects: { [one]: "own.md" } }).configured,
		join(one, "own.md"),
	);
	assert.equal(
		read({ roaming: { [one]: { default: "~/other", host: "x" } } }).roaming,
		join(root, "other/x.md"),
	);
	const outside = mkdtempSync(join(tmpdir(), "plain-"));
	t.after(() => rmSync(outside, { recursive: true, force: true }));
	assert.equal(read({}, outside).configured, undefined);
});
test("roamingBase creates the local tracker on request and leaves todo.md alone", async (t) => {
	const { root, agent, put, get } = project(t);
	put("todo.md", "- [ ] Old\n");
	const a = agent({
		roamingBase: { default: join(root, "sync"), host: "desk" },
	});
	assert.match((await a.run("list")).result, /create:true/);
	await assert.rejects(a.run("configure", { create: true }), /synced folder/);
	mkdirSync(join(root, "sync"));
	const made = await a.run("configure", { create: true });
	assert.match(made.file, /sync\/[^/]+\/desk\.md$/);
	const added = await a.run("add", { revision: made.revision, text: "New" });
	assert.equal(added.result, "applied");
	assert.equal((await a.run("roaming")).total, 1);
	assert.equal(
		(await a.run("configure", { create: true })).revision,
		added.revision,
	);
	assert.equal(get("todo.md"), "- [ ] Old\n");
});

// Purpose: Connect Pi's manager, live task widget and reviewed agent proposals to one Markdown file.
import { basename } from "node:path";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { Text, truncateToWidth } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import {
	type Change,
	clean,
	commit,
	filters,
	matches,
	plan,
	type Row,
	readMap,
	type Snapshot,
} from "../pi/document.ts";
import { type Action, Manager, roles } from "../pi/manager.ts";

import { expandPath, pathMemory, preferences } from "../pi/preferences.ts";

const id = "mind-map";
const StringEnum = <T extends readonly string[]>(values: T) =>
	Type.Unsafe<T[number]>({ type: "string", enum: [...values] });
const params = Type.Object({
	action: StringEnum([
		"list",
		"progress",
		"add",
		"complete",
		"reopen",
	] as const),
	status: Type.Optional(StringEnum(filters)),
	query: Type.Optional(Type.String()),
	offset: Type.Optional(Type.Integer({ minimum: 0 })),
	line: Type.Optional(
		Type.Integer({
			minimum: 1,
			description:
				"Task line from list. For add, insert below this task or heading.",
		}),
	),
	revision: Type.Optional(
		Type.String({
			description: "Current list revision, required except for list.",
		}),
	),
	text: Type.Optional(
		Type.String({
			maxLength: 400,
			description: "New task, progress update, or evidence for review.",
		}),
	),
});
type Result = {
	result?: string;
	feedback?: string;
	line?: number;
	title?: string;
	revision?: string;
	total?: number;
	offset?: number;
	tasks?: Pick<Row, "line" | "status" | "label" | "path">[];
	pinned?: number;
};
const response = (value: Result) => ({
	content: [{ type: "text" as const, text: JSON.stringify(value) }],
	details: value,
});

async function review(
	ctx: ExtensionContext,
	doc: Snapshot,
	change: Change,
	evidence = "",
	signal?: AbortSignal,
) {
	if (!ctx.hasUI) throw Error("Review requires an interactive operator.");
	if (signal?.aborted) return { result: "dismissed" };
	const proposed = plan(doc, change);
	const message = [
		clean(doc.file),
		proposed.summary,
		evidence ? `Evidence: ${clean(evidence)}` : "",
	]
		.filter(Boolean)
		.join("\n");
	const choice = await ctx.ui.select(
		message,
		signal
			? ["Dismiss", "Approve", "Request revision"]
			: ["Dismiss", "Approve"],
		{ signal },
	);
	if (signal?.aborted || !choice || choice === "Dismiss")
		return { result: "dismissed" };
	if (choice === "Request revision") {
		const feedback = await ctx.ui.input(
			"Revision request",
			"What should change?",
			{ signal },
		);
		return feedback && !signal?.aborted
			? { result: "revise", feedback }
			: { result: "dismissed" };
	}
	if (choice !== "Approve") return { result: "dismissed" };
	commit(doc, proposed.next);
	return { result: "applied" };
}

export default function mindMap(pi: ExtensionAPI) {
	let file: string | undefined;
	let pin: { doc: Snapshot; row: Row; note: string } | undefined;
	let busy = false;
	let sessionPrefs: ReturnType<typeof preferences> | undefined;
	const config = (ctx: ExtensionContext) =>
		(sessionPrefs ??= preferences(pi.getSettings(), ctx.cwd));
	function source(ctx: ExtensionContext, prefs = config(ctx)) {
		return (
			file ??
			prefs.configured ??
			(prefs.rememberPath ? pathMemory(ctx.cwd).read() : undefined) ??
			prefs.fallback
		);
	}
	function clear(ctx: ExtensionContext) {
		pin = undefined;
		if (ctx.hasUI) ctx.ui.setWidget(id, undefined);
	}
	function paint(ctx: ExtensionContext, activity = "") {
		const focus = pin;
		if (!focus || !ctx.hasUI || !config(ctx).showProgress) return;
		const { doc, row, note } = focus;
		const items = doc.rows.filter(
			(r) => r.status !== "group" && r.parents.at(-1) === row.parents.at(-1),
		);
		const heading = `${row.path.at(-1) ?? doc.title} · ${items.filter((r) => r.status === "done").length}/${items.length}`;
		const lines = [heading, `◆ ${row.label}`, activity || note].filter(Boolean);
		if (ctx.mode === "tui")
			ctx.ui.setWidget(id, (_tui, theme) => ({
				invalidate() {},
				render(width) {
					return lines.map((s, i) =>
						truncateToWidth(
							theme.fg(
								i === 0 ? roles.heading : i === 1 ? roles.body : roles.detail,
								s,
							),
							width,
						),
					);
				},
			}));
		else ctx.ui.setWidget(id, lines);
	}
	function sync(ctx: ExtensionContext, doc: Snapshot) {
		if (pin && (pin.doc.file !== doc.file || pin.doc.revision !== doc.revision))
			clear(ctx);
	}
	pi.on("session_shutdown", (_, ctx) => {
		clear(ctx);
		file = undefined;
		sessionPrefs = undefined;
	});
	pi.on("tool_execution_start", (e, ctx) => {
		if (pin) paint(ctx, `Running ${clean(e.toolName)}`);
	});
	pi.on("agent_end", (_, ctx) => {
		if (pin) paint(ctx);
	});
	pi.on("tool_execution_end", (_, ctx) => {
		if (pin) paint(ctx);
	});

	pi.registerCommand("map", {
		description:
			"Browse tasks. /map [path.md] selects a file, /map off clears the pin, /map reset forgets the selection and restores the configured tracker.",
		async handler(args, ctx) {
			if (busy) {
				ctx.ui.notify("Close the current map review first.", "warning");
				return;
			}
			busy = true;
			try {
				const arg = args.trim();
				if (arg === "off") {
					clear(ctx);
					return;
				}
				const prefs = config(ctx);
				const explicit = arg && arg !== "reset";
				if (arg === "reset") {
					pathMemory(ctx.cwd).clear();
					file = undefined;
					clear(ctx);
				}
				const requested = explicit
					? expandPath(ctx.cwd, arg)
					: source(ctx, prefs);
				const first = readMap(requested);
				if (explicit && prefs.rememberPath)
					pathMemory(ctx.cwd).write(requested);
				file = requested;
				sync(ctx, first);
				const manager = new Manager(first, prefs.filter);
				if (ctx.mode !== "tui") {
					const tasks = first.rows
						.filter((r) => matches(r, prefs.filter, ""))
						.map((r) => r.label);
					ctx.ui.notify(
						`${clean(basename(requested))} · ${tasks.length} ${prefs.filter}\n${tasks.slice(0, 5).join("\n")}`,
						"info",
					);
					return;
				}
				while (true) {
					const action = await ctx.ui.custom<Action>(
						(tui, theme, _keys, done) => ({
							invalidate() {},
							render(width) {
								const height = Math.max(3, Math.floor(tui.terminal.rows * 0.9));
								const frame = height >= 10;
								const lines = manager.render(
									width,
									frame ? height - 2 : height,
									theme,
									pin?.row.line,
								);
								const rule = theme.fg(roles.edge, "─".repeat(width));
								return frame ? [rule, ...lines, rule] : lines;
							},
							handleInput(data) {
								const result = manager.key(data);
								if (result) done(result);
								else tui.requestRender();
							},
						}),
						{
							overlay: true,
							overlayOptions: { width: "100%", anchor: "center" },
						},
					);
					const row = manager.selected;
					if (action === "close" || !action) return;
					if (action === "search") {
						const value = await ctx.ui.input(
							"Filter tasks and headings",
							"Leave empty to clear",
						);
						if (value !== undefined) {
							manager.query = clean(value);
							manager.folded.clear();
							manager.detail = false;
							manager.refresh();
						}
						continue;
					}
					if (action === "pin" && row) {
						const latest = readMap(requested);
						if (latest.revision !== manager.doc.revision)
							throw Error("Map changed. Reopen it before pinning.");
						if (pin?.row.line === row.line) clear(ctx);
						else {
							pin = { doc: latest, row, note: "" };
							paint(ctx);
						}
						return;
					}
					if (action === "add") {
						const text = await ctx.ui.input(
							"New task",
							"Optional #now, #next or #idea",
						);
						if (text?.trim())
							await review(ctx, manager.doc, {
								action: "add",
								text,
								line: row?.line,
							});
					} else if (action === "check" && row) {
						await review(ctx, manager.doc, {
							action: row.status === "done" ? "reopen" : "complete",
							line: row.line,
						});
					}
					const doc = readMap(requested);
					sync(ctx, doc);
					if (action === "reload" || doc.revision !== manager.doc.revision)
						manager.reload(doc);
				}
			} catch (e) {
				ctx.ui.notify(clean(String(e)), "error");
			} finally {
				busy = false;
			}
		},
	});
	pi.registerTool<typeof params, Result>({
		name: "mind_map",
		label: "Mind map",
		description:
			"Read the operator-selected or configured Markdown checklist (fallback ./todo.md). List tasks by status or search. Use the returned revision and line for live progress and reviewed completion/reopen proposals. Add uses a revision and optional line. Only operator approval writes changes.",
		parameters: params,
		renderResult(result, { expanded }, theme) {
			const data = result.details;
			if (!data) {
				const first = result.content[0];
				return new Text(
					theme.fg(
						"error",
						first?.type === "text" ? clean(first.text) : "Map unavailable",
					),
					0,
					0,
				);
			}
			if (!data.tasks)
				return new Text(
					theme.fg(roles.heading, data.result ?? "Map") +
						(data.feedback ? ` · ${clean(data.feedback)}` : ""),
					0,
					0,
				);
			const tasks = data.tasks.slice(0, expanded ? 30 : 3);
			const lines = [
				theme.fg(
					roles.heading,
					`${data.title ?? "Map"} · ${data.total} matching`,
				),
			];
			for (const task of tasks)
				lines.push(
					theme.fg(
						task.status === "done" ? roles.complete : roles.body,
						[task.line, task.status, task.label].join("  "),
					),
				);
			if (tasks.length < data.tasks.length)
				lines.push(
					theme.fg(
						roles.detail,
						`Expand for ${data.tasks.length - tasks.length} more`,
					),
				);
			return new Text(lines.join("\n"), 0, 0);
		},
		async execute(_call, params, signal, _update, ctx) {
			const doc = readMap(source(ctx));
			file = doc.file;
			sync(ctx, doc);
			if (params.action === "list") {
				const all = doc.rows.filter((r) =>
					matches(r, params.status ?? "all", params.query ?? ""),
				);
				const offset = params.offset ?? 0;
				const tasks = all
					.slice(offset, offset + 30)
					.map(({ line, path, label, status }) => ({
						line,
						path,
						label,
						status,
					}));
				return response({
					title: doc.title,
					revision: doc.revision,
					total: all.length,
					offset,
					tasks,
					pinned: pin?.row.line,
				});
			}
			if (busy)
				throw Error("Another map interaction is open. Retry after it closes.");
			if (params.revision !== doc.revision)
				throw Error("Missing or stale revision. List the map again.");
			const { action, line, text } = params;
			if (action !== "add" && !line)
				throw Error("Choose a task line from list.");
			if (action === "progress") {
				const row = doc.rows.find(
					(r) => r.line === line && r.status !== "group",
				);
				if (!row) throw Error("Unknown task line.");
				if (pin && pin.row.line !== line)
					throw Error("Another task is pinned. Ask the operator to unpin it.");
				pin = { doc, row, note: clean(text ?? "") };
				paint(ctx);
				return response({ result: "pinned", line });
			}
			busy = true;
			try {
				const change: Change =
					action === "add"
						? { action, text: text ?? "", line }
						: { action, line: line ?? 0 };
				const result = await review(
					ctx,
					doc,
					change,
					action === "add" ? "" : text,
					signal,
				);
				if (result.result === "applied") clear(ctx);
				return response(result);
			} finally {
				busy = false;
			}
		},
	});
}

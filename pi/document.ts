// Purpose: Read task outlines and apply one reviewed Markdown change at a time.
import { createHash, randomUUID } from "node:crypto";
import {
	closeSync,
	lstatSync,
	openSync,
	readFileSync,
	renameSync,
	rmSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";

export const filters = [
	"all",
	"open",
	"now",
	"next",
	"idea",
	"done",
	"untagged",
] as const;
export type Filter = (typeof filters)[number];
export type Row = {
	line: number;
	label: string;
	path: string[];
	parents: number[];
	status: "group" | "open" | "done" | "now" | "next" | "idea";
};
export const clean = (s: string) =>
	s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ");
export function parse(text: string) {
	const rows: Row[] = [];
	let title = "Mind map";
	let parents: Row[] = [];
	let branchLine = 0;
	for (const [index, raw] of text.split("\n").entries()) {
		const line = index + 1;
		const head = raw.trim().match(/^(#{1,3})\s+(.+)$/u);
		const task = raw.trim().match(/^-\s+\[([ xX])\]\s+(.+)$/u);
		if (!head && !task) continue;
		if (head?.[1] === "#") {
			title = clean(head[2]);
			parents = [];
			continue;
		}
		if (head)
			parents =
				head[1] === "##"
					? []
					: parents.filter(
							(r) => r.parents.length === 0 && r.line === branchLine,
						);
		const label = clean(head?.[2] ?? task?.[2] ?? "");
		const tag =
			task?.[1] === " " ? label.match(/^(.+?)\s+#(now|next|idea)$/) : null;
		const row: Row = {
			line,
			label: tag?.[1] ?? label,
			path: parents.map((p) => p.label),
			parents: parents.map((p) => p.line),
			status: head
				? "group"
				: task?.[1] !== " "
					? "done"
					: tag
						? (tag[2] as Row["status"])
						: "open",
		};
		rows.push(row);
		if (head) {
			parents.push(row);
			if (head[1] === "##") branchLine = line;
		}
	}
	return {
		title,
		rows,
		revision: createHash("sha256").update(text).digest("hex").slice(0, 16),
	};
}
export type Outline = ReturnType<typeof parse>;
export function matches(row: Row, filter: Filter, query: string) {
	if (row.status === "group") return false;
	const match =
		filter === "all" ||
		(filter === "open"
			? row.status !== "done"
			: filter === "untagged"
				? row.status === "open"
				: row.status === filter);
	return (
		match &&
		[...row.path, row.label]
			.join(" ")
			.toLowerCase()
			.includes(query.trim().toLowerCase())
	);
}
export function readMap(file: string) {
	const stat = lstatSync(file);
	if (
		!stat.isFile() ||
		stat.size > 2 ** 20 ||
		!file.toLowerCase().endsWith(".md")
	)
		throw Error("Select a regular .md file up to 1 MiB.");
	const bytes = readFileSync(file);
	const text = new TextDecoder("utf-8", {
		fatal: true,
		ignoreBOM: true,
	}).decode(bytes);
	return { file, text, mode: stat.mode & 0o777, ...parse(text) };
}
export type Snapshot = ReturnType<typeof readMap>;
export type Change =
	| { action: "add"; text: string; line?: number }
	| { action: "complete" | "reopen"; line: number };
export function plan(doc: Snapshot, change: Change) {
	const row = doc.rows.find((r) => r.line === change.line);
	const lines = doc.text.split("\n");
	const eol = doc.text.includes("\r\n") ? "\r\n" : "\n";
	if (change.action === "add") {
		const label = change.text.trim();
		if (!label || label.length > 400 || clean(change.text) !== change.text)
			throw Error("Enter one plain task, up to 400 characters.");
		if (change.line !== undefined && !row)
			throw Error("Unknown line. Reload the map.");
		// Insert directly below a heading or task. With no anchor, use the title before any sections.
		const title = lines.findIndex((line) => /^#\s/.test(line.trim()));
		const at = row?.line ?? title + 1;
		const prefix = lines.slice(0, at).join("\n");
		const suffix = lines.slice(at).join("\n");
		const start = at ? prefix + (at === lines.length ? eol : "\n") : "";
		const end = at < lines.length ? eol + suffix : "";
		const bom = !at && suffix.startsWith("\uFEFF") ? "\uFEFF" : "";
		const next = `${start}${bom}- [ ] ${label}${bom ? eol + suffix.slice(1) : end}`;
		if (Buffer.byteLength(next) > 2 ** 20)
			throw Error("Map would exceed 1 MiB.");
		const target = row
			? [...row.path, ...(row.status === "group" ? [row.label] : [])]
			: [];
		return {
			next,
			line: at + 1,
			outcome: "Added",
			summary: `Add under ${target.join(" / ") || doc.title}\n+ ${label}`,
		};
	}
	if (!row || row.status === "group") throw Error("Pick a task line.");
	const done = change.action === "complete";
	if (done === (row.status === "done"))
		throw Error("Task already in requested state.");
	lines[row.line - 1] = lines[row.line - 1].replace(
		/^(\s*-\s+\[)[ xX]\]/,
		done ? "$1x]" : "$1 ]",
	);
	return {
		next: lines.join("\n"),
		line: row.line,
		outcome: done ? "Completed" : "Reopened",
		summary: `${done ? "Complete" : "Reopen"} line ${row.line}\n${[...row.path, row.label].join(" / ")}`,
	};
}
export function commit(doc: Snapshot, next: string) {
	const lock = join(dirname(doc.file), `.${basename(doc.file)}.mind-map.lock`);
	const temp = `${lock}.${randomUUID()}`;
	const fd = openSync(lock, "wx", 0o600);
	try {
		writeFileSync(temp, next, { flag: "wx", mode: doc.mode });
		if (readMap(doc.file).text !== doc.text)
			throw Error("Map changed. Reload and review again.");
		renameSync(temp, doc.file);
	} finally {
		closeSync(fd);
		try {
			rmSync(temp, { force: true });
		} finally {
			unlinkSync(lock);
		}
	}
}

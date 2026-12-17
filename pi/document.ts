// Purpose: Read task outlines and apply one revision-checked Markdown change at a time.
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

export const validId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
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
	description?: string;
	progress?: string;
	evidence?: string;
	id?: string;
	source?: string;
	status: "group" | "open" | "done" | "now" | "next" | "idea";
};
export const clean = (s: string) =>
	s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, " ");
const fields = ["description", "progress", "evidence", "id", "source"] as const;
type Notes = Pick<Row, (typeof fields)[number]>;
function note(line: string) {
	const match = line.match(
		/^ {2}(Description|Progress|Evidence|Id|Source): (.+)$/,
	);
	if (match)
		return {
			key: match[1].toLowerCase() as keyof Notes,
			value: clean(match[2]),
		};
}
export function parse(text: string) {
	const rows: Row[] = [];
	let title = "Mind map";
	let parents: Row[] = [];
	let branchLine = 0;
	const lines = text.split(/\r?\n/);
	for (const [index, raw] of lines.entries()) {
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
		if (task) {
			for (let i = line; i < lines.length; i++) {
				const entry = note(lines[i]);
				if (!entry || row[entry.key] !== undefined) break;
				row[entry.key] = entry.value;
			}
		}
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
		[...row.path, row.label, row.description, row.progress, row.evidence]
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
	const outline = parse(text);
	// A selection switch must invalidate a pending edit even for identical files.
	const revision = createHash("sha256")
		.update(file)
		.update("\0")
		.update(outline.revision)
		.digest("hex")
		.slice(0, 16);
	return { file, text, mode: stat.mode & 0o777, ...outline, revision };
}
export type Snapshot = ReturnType<typeof readMap>;
export type Change =
	| {
			action: "add";
			text: string;
			line?: number;
			description?: string;
			copy?: Row;
	  }
	| { action: "revise"; text?: string; line: number; description?: string }
	| { action: "progress"; text: string; line: number }
	| { action: "complete" | "reopen"; line: number; text?: string };
function plain(value: string) {
	if (!value.trim() || value.length > 400 || clean(value) !== value)
		throw Error("Enter one plain line, up to 400 characters.");
	return value.trim();
}
function normalized(value: string) {
	return value
		.replace(/\s+#(now|next|idea)$/i, "")
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]/gu, "");
}
export function plan(doc: Snapshot, change: Change, source?: string) {
	const row = doc.rows.find((r) => r.line === change.line);
	const lines = doc.text.split("\n");
	const eol = doc.text.includes("\r\n") ? "\r\n" : "\n";
	const count = row ? fields.filter((k) => row[k] !== undefined).length : 0;
	const notes: Notes = {};
	let start: number,
		remove: number,
		task: string,
		outcome: string,
		heading: string;
	if (change.action === "add") {
		if (change.line !== undefined && !row)
			throw Error("Unknown line. Reload the map.");
		start = row
			? row.line + count
			: lines.findIndex((l) => /^#\s/.test(l.trim())) + 1;
		remove = 0;
		task = `- [ ] ${plain(change.text)}`;
		if (change.copy) {
			for (const field of fields) notes[field] = change.copy[field];
		}
		outcome = "Added";
		heading =
			"Add under " +
			(row
				? [...row.path, ...(row.status === "group" ? [row.label] : [])].join(
						" / ",
					) || doc.title
				: doc.title);
	} else {
		if (!row || row.status === "group") throw Error("Pick a task line.");
		start = row.line - 1;
		remove = count + 1;
		task = lines[start].replace(/\r$/, "");
		for (const field of fields) notes[field] = row[field];
		if (change.action === "revise") {
			if (change.text === undefined && change.description === undefined)
				throw Error("Provide a title or description.");
			if (change.text !== undefined) {
				const title = plain(change.text);
				task = task.replace(
					/^(\s*-\s+\[[ xX]\]\s+).*$/,
					(_, prefix) => prefix + title,
				);
			}
			outcome = "Revised";
		} else if (change.action === "progress") {
			notes.progress = plain(change.text);
			outcome = "Updated";
		} else {
			const done = change.action === "complete";
			if (done === (row.status === "done"))
				throw Error("Task already in requested state.");
			task = task.replace(/^(\s*-\s+\[)[ xX]\]/, done ? "$1x]" : "$1 ]");
			if (change.text !== undefined) {
				if (done) notes.evidence = plain(change.text);
				else notes.progress = plain(change.text);
			}
			outcome = done ? "Completed" : "Reopened";
		}
		heading =
			change.action +
			" line " +
			row.line +
			" under " +
			(row.path.join(" / ") || doc.title);
	}
	if (change.action === "add" || change.action === "revise") {
		if (change.description !== undefined)
			notes.description = plain(change.description);
		const label = task.replace(/^\s*-\s+\[[ xX]\]\s+/, "");
		if (
			notes.description &&
			normalized(notes.description) === normalized(label)
		)
			throw Error(
				"Describe scope, acceptance criteria or evidence instead of repeating the title.",
			);
	}
	if (source) {
		notes.id ??= randomUUID();
		notes.source = source;
	}
	const block = [task];
	for (const field of fields)
		if (notes[field])
			block.push(
				`  ${field[0].toUpperCase()}${field.slice(1)}: ${notes[field]}`,
			);
	const old = lines.slice(start, start + remove);
	let prefix = lines.slice(0, start).join("\n");
	if (start) prefix += start === lines.length ? eol : "\n";
	let suffix = lines.slice(start + remove).join("\n");
	if (!start && !remove && suffix.startsWith("\uFEFF")) {
		prefix = "\uFEFF";
		suffix = suffix.slice(1);
	}
	const next =
		prefix +
		block.join(eol) +
		(start + remove < lines.length ? eol + suffix : "");
	if (Buffer.byteLength(next) > 2 ** 20) throw Error("Map would exceed 1 MiB.");
	return {
		next,
		line: start + 1,
		outcome,
		summary: [
			heading,
			...old.map((l) => `- ${clean(l.trimEnd())}`),
			...block.map((l) => `+ ${l}`),
		].join("\n"),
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

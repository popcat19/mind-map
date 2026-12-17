// Purpose: Read a curated Markdown topic tree and prepare targeted documentation edits.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { clean, readMap, type Snapshot } from "./document.ts";
import { inside } from "./preferences.ts";

export type Topic = {
	line: number;
	title: string;
	parent?: string;
	body: string;
	references: string[];
	missing: string[];
	changed: string[];
	unverified: string[];
};
export type RepoMap = { doc: Snapshot; topics: Topic[] };
export function projectFile(root: string, path: string) {
	const file = resolve(root, path);
	try {
		return (
			!path.startsWith("/") &&
			!path.split("/").some((part) => part.startsWith(".")) &&
			inside(root, file) &&
			realpathSync(file) === file &&
			statSync(file).isFile()
		);
	} catch {
		return false;
	}
}
function fingerprint(root: string, path: string) {
	if (!projectFile(root, path) || statSync(join(root, path)).size > 2 ** 20)
		return;
	return createHash("sha256")
		.update(readFileSync(join(root, path)))
		.digest("hex")
		.slice(0, 16);
}
export function readRepo(root: string): RepoMap | undefined {
	const file = join(root, "mind-map.md");
	if (!existsSync(file)) return;
	const doc = readMap(file);
	const topics: Topic[] = [];
	let parent: string | undefined;
	const lines = doc.text.split(/\r?\n/);
	for (const [i, line] of lines.entries()) {
		const heading = line.match(/^(##|###)\s+(.+)/);
		if (!heading) continue;
		const title = clean(heading[2].trim());
		if (heading[1] === "##") parent = undefined;
		topics.push({
			title,
			line: i + 1,
			parent,
			body: "",
			references: [],
			missing: [],
			changed: [],
			unverified: [],
		});
		if (heading[1] === "##") parent = title;
	}
	const checked = new Map<string, string | undefined>();
	for (const [i, topic] of topics.entries()) {
		topic.body = lines
			.slice(topic.line, (topics[i + 1]?.line ?? lines.length + 1) - 1)
			.map(clean)
			.join("\n")
			.trim();
		const stamps = topic.body
			.match(/<!-- checked ([a-f0-9,]+) -->$/)?.[1]
			.split(",");
		topic.body = topic.body
			.replace(/<!-- checked [a-f0-9,]+ -->$/, "")
			.trimEnd();
		for (const link of topic.body.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
			const path = link[1].split("#")[0];
			if (!path || /^\w+:/.test(path)) continue;
			topic.references.push(path);
			if (!projectFile(root, path)) topic.missing.push(path);
			else if (!stamps || (!checked.has(path) && checked.size >= 128))
				topic.unverified.push(path);
			else {
				if (!checked.has(path)) checked.set(path, fingerprint(root, path));
				const value = checked.get(path);
				if (!value) topic.unverified.push(path);
				else if (stamps[topic.references.length - 1] !== value)
					topic.changed.push(path);
			}
		}
	}
	return { doc, topics };
}
export function compose(
	root: string,
	map: RepoMap | undefined,
	change: {
		line?: number;
		text?: string;
		description?: string;
		rationale?: string;
		sources?: string[];
	},
) {
	const previous = map?.topics.find((t) => t.line === change.line);
	if (change.line !== undefined && !previous)
		throw Error("Choose a topic line from repo.");
	const title = (change.text ?? previous?.title ?? "").trim();
	const summary = change.description?.trim();
	const sources = change.sources ?? [];
	if (
		!title ||
		!summary ||
		[title, summary, change.rationale ?? ""].some(
			(s) => clean(s) !== s || s.length > 400,
		) ||
		summary.toLowerCase() === title.toLowerCase() ||
		/^#/.test(title) ||
		/^#/.test(summary) ||
		[title, summary, change.rationale ?? ""].some((s) => s.includes("]("))
	)
		throw Error(
			"Provide a short topic title and a distinct one-line explanation.",
		);
	if (
		!sources.length ||
		sources.some(
			(path) =>
				/[^a-zA-Z0-9_./-]/.test(path) ||
				path.startsWith("/") ||
				path.split("/").some((p) => p.startsWith(".")) ||
				!projectFile(root, path),
		)
	)
		throw Error("Cite existing repo-relative source or test paths.");
	const eol = map?.doc.text.includes("\r\n") ? "\r\n" : "\n";
	const block = [`${previous?.parent ? "###" : "##"} ${title}`, "", summary];
	if (change.rationale) block.push("", `Why: ${change.rationale}`);
	block.push("", sources.map((path) => `[${path}](${path})`).join(" · "));
	const stamps = sources.map((path) => fingerprint(root, path));
	if (stamps.some((v) => !v)) throw Error("Reference files up to 1 MiB.");
	block.push(`<!-- checked ${stamps.join(",")} -->`);
	const lines = map?.doc.text.split(/\r?\n/) ?? ["# Repository map", ""];
	const start = previous ? previous.line - 1 : lines.length;
	const end = previous
		? (map?.topics.find((t) => t.line > previous.line)?.line ??
				lines.length + 1) - 1
		: start;
	if (!previous && map) {
		if (lines.at(-1)) lines.push("");
		lines.push("");
	}
	const at = previous ? start : lines.length;
	const before = lines.slice(at, end);
	lines.splice(at, Math.max(0, end - at), ...block, "");
	const next = lines.join(eol);
	if (Buffer.byteLength(next) > 2 ** 20) throw Error("Map would exceed 1 MiB.");
	return {
		next,
		line: at + 1,
		summary: [
			...before.map((l) => `- ${clean(l)}`),
			...block.map((l) => `+ ${l}`),
		].join("\n"),
	};
}

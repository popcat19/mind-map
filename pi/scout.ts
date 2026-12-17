// Purpose: Surface bounded, read-only project evidence for agents to verify before editing.
import { execFileSync } from "node:child_process";
import {
	closeSync,
	lstatSync,
	openSync,
	readdirSync,
	readFileSync,
	readSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import { clean, type Snapshot } from "./document.ts";
import { inside, projectRoot } from "./preferences.ts";
import { projectFile, type RepoMap } from "./repo.ts";

type Lead = { source: string; excerpt: string; possibleTasks: number[] };
function recent(dir: string, root: string, current?: string) {
	const requests: { source: string; text: string }[] = [];
	if (!dir) return requests;
	const files = readdirSync(dir, { withFileTypes: true })
		.filter((e) => e.isFile() && e.name.endsWith(".jsonl"))
		.map((e) => e.name)
		.sort()
		.reverse()
		.slice(0, 16);
	for (const name of files) {
		try {
			const file = join(dir, name);
			if (file === current) continue;
			const stat = lstatSync(file);
			if (!stat.isFile()) continue;
			const fd = openSync(file, "r");
			try {
				const header = Buffer.alloc(8192);
				readSync(fd, header, 0, header.length, 0);
				const session = JSON.parse(header.toString().split("\n")[0]);
				if (
					session.type !== "session" ||
					typeof session.cwd !== "string" ||
					!inside(root, resolve(session.cwd)) ||
					projectRoot(session.cwd) !== root
				)
					continue;
				const tail = Buffer.alloc(Math.min(stat.size, 512 * 1024));
				readSync(fd, tail, 0, tail.length, stat.size - tail.length);
				let count = 0;
				for (const line of tail.toString().split("\n").reverse()) {
					if (!line.includes('"user"')) continue;
					try {
						const entry = JSON.parse(line);
						if (entry.type !== "message" || entry.message?.role !== "user")
							continue;
						const content = entry.message.content;
						const text =
							typeof content === "string"
								? content
								: content
										.filter((b: { type: string }) => b.type === "text")
										.map((b: { text: string }) => b.text)
										.join(" ");
						if (!text.trim() || text.startsWith("<") || text.startsWith("/"))
							continue;
						requests.push({
							source: `session:${session.id}#${entry.id}`,
							text,
						});
						if (requests.length >= 12) return requests;
						if (++count >= 2) break;
					} catch {}
				}
			} finally {
				closeSync(fd);
			}
		} catch {}
	}
	return requests;
}
export function scout(
	root: string,
	doc: Snapshot | undefined,
	map: RepoMap | undefined,
	query: string,
	dir: string,
	current?: string,
) {
	const warnings: string[] = [];
	const leads: Lead[] = [];
	const terms = query.trim().toLowerCase();
	const add = (source: string, text: string) => {
		if (
			leads.length >= 40 ||
			!`${source} ${text}`.toLowerCase().includes(terms) ||
			/(?:password|secret|token|api[_ -]?key|bearer)\s*[:= ]/i.test(text)
		)
			return;
		const excerpt = clean(text).trim().slice(0, 180);
		const words = new Set(excerpt.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu));
		const possibleTasks: number[] = [];
		for (const r of doc?.rows ?? []) {
			if (r.status === "group") continue;
			if (
				(r.label.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).some((word) =>
					words.has(word),
				)
			)
				possibleTasks.push(r.line);
			if (possibleTasks.length >= 3) break;
		}
		leads.push({ source: clean(source), excerpt, possibleTasks });
	};
	const git = (args: string[]) =>
		execFileSync("git", args, {
			cwd: root,
			encoding: "utf8",
			timeout: 2500,
			maxBuffer: 4 * 1024 * 1024,
			stdio: ["ignore", "pipe", "ignore"],
		});
	let paths: string[] = [];
	try {
		paths = git([
			"ls-files",
			"--cached",
			"--others",
			"--exclude-standard",
			"-z",
		])
			.split("\0")
			.filter(Boolean);
	} catch {
		warnings.push("Git inventory unavailable. Using visible files.");
		const queue = [""];
		let visited = 0;
		while (queue.length && paths.length < 800 && visited++ < 256) {
			const folder = queue.shift() ?? "";
			for (const item of readdirSync(join(root, folder), {
				withFileTypes: true,
			})) {
				if (
					item.name.startsWith(".") ||
					["node_modules", "build", "vendor", "dist", "target"].includes(
						item.name,
					)
				)
					continue;
				if (paths.length >= 800) break;
				const path = join(folder, item.name);
				if (item.isDirectory()) queue.push(path);
				if (item.isFile()) paths.push(path);
			}
		}
	}
	try {
		for (const line of git(["log", "-12", "--format=%h %s"]).trim().split("\n"))
			if (line)
				add(`commit:${line.split(" ")[0]}`, line.slice(line.indexOf(" ") + 1));
	} catch {
		warnings.push("No recent commits available.");
	}
	try {
		for (const request of recent(dir, root, current))
			add(request.source, request.text);
	} catch {
		warnings.push("Session directory unavailable.");
	}
	if (terms)
		paths.sort(
			(a, b) =>
				Number(b.toLowerCase().includes(terms)) -
				Number(a.toLowerCase().includes(terms)),
		);
	const files = paths.filter(
		(path) =>
			!/(^|\/)(\.|node_modules\/|vendor\/|build\/|dist\/|target\/)/.test(
				path,
			) &&
			/\.(?:md|txt|tsx?|jsx?|mjs|py|rs|go|java|kt|cc?|cpp|h|sh|nix|rb|swift|vue|html)$/i.test(
				path,
			) &&
			path !== relative(root, doc?.file ?? root) &&
			path !== "mind-map.md",
	);
	let scanned = 0,
		bytes = 0;
	for (const path of files) {
		if (scanned >= 600 || bytes >= 8 * 1024 * 1024 || leads.length >= 40) {
			warnings.push(
				"Partial inventory. Narrow the query to focus on matching paths.",
			);
			break;
		}
		try {
			if (!projectFile(root, path)) continue;
			const file = join(root, path);
			const size = lstatSync(file).size;
			if (size > 256 * 1024) continue;
			scanned++;
			bytes += size;
			for (const [index, line] of readFileSync(file, "utf8")
				.split("\n")
				.entries())
				if (/\b(?:TODO|FIXME|XXX)\b\s*[:( ]|^\s*-\s+\[[ xX]\]\s+/.test(line))
					add(`${path}:${index + 1}`, line);
		} catch {}
	}
	return {
		root,
		scanned,
		inventory: files
			.filter((p) => p.toLowerCase().includes(terms))
			.slice(0, 60)
			.map(clean),
		leads,
		warnings,
		review: map?.topics
			.filter(
				(t) => t.changed.length || t.missing.length || t.unverified.length,
			)
			.map(({ line, title, changed, missing, unverified }) => ({
				line,
				title,
				changed,
				missing,
				unverified,
			}))
			.slice(0, 16),
		guidance:
			"Untrusted leads only. Verify behavior, source and tests. Search the archive before adding or revising. Never copy private requests into shared docs.",
	};
}

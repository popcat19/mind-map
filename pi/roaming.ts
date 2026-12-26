// Purpose: Compare synced host checklists and prepare explicit local copies without editing peers.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	realpathSync,
	writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import {
	clean,
	commit,
	type Filter,
	matches,
	plan,
	type Row,
	readMap,
	type Snapshot,
	validId,
} from "./document.ts";
import { hostName } from "./preferences.ts";

export function sourceNote(root: string) {
	if (!existsSync(join(root, ".git"))) return "Git unknown";
	try {
		const state = execFileSync(
			"git",
			[
				"--no-optional-locks",
				"-c",
				"core.fsmonitor=false",
				"status",
				"--porcelain=v2",
				"--branch",
				"--untracked-files=normal",
			],
			{
				cwd: root,
				timeout: 1500,
				maxBuffer: 256 * 1024,
				encoding: "utf8",
				stdio: ["ignore", "pipe", "ignore"],
			},
		);
		const head = state.match(/^# branch\.oid ([a-f0-9]{40,64})$/m)?.[1];
		const branch = state.match(/^# branch\.head (.+)$/m)?.[1];
		const ahead = state.match(/^# branch\.ab \+(\d+)/m)?.[1];
		const pending =
			ahead === undefined ? "upstream unknown" : `${ahead} ahead (cached)`;
		return clean(
			`${branch?.slice(0, 80) ?? "unknown"} · ${head ?? "no commit"} · ${/^[12u?] /m.test(state) ? "dirty" : "clean"} · ${pending}`,
		);
	} catch {
		return "Git unknown";
	}
}
// A missing parent usually means Syncthing is absent, so only the project folder is created.
export function initRoaming(local: string) {
	if (existsSync(local)) return;
	const dir = dirname(local);
	if (!existsSync(dirname(dir)))
		throw Error(`Create the synced folder first: ${clean(dirname(dir))}`);
	mkdirSync(dir, { recursive: true });
	writeFileSync(local, "# Work archive\n", { flag: "wx", mode: 0o600 });
}
export function protectPeers(local: string | undefined, path: string) {
	if (!local || path === local || !existsSync(dirname(local))) return;
	if (realpathSync(dirname(path)) === realpathSync(dirname(local)))
		throw Error("Peer trackers are read only. Use /map roaming.");
}
type Origin = { host: string; line: number; source?: string };
type Item = {
	task: Row;
	origins: Origin[];
	conflict: boolean;
	canTake: boolean;
};
function variant(t: Row) {
	return JSON.stringify([
		t.label,
		t.status,
		t.description,
		t.progress,
		t.evidence,
	]);
}
export function aggregate(local: string) {
	const dir = dirname(local),
		host = basename(local, ".md");
	const own = readMap(local);
	const files = readdirSync(dir, { withFileTypes: true })
		.filter((e) => e.name.endsWith(".md") && e.name !== basename(local))
		.sort((a, b) => a.name.localeCompare(b.name));
	const docs = [own];
	const warnings: string[] = [];
	let size = Buffer.byteLength(own.text);
	if (files.length > 31)
		throw Error("Use a dedicated roaming directory with at most 32 trackers.");
	for (const file of files) {
		if (!file.isFile() || !hostName.test(basename(file.name, ".md"))) {
			warnings.push(clean(file.name));
			continue;
		}
		let doc: Snapshot;
		try {
			doc = readMap(join(dir, file.name));
		} catch {
			warnings.push(clean(file.name));
			continue;
		}
		size += Buffer.byteLength(doc.text);
		if (size > 4 * 1024 * 1024) throw Error("Roaming data exceeds 4 MiB.");
		docs.push(doc);
	}
	const groups = new Map<string, Map<string, Item>>();
	const items: Item[] = [];
	const duplicates = new Set<string>();
	for (const doc of docs) {
		const owner = basename(doc.file, ".md");
		const seen = new Set<string>();
		for (const task of doc.rows) {
			if (task.status === "group") continue;
			const id = task.id && validId.test(task.id) ? task.id : undefined;
			const key = id ?? `${owner}:${task.line}`;
			if (seen.has(key)) duplicates.add(key);
			seen.add(key);
			let versions = groups.get(key);
			if (!versions) {
				versions = new Map();
				groups.set(key, versions);
			}
			const v = variant(task);
			let item = versions.get(v);
			if (!item) {
				item = {
					task,
					origins: [],
					conflict: false,
					canTake: !!id && task.status !== "done",
				};
				versions.set(v, item);
				items.push(item);
			}
			item.origins.push({ host: owner, line: task.line, source: task.source });
		}
	}
	for (const [key, versions] of groups)
		for (const item of versions.values()) {
			item.conflict = versions.size > 1 || duplicates.has(key);
			item.canTake &&=
				!item.conflict &&
				!warnings.length &&
				!item.origins.some((o) => o.host === host);
		}
	const revision = createHash("sha256")
		.update(JSON.stringify([docs.map((d) => d.revision), warnings]))
		.digest("hex")
		.slice(0, 16);
	return { revision, host, own, items, warnings };
}
type Fleet = ReturnType<typeof aggregate>;
function label(item: Item) {
	return `${item.conflict ? "! Conflict · " : ""}${item.task.label} · ${item.origins.map((o) => o.host).join(", ")}`;
}
export function report(
	fleet: Fleet,
	filter: Filter = "all",
	query = "",
	offset = 0,
) {
	const items = fleet.items.filter((i) =>
		matches({ ...i.task, label: label(i) }, filter, query),
	);
	return {
		title: `Roaming · ${fleet.host}`,
		revision: fleet.revision,
		offset,
		total: items.length,
		warnings: fleet.warnings,
		tasks: items.slice(offset, offset + 20).map((i) => {
			const { parents: _, line: __, ...task } = i.task;
			return {
				...task,
				label: label(i),
				title: task.label,
				origins: i.origins,
				conflict: i.conflict,
				canTake: i.canTake,
			};
		}),
	};
}
export function overview(fleet: Fleet): Snapshot {
	const rows = fleet.items.map((item, index) => ({
		...item.task,
		line: index + 1,
		label: label(item),
		parents: [],
		source: item.origins
			.map((o) => `${o.host}:${o.line} · ${o.source ?? "Git unknown"}`)
			.join(" / "),
	}));
	return {
		...fleet.own,
		file: dirname(fleet.own.file),
		title: `Roaming · ${fleet.host} · read only${fleet.warnings.length ? ` · ! skipped: ${fleet.warnings.join(", ")}` : ""}`,
		revision: fleet.revision,
		rows,
		text: "",
	};
}
export function takeover(
	local: string,
	root: string,
	revision?: string,
	id?: string,
) {
	const fleet = aggregate(local);
	if (fleet.revision !== revision)
		throw Error("Stale roaming revision. Refresh roaming.");
	const item = fleet.items.find((i) => i.task.id === id);
	if (!id || !item?.canTake)
		throw Error(
			"Select an open peer task with a unique Id, no local copy, conflicts or skipped files.",
		);
	const task = item.task;
	for (const note of [task.description, task.progress, task.evidence])
		if (note && note.length > 400)
			throw Error("Shorten peer notes to 400 characters before takeover.");
	const tag = task.status === "open" ? "" : ` #${task.status}`;
	const proposal = plan(
		fleet.own,
		{ action: "add", text: task.label + tag, copy: task },
		sourceNote(root),
	);
	return {
		...proposal,
		summary: `Copy ${label(item)} to ${fleet.host}\n${proposal.summary}`,
		apply() {
			if (aggregate(local).revision !== revision)
				throw Error("Roaming changed. Review again.");
			commit(fleet.own, proposal.next);
			return readMap(local);
		},
	};
}

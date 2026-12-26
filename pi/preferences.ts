// Purpose: Resolve trusted Pi preferences and keep remembered paths local to each working directory.
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { homedir, hostname } from "node:os";
import {
	basename,
	dirname,
	isAbsolute,
	join,
	relative,
	resolve,
	sep,
} from "node:path";
import { clean, type Filter, filters } from "./document.ts";

export function expandPath(cwd: string, path: string, home = homedir()) {
	return path.startsWith("~/") ? join(home, path.slice(2)) : resolve(cwd, path);
}

function object(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

export const hostName = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/;
function git(root: string, ...args: string[]) {
	try {
		return execFileSync("git", args, {
			cwd: root,
			timeout: 1500,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		}).trim();
	} catch {
		return "";
	}
}
// Origin names match across checkout paths and worktrees. Lowercase suits case-insensitive Android storage.
export function repoName(cwd: string) {
	if (!existsSync(cwd)) return undefined;
	const root = projectRoot(cwd);
	if (!existsSync(join(root, ".git"))) return undefined;
	const origin = git(root, "config", "--get", "remote.origin.url")
		.replace(/\/+$/, "")
		.replace(/\.git$/i, "")
		.split(/[/:]/)
		.pop();
	const common = git(
		root,
		"rev-parse",
		"--path-format=absolute",
		"--git-common-dir",
	);
	const local = basename(basename(common) === ".git" ? dirname(common) : root);
	const safe = (name = "") =>
		name
			.toLowerCase()
			.replace(/[^a-z0-9._-]+/g, "-")
			.replace(/^[._-]+|[._-]+$/g, "")
			.slice(0, 100);
	return safe(origin) || safe(local) || undefined;
}
export function preferences(
	settings: unknown,
	cwd: string,
	home = homedir(),
	termux = process.platform === "android" ||
		!!process.env.TERMUX_VERSION ||
		!!process.env.PREFIX?.includes("/com.termux/"),
) {
	const config = object(settings) ? settings.mindMap : undefined;
	if (config !== undefined && !object(config))
		throw Error("Expected a mindMap settings object.");
	const prefs = config ?? {};
	const projects = prefs.projects ?? {};
	const roaming = prefs.roaming ?? {};
	if (!object(roaming)) throw Error("Expected a mindMap.roaming mapping.");
	if (!object(projects)) throw Error("Expected a mindMap.projects mapping.");
	function path(value: unknown, base: string) {
		if (object(value))
			value = termux ? (value.termux ?? value.default) : value.default;
		if (typeof value !== "string" || !value.trim())
			throw Error("Invalid mindMap path for this device.");
		return expandPath(base, value, home);
	}
	let root = "";
	let mapped: unknown;
	let fleet = false;
	for (const [key, value] of Object.entries({ ...projects, ...roaming })) {
		const dir = expandPath(cwd, key, home);
		if (
			(dir.length > root.length ||
				(dir === root && !fleet && Object.hasOwn(roaming, key))) &&
			(cwd === dir || cwd.startsWith(dir + sep))
		) {
			root = dir;
			mapped = value;
			fleet = Object.hasOwn(roaming, key);
		}
	}
	function hostFile(value: unknown, base: string, folder = "") {
		if (!object(value)) throw Error("Expected roaming tracker directories.");
		const host = termux ? value.termuxHost : (value.host ?? hostname());
		if (typeof host !== "string" || !hostName.test(host))
			throw Error("Use a unique roaming host name. Set termuxHost on Android.");
		return join(path(value, base), folder, `${host}.md`);
	}
	let local: string | undefined;
	if (prefs.path === undefined) {
		if (fleet) local = hostFile(mapped, root);
		else if (!root && prefs.roamingBase !== undefined) {
			const repo = repoName(cwd);
			if (repo) local = hostFile(prefs.roamingBase, cwd, repo);
		}
	}
	const configured =
		local ??
		(prefs.path !== undefined
			? path(prefs.path, cwd)
			: root
				? path(mapped, root)
				: undefined);
	const filter = prefs.defaultFilter ?? "all";
	if (!filters.some((f) => f === filter))
		throw Error("Invalid mindMap.defaultFilter.");
	const agentWrites = prefs.agentWrites ?? "direct";
	if (agentWrites !== "direct" && agentWrites !== "review")
		throw Error("Expected mindMap.agentWrites direct or review.");
	return {
		agentWrites,
		autoTrack: prefs.autoTrack !== false,
		configured,
		roaming: local,
		fallback: path(prefs.defaultPath ?? "./todo.md", cwd),
		rememberPath: prefs.rememberPath === true,
		showProgress: prefs.showProgress !== false,
		nerdFont: prefs.nerdFont === true,
		filter: filter as Filter,
	};
}

export function projectRoot(cwd: string) {
	const base = realpathSync(cwd);
	for (let dir = base; ; dir = dirname(dir)) {
		if (existsSync(join(dir, ".git"))) return dir;
		if (dirname(dir) === dir) return base;
	}
}
export function inside(root: string, path: string) {
	const rel = relative(root, path);
	return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`);
}
export function trackerPath(root: string, path: string) {
	const file = resolve(root, path);
	if (
		!path.trim() ||
		clean(file) !== file ||
		!file.toLowerCase().endsWith(".md") ||
		!inside(root, file) ||
		relative(root, file).split(sep).includes(".git") ||
		file === join(root, "mind-map.md") ||
		realpathSync(dirname(file)) !== dirname(file)
	)
		throw Error(
			"Choose a project Markdown tracker in an existing directory without symlinks.",
		);
	return file;
}
// Separate files avoid read-modify-write races between Pi processes in different projects.
export function pathMemory(cwd: string, scope: "project" | "cwd" = "cwd") {
	const root = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
	const key = createHash("sha256").update(resolve(cwd)).digest("hex");
	const file = join(
		root,
		"pi",
		"mind-map",
		scope === "project" ? `project-${key}` : key,
	);
	return {
		read() {
			try {
				return readFileSync(file, "utf8");
			} catch (e) {
				if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
				return undefined;
			}
		},
		write(path: string) {
			mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
			const temp = `${file}.${randomUUID()}`;
			try {
				writeFileSync(temp, path, { mode: 0o600, flag: "wx" });
				renameSync(temp, file);
			} finally {
				rmSync(temp, { force: true });
			}
		},
		clear() {
			rmSync(file, { force: true });
		},
	};
}

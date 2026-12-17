// Purpose: Resolve trusted Pi preferences and keep remembered paths local to each working directory.
import { createHash, randomUUID } from "node:crypto";
import {
	mkdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { type Filter, filters } from "./document.ts";

export function expandPath(cwd: string, path: string, home = homedir()) {
	return path.startsWith("~/") ? join(home, path.slice(2)) : resolve(cwd, path);
}

function object(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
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
	for (const [key, value] of Object.entries(projects)) {
		const dir = expandPath(cwd, key, home);
		if (
			dir.length > root.length &&
			(cwd === dir || cwd.startsWith(dir + sep))
		) {
			root = dir;
			mapped = value;
		}
	}
	const configured =
		prefs.path !== undefined
			? path(prefs.path, cwd)
			: root
				? path(mapped, root)
				: undefined;
	const filter = prefs.defaultFilter ?? "all";
	if (!filters.some((f) => f === filter))
		throw Error("Invalid mindMap.defaultFilter.");
	return {
		configured,
		fallback: path(prefs.defaultPath ?? "./todo.md", cwd),
		rememberPath: prefs.rememberPath === true,
		showProgress: prefs.showProgress !== false,
		nerdFont: prefs.nerdFont === true,
		filter: filter as Filter,
	};
}

// Separate files avoid read-modify-write races between Pi processes in different projects.
export function pathMemory(cwd: string) {
	const root = process.env.XDG_STATE_HOME || join(homedir(), ".local", "state");
	const key = createHash("sha256").update(resolve(cwd)).digest("hex");
	const file = join(root, "pi", "mind-map", key);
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

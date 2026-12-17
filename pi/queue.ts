// Purpose: Save ordered tracker selections on the active Pi session branch.
import { createHash } from "node:crypto";
import type {
	ExtensionAPI,
	ExtensionContext,
} from "@earendil-works/pi-coding-agent";
import { type Row, type Snapshot, validId } from "./document.ts";

const entryType = "mind-map-queue";
export function taskTitle(row: Row) {
	return row.status === "done"
		? row.label.replace(/\s+#(?:now|next|idea)$/u, "")
		: row.label;
}
function byTitle(row: Row) {
	return JSON.stringify([...row.path, taskTitle(row)]);
}
export function taskKey(row: Row) {
	return row.id && validId.test(row.id) ? `id:${row.id}` : byTitle(row);
}
function fingerprint(value: string) {
	return createHash("sha256").update(value).digest("hex");
}
function key(row: Row) {
	return fingerprint(taskKey(row));
}
function index(doc: Snapshot) {
	const tasks = new Map<string, Row | null>();
	function add(id: string, row: Row | null) {
		tasks.set(id, tasks.has(id) ? null : row);
	}
	for (const row of doc.rows) {
		if (row.status !== "group") add(key(row), row);
	}
	// Saved queues predating Ids still use title hashes. Never redirect an Id to a namesake.
	for (const row of doc.rows) {
		if (row.status === "group" || !row.id || !validId.test(row.id)) continue;
		add(fingerprint(byTitle(row)), tasks.get(key(row)) ?? null);
	}
	return tasks;
}
export type Queue = { open: Row[]; done: number; missing: number; last?: Row };
export class SessionQueue {
	private trackers = new Map<string, string[]>();
	restore(ctx: ExtensionContext) {
		this.trackers.clear();
		for (const entry of ctx.sessionManager?.getBranch?.() ?? []) {
			if (entry.type !== "custom" || entry.customType !== entryType) continue;
			const data = entry.data as
				| { tracker?: unknown; keys?: unknown }
				| undefined;
			if (
				typeof data?.tracker !== "string" ||
				!Array.isArray(data.keys) ||
				!data.keys.every(
					(k) => typeof k === "string" && /^[a-f0-9]{64}$/.test(k),
				)
			)
				continue;
			if (data.keys.length)
				this.trackers.set(data.tracker, [...new Set<string>(data.keys)]);
			else this.trackers.delete(data.tracker);
		}
	}
	replace(pi: ExtensionAPI, doc: Snapshot, lines?: number[]) {
		if (!Array.isArray(lines) || new Set(lines).size !== lines.length)
			throw Error(
				"Supply distinct open task lines in pursuit order, or [] to clear.",
			);
		const byLine = new Map(doc.rows.map((r) => [r.line, r]));
		const tasks = index(doc);
		const keys = lines.map((line) => {
			const row = byLine.get(line);
			if (!row || row.status === "group" || row.status === "done")
				throw Error(`Line ${line} is not an open task. List again.`);
			const id = key(row);
			if (!tasks.get(id))
				throw Error(
					`Ambiguous task at line ${line}. Use unique Ids or distinct titles within a heading.`,
				);
			return id;
		});
		const tracker = fingerprint(doc.file);
		pi.appendEntry(entryType, { tracker, keys });
		if (keys.length) this.trackers.set(tracker, keys);
		else this.trackers.delete(tracker);
		return this.resolve(doc);
	}
	resolve(doc?: Snapshot, last?: Row): Queue | undefined {
		if (!doc) return;
		const keys = this.trackers.get(fingerprint(doc.file));
		if (!keys) return;
		const tasks = index(doc);
		const result: Queue = { open: [], done: 0, missing: 0 };
		for (const id of keys) {
			const row = tasks.get(id);
			if (!row) result.missing++;
			else if (row.status === "done") {
				result.done++;
				if (row === last) result.last = row;
			} else result.open.push(row);
		}
		return result;
	}
}

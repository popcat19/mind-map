// Purpose: Lay out the task tree, inspector and shortcuts using terminal cell measurements.
import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	truncateToWidth,
	visibleWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { cap, type Hint, type Ink } from "./controls.ts";
import { clean, filters, matches, type Row } from "./document.ts";
import type { Manager } from "./manager.ts";
import { mapInk } from "./palette.ts";

const symbols = {
	now: "●",
	next: "→",
	idea: "◇",
	done: "✓",
	open: "○",
} as const;
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function fit(s: string, width: number) {
	const text = truncateToWidth(s, width);
	return text + " ".repeat(Math.max(0, width - visibleWidth(text)));
}
function mark(ink: Ink, r: Row) {
	if (r.status === "group") return "";
	return ink(r.status === "open" ? "body" : r.status, symbols[r.status]);
}
function treeLabel(
	m: Manager,
	r: Row,
	ink: Ink,
	width: number,
	pinned: number | undefined,
	blocked: boolean,
) {
	const active = r === m.selected,
		focus = active && !m.detail && !blocked;
	const folded = r.status === "group" && m.folded.has(r.line);
	const glyph = r.status === "group" ? (folded ? "▸" : "▾") : symbols[r.status];
	const role =
		r.status === "group" ? (r.parents.length ? "group" : "heading") : "body";
	const count = m.counts.get(r.line) ?? 0;
	const badge = folded
		? width < 30
			? ` [${count}]`
			: `  [${count} hidden]`
		: "";
	const tag =
		r.status !== m.filter && ["now", "next", "idea"].includes(r.status)
			? ` #${r.status}`
			: "";
	const guide = m.guides(r);
	const name = badge
		? truncateToWidth(
				r.label,
				Math.max(1, width - visibleWidth(guide + badge) - 4),
			)
		: r.label;
	if (active) {
		const prefix = (focus ? "›" : " ") + (r.line === pinned ? "◆" : " ");
		return ink(
			"heading",
			fit(`${prefix}${guide}${glyph} ${name}${tag}${badge}`, width),
			focus ? "focus" : true,
		);
	}
	return (
		(r.line === pinned ? ink("pin", " ◆") : "  ") +
		ink("edge", guide) +
		(r.status === "group" ? ink(role, glyph) : mark(ink, r)) +
		ink(role, ` ${name}`) +
		(badge ? ink("key", badge) : "") +
		(tag ? ink("detail", tag) : "")
	);
}
function helpLines(ink: Ink, file: string) {
	const hint = (keys: string[], label: string) =>
		`${keys.map((k) => ink("heading", cap(k), "surface")).join(" ")}  ${label}`;
	return [
		ink("heading", "Browse"),
		hint(["↑", "↓", "k", "j"], "Move between rows"),
		hint(["Enter", "→", "l"], "Expand, descend or open task actions"),
		hint(["Esc"], "Return or clear search"),
		hint(["←", "h"], "Fold or go to parent"),
		hint(["Space"], "Fold group or review checkbox"),
		"",
		ink("heading", "Task actions"),
		hint(["↑", "↓"], "Choose action"),
		hint(["Enter"], "Use action"),
		hint(["PgUp", "PgDn"], "Scroll text"),
		hint(["p"], "Pin or unpin and return to chat"),
		hint(["a"], "Add below selection"),
		"",
		ink("heading", "Map"),
		hint(["f", "F"], "Next or previous filter"),
		hint(["/"], "Search"),
		hint(["r"], "Reload file"),
		hint(["q"], "Return to chat"),
		"● Now  → Next  ◇ Idea  ○ Open  ✓ Done",
		"◆ Pinned  ▸ Folded  ▾ Expanded",
		`File: ${clean(file)}`,
	];
}

function footer(
	m: Manager,
	ink: Ink,
	width: number,
	height: number,
	pinned: number | undefined,
	scroll: boolean,
) {
	const row = m.selected;
	const nav: Hint[] = [
		["k", "Up"],
		["j", "Down"],
	];
	const primary: Hint[] = m.help
		? [["Esc", "Back"], ...nav]
		: m.detail
			? [
					[
						"Enter",
						m.actionIndex === 1 && row?.line === pinned
							? "Unpin"
							: m.options[m.actionIndex].label.split(" ")[0],
					],
					["Esc", "Back"],
					...nav,
					...(scroll
						? ([
								["PgUp", "Page up"],
								["PgDn", "Page down"],
							] as Hint[])
						: []),
				]
			: [
					["Enter", m.enterLabel],
					["Esc", m.backLabel],
					[
						"Space",
						row?.status === "group"
							? m.folded.has(row.line)
								? "Expand"
								: "Fold"
							: row
								? "Review"
								: "",
					],
					[
						"p",
						row && row.status !== "group"
							? pinned === row.line
								? "Unpin"
								: "Pin"
							: "",
					],
					["a", "Add"],
					...nav,
				];
	const common: Hint[] = m.help
		? [
				["?", "Back"],
				["q", "Quit"],
			]
		: [
				["?", "Keys"],
				["q", "Quit"],
				["f", "Filter"],
				["/", "Find"],
				["r", "Reload"],
				["F", "Previous filter"],
			];
	const hints = (list: Hint[], y: number) =>
		m.controls.hints(ink, list, 0, y, width, width >= 110 ? 3 : 1);
	if (height < 11) return [hints([...primary, ...common], height - 1)];
	return [hints(primary, height - 2), hints(common, height - 1)];
}

export function renderMap(
	m: Manager,
	width: number,
	height: number,
	theme: Theme,
	pinned?: number,
	blocked = false,
) {
	const ink = mapInk(theme),
		row = m.selected,
		controls = m.controls;
	controls.reset(width, height);
	const split = width >= 72 && !m.help;
	const frame = width >= 32 && height >= 11;
	const roomy = height >= 22;
	const margin = frame ? (width >= 150 ? 3 : 2) : 0;
	const inner = width - margin * 2;
	const left = split ? Math.floor((inner - 3) * 0.53) : inner;
	const right = split ? inner - left - 3 : inner;
	const detailX = split ? margin + left + 3 : margin;
	m.detailStart = split ? detailX - 1 : m.detail ? 0 : Infinity;
	const side = frame ? ink("edge", "│") + " ".repeat(margin - 1) : "";
	const end = frame ? " ".repeat(margin - 1) + ink("edge", "│") : "";
	const columns = (a: string, b: string) =>
		side +
		fit(a, left) +
		(split ? ink("edge", " │ ") + fit(b, right) : "") +
		end;
	const lines: string[] = [];
	const total = m.matching.length;
	const tasks = m.doc.rows.filter((r) => r.status !== "group");
	const complete = tasks.filter((r) => r.status === "done").length;
	const summary =
		ink("heading", `Filter: ${title(m.filter)}`) +
		ink("body", ` · ${total} ${total === 1 ? "task" : "tasks"}`);
	const overall = ink("body", `Overall: ${complete}/${tasks.length} done`);
	if (height >= 8) {
		const name = ink("heading", `${m.nerdFont ? "󰓎 " : ""}Map: ${m.doc.title}`);
		const file = ink("detail", `File: ${clean(m.doc.file)}`);
		lines.push(
			visibleWidth(name + file) + 4 <= width
				? fit(name, width - visibleWidth(file)) + file
				: truncateToWidth(name, width),
		);
	}
	const free = width - visibleWidth(summary + overall) - 5;
	if (free >= -2) {
		const size = free >= 10 ? Math.min(free, Math.ceil(width / 5)) : 0;
		const done = Math.round((size * complete) / Math.max(1, tasks.length));
		lines.push(
			`${summary}   ${overall}${size ? `  ${ink("done", "━".repeat(done))}${ink("edge", "─".repeat(size - done))}` : ""}`,
		);
	} else {
		lines.push(truncateToWidth(summary, width));
		if (height >= 7) lines.push(truncateToWidth(overall, width));
	}
	if (!m.help && width >= 88 && height >= 16) {
		const tabs = filters.map((filter) => ({
			filter,
			text: ` ${m.filter === filter ? "• " : ""}${title(filter)} ${tasks.filter((t) => matches(t, filter, m.query)).length} `,
		}));
		const used = tabs.reduce((n, t) => n + visibleWidth(t.text) + 1, 0) - 1;
		if (used <= width) {
			let strip = "";
			for (const { filter, text } of tabs) {
				if (strip) strip += " ";
				controls.add(visibleWidth(strip), lines.length, visibleWidth(text), {
					filter,
				});
				strip += ink(
					filter === m.filter ? "heading" : "body",
					text,
					filter === m.filter,
				);
			}
			lines.push(strip);
		}
	}
	if (m.query && height >= 7)
		lines.push(truncateToWidth(ink("body", `Search: ${m.query}`), width));
	if (roomy) lines.push("");
	const treeTitle = m.help
		? "Keys"
		: `Task tree${m.rows.length ? `  ${m.cursor + 1}/${m.rows.length}` : ""}`;
	const panel =
		row?.status === "group"
			? "Group details"
			: row
				? "Task details"
				: "Details";
	const heading = (text: string, focus: boolean, icon: string) =>
		ink(
			"heading",
			`${focus && !blocked ? "› " : ""}${m.nerdFont ? `${icon} ` : ""}${text}`,
		);
	const firstTitle =
		m.detail && !split && !m.help
			? heading(panel, true, "󰈙")
			: heading(treeTitle, !m.detail || m.help, "󰙅");
	const secondTitle = heading(panel, m.detail, "󰈙");
	if (frame) {
		const section = (text: string, w: number) => {
			const label = truncateToWidth(text, w - 5);
			return (
				ink("edge", "─╴ ") +
				label +
				ink("edge", ` ╶${"─".repeat(Math.max(0, w - visibleWidth(label) - 5))}`)
			);
		};
		lines.push(
			ink("edge", "╭") +
				section(firstTitle, split ? left + margin : width - 2) +
				(split ? ink("edge", "┬") + section(secondTitle, right + margin) : "") +
				ink("edge", "╮"),
		);
	} else if (height >= 5) lines.push(columns(firstTitle, secondTitle));
	const hasStatus = height >= 13;
	const h = Math.max(
		1,
		height -
			lines.length -
			Number(frame) -
			(height >= 11 ? 2 : 1) -
			Number(hasStatus),
	);
	const gap = roomy && m.rows.length * 2 <= h ? 2 : 1;
	const visible = Math.ceil(h / gap);
	const start = Math.min(
		Math.max(0, m.rows.length - visible),
		Math.max(0, m.cursor - Math.floor(visible / 2)),
	);
	const detail: string[] = [];
	const actions = m.options.map((o) => ({
		...o,
		label: o.action === "pin" && pinned === row?.line ? "Unpin" : o.label,
	}));
	if (m.help) detail.push(...helpLines(ink, m.doc.file));
	else if (row) {
		if (row.path.length) detail.push(ink("group", row.path.join(" › ")));
		detail.push(ink("heading", row.label));
		if (row.status === "group") {
			const group = m.matching.filter((t) => t.parents.includes(row.line));
			detail.push(
				ink(
					"body",
					`${m.folded.has(row.line) ? "Folded" : "Expanded"} · ${group.filter((t) => t.status === "done").length}/${group.length} done in view`,
				),
			);
			if (group.length) detail.push("", ink("detail", "In this group"));
			for (const t of group.slice(0, h))
				detail.push(mark(ink, t) + ink("body", ` ${t.label}`));
		} else {
			detail.push(
				mark(ink, row) +
					ink("body", ` Status: ${title(row.status)} · Line ${row.line}`) +
					(row.line === pinned ? ink("pin", "  ◆ Pinned") : ""),
			);
			if (roomy) detail.push("");
			if (h >= 8) detail.push(ink("detail", "Actions"));
		}
	} else detail.push("No matching tasks.");
	const body = detail.flatMap((s) => wrapTextWithAnsi(s, right));
	const showActions =
		!m.help && row && row.status !== "group" && (split || m.detail);
	const step = roomy && h >= body.length + 5 ? 2 : 1;
	const n = showActions ? Math.min(3, Math.max(0, h - (m.detail ? 0 : 3))) : 0;
	const bodyHeight = h - (n ? (n - 1) * step + 1 : 0);
	m.offset = Math.min(m.offset, Math.max(0, body.length - bodyHeight));
	const preview = body.slice(m.offset, m.offset + bodyHeight);
	const first = m.detail ? Math.max(0, m.actionIndex - n + 1) : 0;
	for (let i = first; i < first + n; i++) {
		const o = actions[i],
			active = m.detail && i === m.actionIndex && !blocked;
		if (i > first && step === 2) preview.push("");
		const w = Math.min(right, Math.max(32, Math.floor(right * 0.7)));
		const key = cap(o.key),
			label =
				visibleWidth(`${key} ${o.label}`) + 3 > w
					? o.label.split(" ")[0]
					: o.label;
		const line = fit(`${active ? "› " : "  "}${key} ${label}`, w);
		controls.add(detailX, lines.length + preview.length, w, {
			key: o.key === "Space" ? " " : o.key,
		});
		preview.push(
			ink(active ? "heading" : "body", line, active ? "focus" : "surface"),
		);
	}
	for (let i = 0; i < h; i++) {
		if (m.help || (m.detail && !split)) {
			lines.push(columns(preview[i] ?? "", ""));
			continue;
		}
		const index = start + Math.floor(i / gap),
			r = i % gap === 0 ? m.rows[index] : undefined;
		let label = "";
		if (r) {
			controls.add(margin, lines.length, left, { row: index });
			label = treeLabel(m, r, ink, left, pinned, blocked);
		} else if (!m.rows.length && !i) label = "No matches";
		lines.push(columns(label, preview[i] ?? ""));
	}
	if (frame)
		lines.push(
			ink(
				"edge",
				`╰${split ? `${"─".repeat(left + margin)}┴${"─".repeat(right + margin)}` : "─".repeat(width - 2)}╯`,
			),
		);
	if (hasStatus) {
		const note = m.help
			? "Keyboard shortcuts"
			: m.detail
				? "Choose an action"
				: m.rows.length
					? `Row ${m.cursor + 1} of ${m.rows.length}`
					: "No matches";
		lines.push(
			blocked
				? ""
				: truncateToWidth(
						m.feedback
							? ink("done", `  ${m.feedback}`)
							: ink("detail", `  ${note}`),
						width,
					),
		);
	}
	lines.push(
		...footer(m, ink, width, height, pinned, body.length > bodyHeight),
	);
	if (!hasStatus && m.feedback && !blocked && height >= 11) {
		controls.clearRow(height - 1);
		lines[height - 1] = truncateToWidth(ink("done", m.feedback), width);
	}
	return lines.slice(0, height);
}

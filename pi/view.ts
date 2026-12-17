// Purpose: Lay out the task tree, inspector and shortcuts using terminal cell measurements.
import type { Theme } from "@earendil-works/pi-coding-agent";
import {
	truncateToWidth,
	visibleWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { cap, filterBindings, type Hint, type Ink } from "./controls.ts";
import { clean, matches, type Row } from "./document.ts";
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
function band(ink: Ink, label: string, width: number) {
	return ink("heading", fit(label, width), "band");
}
function gutter(line: number, digits: number) {
	return `${String(line).padStart(digits)} `;
}
function stripe(ink: Ink, text: string, width: number, index: number) {
	return index % 2 ? ink("body", fit(text, width), "stripe") : text;
}
function treeLabel(
	m: Manager,
	r: Row,
	ink: Ink,
	width: number,
	digits: number,
	index: number,
	pinned: number | undefined,
	blocked: boolean,
) {
	const number = gutter(r.line, digits);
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
				Math.max(1, width - number.length - visibleWidth(guide + badge) - 4),
			)
		: r.label;
	if (active) {
		const prefix = (focus ? "›" : " ") + (r.line === pinned ? "◆" : " ");
		return ink(
			"heading",
			fit(`${number}${prefix}${guide}${glyph} ${name}${tag}${badge}`, width),
			focus ? "focus" : true,
		);
	}
	if (r.status === "group" && !r.parents.length)
		return band(ink, `${number}  ${glyph} ${name}${badge}`, width);
	const text =
		ink("edge", number) +
		(r.line === pinned ? ink("pin", " ◆") : "  ") +
		ink("edge", guide) +
		(r.status === "group" ? ink(role, glyph) : mark(ink, r)) +
		ink(role, ` ${name}`) +
		(badge ? ink("key", badge) : "") +
		(tag ? ink("detail", tag) : "");
	return stripe(ink, text, width, index);
}
function helpLines(ink: Ink, file: string) {
	const hint = (keys: string[], label: string) =>
		`${keys.map((k) => cap(ink, k)).join(" ")}${label}`;
	return [
		ink("heading", "Browse"),
		hint(["↑", "↓", "k", "j"], "Move between rows"),
		hint(["Enter", "→", "l"], "Expand, descend or open task actions"),
		hint(["Esc"], "Return or clear search"),
		hint(["←", "h"], "Fold or go to parent"),
		hint(["Space"], "Fold group or review checkbox"),
		ink("heading", "Task actions"),
		hint(["↑", "↓"], "Choose action"),
		hint(["Enter"], "Use action"),
		hint(["PgUp", "PgDn"], "Scroll text"),
		hint(["p"], "Pin or unpin and return to chat"),
		hint(["a"], "Add below selection"),
		ink("heading", "Filters"),
		hint(["Tab", "f"], "Next filter"),
		hint(["Shift+Tab", "F"], "Previous filter"),
		...filterBindings.map(({ filter, key }) => hint([key], title(filter))),
		ink("heading", "Map"),
		hint(["/"], "Search"),
		hint(["r"], "Reload file"),
		hint(["?"], "Show or hide shortcuts"),
		hint(["q"], "Return to chat"),
		"● Now  → Next  ◇ Idea  ○ Open  ✓ Done",
		"◆ Pinned  ▸ Folded  ▾ Expanded",
		`File: ${clean(file)}`,
	];
}

function filterStrip(
	m: Manager,
	ink: Ink,
	tasks: Row[],
	width: number,
	y: number,
) {
	const tabs = filterBindings.map(({ filter, key }) => {
		const selected = filter === m.filter;
		const count = tasks.filter((t) => matches(t, filter, m.query)).length;
		const label = title(filter);
		const prefix =
			(selected ? ink("pin", "•") : "") + cap(ink, key, { selected });
		return { key, selected, prefix, label, count: ` ${count}` };
	});
	const used = tabs.reduce(
		(n, t) => n + visibleWidth(t.prefix + t.label),
		tabs.length - 1,
	);
	const counts =
		used + tabs.reduce((n, t) => n + visibleWidth(t.count), 0) <= width;
	let x = 0,
		strip = "";
	if (used <= width) {
		for (const { key, selected, prefix, label, count } of tabs) {
			if (x) {
				strip += " ";
				x++;
			}
			const text =
				prefix +
				ink(
					selected ? "heading" : "body",
					label + (counts ? count : ""),
					selected,
				);
			const size = visibleWidth(text);
			m.controls.add(x, y, size, { key });
			strip += text;
			x += size;
		}
	}
	const start = x ? x + 2 : 0;
	const cycle = m.controls.hints(
		ink,
		[
			["Tab", "Next filter"],
			["Shift+Tab", "Previous"],
		],
		start,
		y,
		width - start,
		1,
	);
	return cycle ? strip + " ".repeat(start - x) + cycle : strip;
}

export function barRows(width: number, height: number) {
	return width < 72 && height >= 9 ? 2 : 1;
}
function contextBar(
	m: Manager,
	ink: Ink,
	width: number,
	height: number,
	pinned: number | undefined,
	scroll: boolean,
) {
	const row = m.selected;
	const nav: Hint[] = [
		[
			"k",
			"Up",
			{ disabled: !m.help && (m.detail ? m.actionIndex === 0 : !row) },
		],
		[
			"j",
			"Down",
			{
				disabled:
					!m.help && (m.detail ? m.actionIndex === m.options.length - 1 : !row),
			},
		],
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
						{ primary: true },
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
					["Enter", m.enterLabel, { primary: true }],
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
						{ selected: !!row && pinned === row.line },
					],
					["a", "Add"],
					...nav,
				];
	const mode = m.help ? "HELP" : m.detail ? "ACTION" : "TREE";
	const split = barRows(width, height) === 2;
	const y = height - 1;
	const filter: Hint = ["f", "Filter"];
	const hints: Hint[] = m.help
		? [["q", "Quit"]]
		: [filter, ["/", "Find"], ["q", "Quit"]];
	const left = ink("heading", ` ${mode} `, true);
	const help: Hint = ["?", m.help ? "Back" : "Keys"];
	const helpWidth = visibleWidth(cap(ink, "?") + help[1]);
	const end = Math.max(0, width - helpWidth);
	const tail = m.controls.hints(ink, [help], end, y, width - end);
	const prefix = visibleWidth(left) + (m.feedback ? 14 : 0) <= end ? left : "";
	const x = visibleWidth(prefix);
	const space = end - x;
	const reserve = split
		? !m.help && space >= 26
			? visibleWidth(cap(ink, filter[0]) + filter[1])
			: 0
		: Math.min(32, Math.max(0, space - 14));
	const feedback = m.feedback
		? truncateToWidth(ink("done", ` ${m.feedback} `), space - reserve, "…")
		: "";
	const room = space - visibleWidth(feedback);
	const commands = m.controls.hints(
		ink,
		split ? hints : [...primary, ...hints],
		x,
		y,
		room,
		split ? 0 : 1,
	);
	const line =
		fit(prefix + commands, end - visibleWidth(feedback)) + feedback + tail;
	return split
		? [m.controls.hints(ink, primary, 0, y - 1, width, 1), line]
		: [line];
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
	if (!m.help && height >= 16 && width >= 24) {
		lines.push(
			blocked
				? ink("detail", "Filter shortcuts paused")
				: filterStrip(m, ink, tasks, width, lines.length),
		);
	}
	if (m.query && height >= 7)
		lines.push(truncateToWidth(ink("body", `Search: ${m.query}`), width));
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
	const rows = barRows(width, height);
	const h = Math.max(1, height - lines.length - Number(frame) - rows);
	const start = Math.min(
		Math.max(0, m.rows.length - h),
		Math.max(0, m.cursor - Math.floor(h / 2)),
	);
	const digits = String(m.doc.rows.at(-1)?.line ?? 1).length;
	const detail: string[] = [];
	const groupLines: string[] = [];
	const actions = m.options.map((o) => ({
		...o,
		label: o.action === "pin" && pinned === row?.line ? "Unpin" : o.label,
	}));
	if (m.help) detail.push(...helpLines(ink, m.doc.file));
	else if (row) {
		if (row.path.length) detail.push(ink("detail", row.path.join(" › ")));
		detail.push(ink("heading", row.label));
		if (row.status === "group") {
			const group = m.matching.filter((t) => t.parents.includes(row.line));
			detail.push(
				ink(
					"body",
					`${m.folded.has(row.line) ? "Folded" : "Expanded"} · ${group.filter((t) => t.status === "done").length}/${group.length} done in view`,
				),
			);
			if (group.length) detail.push(band(ink, " In this group", right));
			for (const [index, t] of group.entries()) {
				if (groupLines.length >= h) break;
				const prefix = `${ink("edge", gutter(t.line, digits))}${mark(ink, t)} `;
				const indent = visibleWidth(prefix);
				const wrapped = wrapTextWithAnsi(t.label, Math.max(1, right - indent));
				for (const [i, line] of wrapped.entries()) {
					const text = (i ? " ".repeat(indent) : prefix) + ink("body", line);
					groupLines.push(stripe(ink, text, right, index));
				}
			}
		} else {
			detail.push(
				mark(ink, row) +
					ink("body", ` Status: ${title(row.status)} · Line ${row.line}`) +
					(row.line === pinned ? ink("pin", "  ◆ Pinned") : ""),
			);
		}
	} else detail.push("No matching tasks.");
	const body = detail
		.flatMap((s) => wrapTextWithAnsi(s, right))
		.concat(groupLines);
	const showActions =
		!m.help && row && row.status !== "group" && (split || m.detail);
	const n = showActions ? Math.min(3, Math.max(0, h - (m.detail ? 0 : 3))) : 0;
	const actionHeading = n > 0 && h >= 8;
	const bodyHeight = h - n - Number(actionHeading);
	m.offset = Math.min(m.offset, Math.max(0, body.length - bodyHeight));
	const preview = body.slice(m.offset, m.offset + bodyHeight);
	if (actionHeading) preview.push(band(ink, " Actions", right));
	const first = m.detail ? Math.max(0, m.actionIndex - n + 1) : 0;
	for (let i = first; i < first + n; i++) {
		const o = actions[i],
			active = m.detail && i === m.actionIndex && !blocked;
		const role = active ? "heading" : "body";
		const key = cap(ink, o.key, {
			focused: active,
			selected: o.action === "pin" && row?.line === pinned,
			disabled: blocked,
		});
		const available = right - 1 - visibleWidth(key);
		const label =
			visibleWidth(o.label) > available ? o.label.split(" ")[0] : o.label;
		const line = truncateToWidth(
			ink(role, active ? "›" : " ") + key + ink(role, label),
			right,
		);
		controls.add(detailX, lines.length + preview.length, visibleWidth(line), {
			key: o.key === "Space" ? " " : o.key,
		});
		preview.push(line);
	}
	for (let i = 0; i < h; i++) {
		if (m.help || (m.detail && !split)) {
			lines.push(columns(preview[i] ?? "", ""));
			continue;
		}
		const index = start + i,
			r = m.rows[index];
		let label = "";
		if (r) {
			controls.add(margin, lines.length, left, { row: index });
			label = treeLabel(m, r, ink, left, digits, index, pinned, blocked);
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
	if (blocked) lines.push(...Array<string>(rows).fill(""));
	else
		lines.push(
			...contextBar(m, ink, width, height, pinned, body.length > bodyHeight),
		);
	return lines.slice(0, height);
}

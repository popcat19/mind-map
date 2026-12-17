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

const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function fit(s: string, width: number) {
	const text = truncateToWidth(s, width);
	return text + " ".repeat(Math.max(0, width - visibleWidth(text)));
}
function helpLines(ink: Ink, file: string, readOnly: boolean) {
	const hint = (keys: string[], label: string) =>
		`${keys.map((k) => cap(ink, k)).join(" ")}${label}`;
	return [
		ink("heading", "Browse"),
		hint(["↑", "↓", "k", "j"], "Move between rows"),
		hint(["Enter"], "Expand, descend or toggle task details"),
		hint(["Esc"], "Back, clear search, go to parent or quit"),
		hint(["Space"], readOnly ? "Fold group" : "Fold group or review checkbox"),
		ink("heading", "Task details"),
		hint(["o"], "Switch reading view and outline"),
		hint(["d"], "Show or hide the inspector"),
		hint(["PgUp", "PgDn"], "Scroll the inspector"),
		...(readOnly
			? []
			: [
					hint(["p"], "Pin or unpin and return to chat"),
					hint(["a"], "Add below selection"),
				]),
		ink("heading", "Filters"),
		hint(["→", "Tab", "f"], "Next filter"),
		hint(["←", "Shift+Tab", "F"], "Previous filter"),
		...filterBindings.map(({ filter, key }) => hint([key], title(filter))),
		ink("heading", "Map"),
		hint(["/"], "Search"),
		hint(["r"], "Reload file"),
		hint(["?"], "Show or hide shortcuts"),
		hint(["q"], "Return to chat"),
		"[ ] Open  [x] Done  #now  #next  #idea",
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
		const active = filter === m.filter;
		const count = tasks.filter((t) => matches(t, filter, m.query)).length;
		return { key, active, label: title(filter), count: ` ${count}` };
	});
	const badges = tabs.length * 5;
	const labels = tabs.reduce((n, t) => n + t.label.length + 1, badges);
	const full = tabs.reduce((n, t) => n + t.count.length, labels);
	const used = full <= width ? full : labels <= width ? labels : badges;
	const gap = used + tabs.length - 1 <= width ? " " : "";
	let strip = "";
	for (const { key, active, label, count } of tabs) {
		if (badges > width && !active) continue;
		if (strip) strip += gap;
		const name = labels <= width || badges > width ? ` ${label}` : "";
		const text = ` [${key}]${name}${full <= width ? count : ""} `;
		m.controls.add(visibleWidth(strip), y, visibleWidth(text), { key });
		strip += active ? ink("heading", text, "focus") : ink("body", text, true);
	}
	return strip;
}

export function barRows(width: number, height: number) {
	return width < 174 && height >= 9 ? 2 : 1;
}

type Island = [string, Hint[]];
function contextBar(
	m: Manager,
	ink: Ink,
	width: number,
	height: number,
	pinned: number | undefined,
	scroll: boolean,
) {
	const row = m.selected,
		task = row && row.status !== "group";
	const split = barRows(width, height) === 2;
	const edit: Hint[] = [];
	if (m.readOnly) edit.push(["Enter", m.enterLabel || "Details"]);
	else if (task)
		edit.push(
			["Space", "Review", { primary: true }],
			[
				"p",
				row.line === pinned ? "Unpin" : "Pin",
				{ selected: row.line === pinned },
			],
		);
	else if (row) {
		edit.push(["Enter", m.enterLabel, { primary: true }]);
		if (m.enterLabel === "Open") edit.push(["Space", "Fold"]);
	}
	if (!m.readOnly && m.enterLabel !== "Add task") edit.push(["a", "Add"]);
	const view: Hint[] = [
		["o", m.outline ? "Read" : "Outline"],
		["d", m.showPreview ? "Hide details" : "Details"],
	];
	if (m.hasRepo) view.push(["m", "Repo"]);
	const move: Hint[] = [
		["k", "Up", { disabled: m.help ? !m.offset : !m.cursor }],
		["j", "Down", { disabled: !m.help && m.cursor >= m.rows.length - 1 }],
	];
	if (scroll && !m.help) move.push(["PgUp", "Page up"], ["PgDn", "Page down"]);
	const primary: Island[] = m.help
		? [["Move", move]]
		: [
				[task ? "Task" : "Group", edit],
				["View", view],
				["Move", move],
			];
	const secondary: Island[] = m.help
		? []
		: [
				[
					"Filter",
					[
						["←", "Prev filter"],
						["→", "Next filter"],
						["/", "Find"],
					],
				],
			];
	secondary.push([
		"Map",
		m.help
			? [
					["Esc", "Back"],
					["q", "Quit"],
				]
			: [
					["r", "Reload"],
					["Esc", m.backLabel],
					...(m.backLabel !== "Quit" ? [["q", "Quit"] as Hint] : []),
				],
	]);
	const y = height - 1;
	const mode = ink(
		"heading",
		m.help ? " HELP " : m.outline ? " OUTLINE " : " READ ",
		true,
	);
	if (split && !m.help && width < 65) {
		secondary.unshift(["View", view]);
		primary.splice(1, 1);
	}
	const tailWidth = Math.min(width, 10);
	const end = width - tailWidth;
	const tail = m.controls.islands(
		ink,
		[["", [["?", m.help ? "Back" : "Keys"]]]],
		end,
		y,
		tailWidth,
	);
	const prefix = visibleWidth(mode) + (m.feedback ? 14 : 0) <= end ? mode : "";
	const space = end - visibleWidth(prefix);
	const feedback = m.feedback
		? truncateToWidth(
				ink("done", ` ${m.feedback} `),
				Math.max(
					0,
					space - (split ? 0 : Math.min(58, Math.max(0, space - 14))),
				),
				"…",
			)
		: "";
	const room = space - visibleWidth(feedback);
	const commands = m.controls.islands(
		ink,
		split ? secondary : [...primary, ...secondary],
		visibleWidth(prefix),
		y,
		room,
	);
	const line = prefix + fit(commands, room) + feedback + tail;
	return split
		? [m.controls.islands(ink, primary, 0, y - 1, width), line]
		: [line];
}
function item(
	m: Manager,
	r: Row,
	ink: Ink,
	width: number,
	digits: number,
	pinned: number | undefined,
	blocked: boolean,
) {
	const group = r.status === "group";
	const folded = group && m.folded.has(r.line);
	const badge = folded
		? width < 30
			? ` [${m.counts.get(r.line) ?? 0}]`
			: `  [${m.counts.get(r.line) ?? 0} hidden]`
		: "";
	const active = r === m.selected;
	const guide = m.outline ? m.guides(r) : "  ".repeat(r.parents.length);
	const number = String(r.line).padStart(digits);
	const prefix =
		number +
		" " +
		(active && !blocked ? "›" : " ") +
		(r.line === pinned ? "◆" : " ") +
		guide;
	const glyph = group
		? folded
			? "▸"
			: "▾"
		: r.status === "done"
			? "[x]"
			: "[ ]";
	const tag =
		r.status === "now" || r.status === "next" || r.status === "idea"
			? ` #${r.status}`
			: "";
	const indent = visibleWidth(prefix + glyph) + 1;
	const name = r.label + tag + badge;
	const parts = m.outline
		? [truncateToWidth(name, Math.max(1, width - indent))]
		: wrapTextWithAnsi(name, Math.max(1, width - indent));
	return parts.map((part, i) => {
		const lead = i ? " ".repeat(indent) : `${prefix + glyph} `;
		if (active)
			return ink(
				"heading",
				truncateToWidth(lead + part, width),
				blocked ? true : "focus",
			);
		const role = group
			? r.parents.length
				? "group"
				: "heading"
			: r.status === "done"
				? "edge"
				: "body";
		const mark =
			r.status === "group" ? role : r.status === "open" ? "edge" : r.status;
		const text = i ? lead : `${ink("edge", prefix) + ink(mark, glyph)} `;
		const suffix = tag && part.endsWith(tag) ? tag : "";
		const label = suffix ? part.slice(0, -suffix.length) : part;
		return truncateToWidth(
			text + ink(role, label) + (suffix ? ink(mark, suffix) : ""),
			width,
		);
	});
}
function checklist(
	m: Manager,
	ink: Ink,
	width: number,
	height: number,
	pinned: number | undefined,
	blocked: boolean,
) {
	if (!m.rows.length)
		return [{ text: truncateToWidth("No matches", width), index: -1 }];
	const digits = String(m.doc.rows.at(-1)?.line ?? 1).length;
	const draw = (index: number) => {
		const row = m.rows[index];
		const lines = item(m, row, ink, width, digits, pinned, blocked)
			.slice(0, height)
			.map((text) => ({ text, index }));
		if (!m.outline && index && row.status === "group")
			lines.unshift({ text: "", index: -1 });
		return lines;
	};
	const selected = draw(m.cursor);
	const before = [];
	for (let i = m.cursor - 1; i >= 0 && before.length < height; i--)
		before.unshift(...draw(i));
	const after = [];
	for (let i = m.cursor + 1; i < m.rows.length && after.length < height; i++)
		after.push(...draw(i));
	const content = [...before, ...selected, ...after];
	const start = Math.max(
		0,
		Math.min(
			content.length - height,
			before.length -
				Math.floor(Math.max(0, height - selected.length) / 2) +
				(selected[0].index < 0 && selected.length > height ? 1 : 0),
		),
	);
	return content.slice(start, start + height);
}
function inspector(m: Manager, ink: Ink, width: number, pinned?: number) {
	const row = m.selected;
	if (!row) return [];
	const lines: string[] = [];
	if (m.readOnly) {
		lines.push(ink("heading", row.label));
		if (row.progress) lines.push(ink("detail", `Progress: ${row.progress}`));
		if (row.source) lines.push(ink("detail", row.source));
		if (row.description) lines.push(ink("body", row.description));
		if (row.evidence) lines.push(ink("done", `Evidence: ${row.evidence}`));
		if (row.path.length) lines.push(ink("detail", row.path.join(" › ")));
		if (row.id) lines.push(ink("detail", `Id: ${row.id}`));
		return lines.flatMap((s) => wrapTextWithAnsi(s, width));
	}
	if (row.path.length) lines.push(ink("detail", row.path.join(" › ")));
	if (row.status === "group") {
		const group = m.matching.filter((t) => t.parents.includes(row.line));
		const done = group.filter((t) => t.status === "done").length;
		lines.push(
			ink("heading", row.label),
			"",
			ink("body", `${done}/${group.length} done in view`),
		);
		for (const status of ["now", "next", "idea", "open"] as const) {
			const count = group.filter((t) => t.status === status).length;
			if (count)
				lines.push(
					ink(
						status === "open" ? "body" : status,
						`${String(count).padStart(2)}  ${status === "open" ? "Untagged" : title(status)}`,
					),
				);
		}
		if (m.doc.file) lines.push("", ink("detail", clean(m.doc.file)));
	} else {
		lines.push(
			"",
			ink("heading", row.label),
			"",
			ink("body", `Status: ${title(row.status)} · Line ${row.line}`) +
				(row.line === pinned ? ink("pin", "  ◆ Pinned") : ""),
		);
		if (row.source) lines.push("", ink("detail", row.source));
		if (row.description) lines.push("", ink("body", row.description));
		if (row.progress)
			lines.push("", ink("detail", `Progress: ${row.progress}`));
		if (row.evidence) lines.push("", ink("done", `Evidence: ${row.evidence}`));
	}
	return lines.flatMap((s) => wrapTextWithAnsi(s, width));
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
		controls = m.controls;
	controls.reset(width, height);
	m.wide = width >= 100;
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
	const together = visibleWidth(summary + overall) + 3 <= width;
	if (!together) lines.push(truncateToWidth(summary, width));
	if (together || height >= 7) {
		const free =
			width -
			visibleWidth(overall) -
			(together ? visibleWidth(summary) + 3 : 0) -
			2;
		const size = free >= 10 ? Math.min(free, 30, Math.ceil(width / 5)) : 0;
		const done = Math.round((size * complete) / Math.max(1, tasks.length));
		const progress =
			truncateToWidth(overall, width) +
			(size
				? `  ${ink("done", "━".repeat(done))}${ink("edge", "─".repeat(size - done))}`
				: "");
		lines.push(
			fit(together ? summary : "", width - visibleWidth(progress)) + progress,
		);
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

	const rows = barRows(width, height);
	const preview = m.showPreview && !m.help && !!m.selected;
	const split = preview && m.wide;
	const left = split
		? Math.min(96, Math.floor(width * 0.62))
		: Math.min(width, 108);
	const right = split ? Math.min(64, width - left - 3) : width;
	const panel =
		m.selected?.status === "group" ? "Group details" : "Task details";
	const label = m.help
		? "Keys"
		: `${m.nerdFont ? "󰙅 " : ""}${m.outline ? "Outline" : "Checklist"}  ${m.rows.length ? m.cursor + 1 : 0}/${m.rows.length}`;
	const columns = (a: string, b: string) =>
		split ? fit(a, left) + ink("edge", " │ ") + b : a;
	if (height >= 6)
		lines.push(
			columns(
				ink("heading", truncateToWidth(label, left), "band"),
				ink("heading", panel, "band"),
			),
		);
	const room = Math.max(1, height - lines.length - rows);
	const below =
		preview && !split && room >= 5 ? Math.min(9, Math.floor(room / 2)) : 0;
	const h = room - below;
	m.detailStart = split ? left + 1 : Infinity;
	m.previewTop = below ? lines.length + h : Infinity;
	const body = m.help
		? helpLines(ink, m.doc.file, !!m.readOnly).flatMap((s) =>
				wrapTextWithAnsi(s, width),
			)
		: split || below
			? inspector(m, ink, right, pinned)
			: [];
	const size = below ? below - 1 : h;
	m.offset = Math.min(m.offset, Math.max(0, body.length - size));
	const detail = body.slice(m.offset, m.offset + size);
	const list = m.help ? [] : checklist(m, ink, left, h, pinned, blocked);
	for (let i = 0; i < h; i++) {
		const item = list[i];
		if (item && item.index >= 0 && !blocked)
			controls.add(0, lines.length, left, { row: item.index });
		lines.push(
			m.help ? (detail[i] ?? "") : columns(item?.text ?? "", detail[i] ?? ""),
		);
	}
	if (below) {
		lines.push(ink("heading", truncateToWidth(panel, width), "band"));
		for (let i = 0; i < size; i++) lines.push(detail[i] ?? "");
	}
	if (blocked) lines.push(...Array<string>(rows).fill(""));
	else
		lines.push(
			...contextBar(m, ink, width, height, pinned, body.length > size),
		);
	return lines.slice(0, height);
}

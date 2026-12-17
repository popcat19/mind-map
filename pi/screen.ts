// Purpose: Keep map navigation, prompts and reviewed edits in one terminal viewport.
import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import {
	Input,
	matchesKey,
	type TUI,
	TuiAltScreen,
	type TuiMouseEvent,
	truncateToWidth,
	visibleWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { Controls, cap, type Hint } from "./controls.ts";
import { clean, commit, plan, readMap, type Snapshot } from "./document.ts";
import type { Manager } from "./manager.ts";
import { mapInk } from "./palette.ts";
import type { RepoMap } from "./repo.ts";
import { RepoView } from "./repo-view.ts";
import { barRows } from "./view.ts";

type Exit = "pin" | "close";
export class MapScreen {
	private repo?: RepoView;
	private loadRepo?: () => RepoMap | undefined;
	private hasTracker: boolean;
	private input?: Input;
	private pressed?: string;
	private controls = new Controls();
	private proposed?: ReturnType<typeof plan>;
	private offset = 0;
	private warning = "";
	private approve = false;
	private reviewHidden = false;
	private manager: Manager;
	private theme: Theme;
	private pin: () => number | undefined;
	private sync: (doc: Snapshot) => void;
	private finish: (action: Exit) => void;
	constructor(
		manager: Manager,
		theme: Theme,
		pin: () => number | undefined,
		sync: (doc: Snapshot) => void,
		finish: (action: Exit) => void,
		browser?: Browser,
	) {
		this.hasTracker = browser?.hasTracker ?? true;
		if (browser) {
			this.repo = new RepoView(browser.map);
			this.loadRepo = browser.load;
			manager.hasRepo = true;
			this.inRepo = browser.start;
		}
		this.manager = manager;
		this.theme = theme;
		this.pin = pin;
		this.sync = sync;
		this.finish = finish;
	}
	private inRepo = false;
	invalidate() {
		this.input?.invalidate();
	}
	private reload(target?: number) {
		const doc = this.manager.readOnly?.() ?? readMap(this.manager.doc.file);
		this.sync(doc);
		this.manager.reload(doc, target);
	}
	private prompt(search: boolean) {
		const m = this.manager;
		const input = new Input({
			prompt: search ? "Find: " : "Add: ",
			placeholder: search ? "Task or group" : "Task #now, #next or #idea",
		});
		input.focused = true;
		if (search) input.setValue(m.query);
		input.onEscape = () => {
			this.input = undefined;
			m.feedback = search ? "Search cancelled" : "Add cancelled";
		};
		input.onSubmit = (value) => {
			this.input = undefined;
			if (search) {
				m.setQuery(value);
			} else if (value.trim())
				this.proposed = plan(
					m.doc,
					{
						action: "add",
						line: m.selected?.line,
						text: value,
					},
					m.sourceNote?.(),
				);
		};
		this.input = input;
	}
	handleMouse(event: TuiMouseEvent) {
		const { x, y, button, type, width, height } = event;
		const m = this.manager;
		if (width !== this.controls.width || height !== this.controls.height) {
			this.pressed = undefined;
			return { handled: true, render: true };
		}
		if (type === "wheel") {
			this.pressed = undefined;
			const delta = event.wheelDelta ?? 0;
			this.warning = "";
			if (this.inRepo) this.repo?.wheel(x, delta);
			else if (this.proposed) this.offset = Math.max(0, this.offset + delta);
			else if (!this.input) {
				if (m.help || x >= m.detailStart || y >= m.previewTop)
					m.offset = Math.max(0, m.offset + delta);
				else if (m.rows.length) {
					m.offset = 0;
					m.cursor = Math.max(0, Math.min(m.rows.length - 1, m.cursor + delta));
					m.feedback = "";
				}
			}
			return { handled: true, render: true };
		}
		const target = this.controls.at(x, y);
		if (type === "press" && button === "left")
			this.pressed = target ? JSON.stringify(target) : undefined;
		if (
			type === "click" &&
			button === "left" &&
			target &&
			this.pressed === JSON.stringify(target)
		) {
			this.pressed = undefined;
			if ("key" in target) {
				if (target.key === "approve" || target.key === "dismiss") {
					if (!this.proposed) return { handled: true };
					this.approve = target.key === "approve";
					this.handleInput("\r");
				} else this.handleInput(target.key);
			} else if (this.inRepo && this.repo) this.repo.select(target.row);
			else if (m.rows[target.row]) {
				m.cursor = target.row;
				m.offset = 0;
				m.feedback = "";
				if (m.selected?.status === "group") this.handleInput(" ");
			}
			return { handled: true, render: true };
		}
		return target ? { handled: true, render: false } : undefined;
	}
	handleInput(data: string) {
		this.controls.reset(0, 0);
		this.pressed = undefined;
		try {
			this.warning = "";
			if (matchesKey(data, "ctrl+c")) return this.finish("close");
			if (this.input) return this.input.handleInput(data);
			const m = this.manager;
			if (this.proposed) {
				if (matchesKey(data, "escape") || data === "q") {
					this.proposed = undefined;
					m.feedback = "Dismissed · No changes";
				} else if (this.reviewHidden) return;
				else if (matchesKey(data, "down") || data === "j") this.offset++;
				else if (matchesKey(data, "up") || data === "k")
					this.offset = Math.max(0, this.offset - 1);
				else if (matchesKey(data, "enter")) {
					const proposal = this.proposed;
					this.proposed = undefined;
					if (this.approve) {
						commit(m.doc, proposal.next);
						this.reload(proposal.line);
						const hidden = !m.matching.some((t) => t.line === proposal.line);
						m.feedback = `✓ ${proposal.outcome}${hidden ? ` · Hidden by ${m.query ? "search or filter" : `${m.filter} filter`}` : ""}`;
					} else m.feedback = "Dismissed · No changes";
				} else if (matchesKey(data, "right")) this.approve = true;
				else if (matchesKey(data, "left")) this.approve = false;
				else if (matchesKey(data, "tab") || matchesKey(data, "shift+tab"))
					this.approve = !this.approve;
				if (!this.proposed) {
					this.offset = 0;
					this.approve = false;
				}
				return;
			}
			if (data === "m" && this.repo && !m.help) {
				if (this.inRepo && !this.hasTracker)
					throw Error("No task tracker. Configure one with mind_map.");
				this.inRepo = !this.inRepo;
				return;
			}
			if (this.inRepo && this.repo) {
				if (data === "q") return this.finish("close");
				if (data === "r") {
					const map = this.loadRepo?.();
					if (!map) throw Error("Repo map missing.");
					this.repo.map = map;
					this.repo.move(0);
				} else if (this.repo.key(data) === "close") return this.finish("close");
				return;
			}
			const action = m.key(data);
			if (action === "close" || action === "pin") return this.finish(action);
			if (action === "reload") {
				this.reload();
				m.feedback = `✓ Reloaded · ${m.matching.length} matching`;
			}
			if (action === "search" || action === "add")
				this.prompt(action === "search");
			if (action === "check" && m.selected)
				this.proposed = plan(
					m.doc,
					{
						action: m.selected.status === "done" ? "reopen" : "complete",
						line: m.selected.line,
					},
					m.sourceNote?.(),
				);
		} catch (e) {
			this.approve = false;
			this.offset = 0;
			this.warning = clean(String(e));
		}
	}
	render(width: number, height: number) {
		this.reviewHidden = height < 8 || width < 20;
		if (this.reviewHidden) this.approve = false;
		if (width !== this.controls.width || height !== this.controls.height)
			this.pressed = undefined;
		if (this.inRepo && this.repo) {
			this.controls = this.repo.controls;
			return this.repo.render(width, height, this.theme, this.warning);
		}
		const ink = mapInk(this.theme);
		if (this.proposed) {
			const w = Math.min(width, 80);
			const inner = Math.max(1, w - 4);
			const message = [
				clean(this.manager.doc.file),
				...this.proposed.summary.split("\n"),
			].flatMap((s) => wrapTextWithAnsi(s, inner));
			this.controls = new Controls();
			this.controls.reset(width, height);
			if (this.reviewHidden) {
				const warning = truncateToWidth("Resize to review", width);
				return [warning, ...Array<string>(Math.max(0, height - 1)).fill("")];
			}
			const compact = inner < 60;
			const dismiss = cap(ink, "Dismiss", { focused: !this.approve });
			const approve = cap(ink, "Approve", { focused: this.approve });
			const stacked = inner < visibleWidth(dismiss) + 1 + visibleWidth(approve);
			const overhead = 5 + Number(compact) + Number(stacked);
			const space = Math.max(1, height - overhead);
			this.offset = Math.min(this.offset, Math.max(0, message.length - space));
			const label =
				message.length > space ? "Review · Scroll" : "Review change";
			const top = Math.max(
				0,
				Math.floor((height - Math.min(message.length, space) - overhead) / 2),
			);
			const pad = " ".repeat(Math.floor((width - w) / 2));
			const x = pad.length + 2,
				y = top + 2 + Math.min(message.length, space);
			const actions = stacked ? [dismiss, approve] : [`${dismiss} ${approve}`];
			this.controls.add(x, y, visibleWidth(dismiss), { key: "dismiss" });
			this.controls.add(
				stacked ? x : x + visibleWidth(dismiss) + 1,
				y + Number(stacked),
				visibleWidth(approve),
				{ key: "approve" },
			);
			const keys: Hint[] = [
				["Enter", "Confirm", { primary: true }],
				["Esc", "Back"],
				["←", "Select"],
				["→", "Select"],
			];
			const hints = compact
				? [
						this.controls.hints(
							ink,
							keys.slice(0, inner < 30 ? 1 : 2),
							x,
							y + actions.length,
							inner,
							1,
						),
						this.controls.hints(
							ink,
							inner < 30 ? [["Esc", "Back"]] : keys.slice(2),
							x,
							y + actions.length + 1,
							inner,
							1,
						),
					]
				: [this.controls.hints(ink, keys, x, y + 1, inner, 1)];
			const bar = ink("edge", "─".repeat(Math.max(0, w - 2)));
			const review = [
				ink("edge", "╭") + bar + ink("edge", "╮"),
				...[
					ink("heading", label),
					...message
						.slice(this.offset, this.offset + space)
						.map((s) => ink("body", s)),
					...actions,
					...hints,
				].map((s) => {
					const text = truncateToWidth(s, inner);
					return (
						ink("edge", "│ ") +
						text +
						" ".repeat(Math.max(0, inner - visibleWidth(text))) +
						ink("edge", " │")
					);
				}),
				ink("edge", "╰") + bar + ink("edge", "╯"),
			];

			return [
				...Array<string>(top).fill(""),
				...review.map((line) => pad + truncateToWidth(line, w)),
				...Array<string>(Math.max(0, height - review.length - top)).fill(""),
			].slice(-height);
		}
		const lines = this.manager.render(
			width,
			height,
			this.theme,
			this.pin(),
			!!this.input,
		);
		this.controls = this.manager.controls;
		if (this.input) {
			this.controls.reset(width, height);
			const split = barRows(width, height) === 2;
			const keys: Hint[] = [
				["Enter", "Submit", { primary: true }],
				["Esc", "Cancel"],
			];
			const inputWidth = split || width < 48 ? width : width - 30;
			const hints = this.controls.hints(
				ink,
				keys,
				split ? 0 : inputWidth,
				height - (split ? 2 : 1),
				split ? width : width - inputWidth,
				1,
			);
			if (split) lines[height - 2] = hints;
			lines[height - 1] =
				(this.input.render(inputWidth)[0] ?? "") + (split ? "" : hints);
		} else if (this.warning) {
			this.controls.clearRow(height - 1);
			lines[height - 1] = truncateToWidth(
				ink("heading", `! ${this.warning}`),
				width,
			);
		}
		return lines.slice(-height);
	}
}

type Browser = {
	map: RepoMap;
	load: () => RepoMap | undefined;
	start: boolean;
	hasTracker: boolean;
};
export function openMap(
	ctx: ExtensionContext,
	manager: Manager,
	pin: () => number | undefined,
	sync: (doc: Snapshot) => void,
	browser?: Browser,
) {
	return ctx.ui.custom<Exit>(
		(host, theme, _keys, done) => {
			// Fullscreen Pi already owns the alternate buffer. Regular Pi lends its terminal until disposal.
			const child =
				host.mode === "regular"
					? new TuiAltScreen(host.terminal, false, undefined, { mouse: true })
					: undefined;
			const viewport: TUI = child ?? host;
			const screen = new MapScreen(manager, theme, pin, sync, done, browser);
			let active = false;
			function restore() {
				if (!child || !active) return;
				active = false;
				try {
					child.stop({ preserveScreen: true });
				} finally {
					host.start();
					// A frame queued while the host was stopped can block ordinary widget redraws.
					host.requestRender(true);
				}
			}
			const component = {
				capturesViewportInput: true,
				invalidate: () => screen.invalidate(),
				render: (width: number) =>
					screen.render(width, Math.max(1, host.terminal.rows)),
				handleInput(data: string) {
					screen.handleInput(data);
					if (!child || active) viewport.requestRender();
				},
				handleMouse: (event: TuiMouseEvent) => screen.handleMouse(event),
				dispose: restore,
			};
			if (child) {
				host.stop({ preserveScreen: true });
				active = true;
				try {
					child.addChild(component);
					child.setFocus(component);
					child.start();
				} catch (e) {
					restore();
					throw e;
				}
			}
			return component;
		},
		{
			overlay: true,
			overlayOptions: {
				width: "100%",
				maxHeight: "100%",
				margin: 0,
				anchor: "top-left",
			},
		},
	);
}

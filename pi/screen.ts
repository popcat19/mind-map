// Purpose: Keep map navigation, prompts and reviewed edits in one terminal viewport.
import type { ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import {
	compositeTuiLine,
	Input,
	matchesKey,
	type TUI,
	TuiAltScreen,
	truncateToWidth,
	visibleWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { clean, commit, plan, readMap, type Snapshot } from "./document.ts";
import type { Manager } from "./manager.ts";
import { mapInk } from "./palette.ts";

type Exit = "pin" | "close";
export class MapScreen {
	private input?: Input;
	private proposed?: ReturnType<typeof plan>;
	private offset = 0;
	private warning = "";
	private approve = false;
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
	) {
		this.manager = manager;
		this.theme = theme;
		this.pin = pin;
		this.sync = sync;
		this.finish = finish;
	}
	invalidate() {
		this.input?.invalidate();
	}
	private reload() {
		const doc = readMap(this.manager.doc.file);
		this.sync(doc);
		this.manager.reload(doc);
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
		};
		input.onSubmit = (value) => {
			this.input = undefined;
			if (search) {
				m.query = clean(value);
				m.folded.clear();
				m.detail = false;
				m.refresh();
			} else if (value.trim())
				this.proposed = plan(m.doc, {
					action: "add",
					line: m.selected?.line,
					text: value,
				});
		};
		this.input = input;
	}
	handleInput(data: string) {
		try {
			this.warning = "";
			if (matchesKey(data, "ctrl+c")) return this.finish("close");
			if (this.input) return this.input.handleInput(data);
			const m = this.manager;
			if (this.proposed) {
				if (matchesKey(data, "escape") || data === "q") {
					this.proposed = undefined;
				} else if (matchesKey(data, "down") || data === "j") this.offset++;
				else if (matchesKey(data, "up") || data === "k")
					this.offset = Math.max(0, this.offset - 1);
				else if (matchesKey(data, "enter")) {
					const proposal = this.proposed;
					this.proposed = undefined;
					if (this.approve) {
						commit(m.doc, proposal.next);
						this.reload();
					}
				} else if (matchesKey(data, "right")) this.approve = true;
				else if (matchesKey(data, "left")) this.approve = false;
				else if (data === "\t") this.approve = !this.approve;
				if (!this.proposed) {
					this.offset = 0;
					this.approve = false;
				}
				return;
			}
			const action = m.key(data);
			if (action === "close" || action === "pin") return this.finish(action);
			if (action === "reload") this.reload();
			if (action === "search" || action === "add")
				this.prompt(action === "search");
			if (action === "check" && m.selected)
				this.proposed = plan(m.doc, {
					action: m.selected.status === "done" ? "reopen" : "complete",
					line: m.selected.line,
				});
		} catch (e) {
			this.approve = false;
			this.offset = 0;
			this.warning = clean(String(e));
		}
	}
	render(width: number, height: number) {
		const ink = mapInk(this.theme);
		const lines = this.manager.render(width, height, this.theme, this.pin());
		if (this.proposed) {
			const w = Math.min(width, 80);
			const inner = Math.max(1, w - 4);
			const message = [
				clean(this.manager.doc.file),
				...this.proposed.summary.split("\n"),
			].flatMap((s) => wrapTextWithAnsi(s, inner));
			const space = Math.max(1, height - 5);
			this.offset = Math.min(this.offset, Math.max(0, message.length - space));
			const label = `Review change${message.length > space ? " · j/k Scroll" : ""}`;
			const actions = this.approve
				? " Dismiss  [Approve]"
				: "[Dismiss]  Approve";
			const hints =
				inner >= 37
					? "←/→ Select   Enter Confirm   Esc Back"
					: "←/→ Select  Enter OK";
			const bar = ink("edge", "─".repeat(Math.max(0, w - 2)));
			const review = [
				ink("edge", "╭") + bar + ink("edge", "╮"),
				...[
					ink("heading", label),
					...message
						.slice(this.offset, this.offset + space)
						.map((s) => ink("body", s)),
					ink("heading", actions),
					ink("body", hints),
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
			const top = Math.max(0, Math.floor((height - review.length) / 2));
			const left = Math.floor((width - w) / 2);
			for (const [i, line] of review.entries()) {
				lines[top + i] = compositeTuiLine(
					lines[top + i] ?? "",
					truncateToWidth(line, w),
					left,
					w,
					width,
				);
			}
		} else if (this.input) {
			lines[lines.length - 1] = this.input.render(width)[0] ?? "";
		} else if (this.warning)
			lines[lines.length - 1] = truncateToWidth(
				ink("heading", this.warning),
				width,
			);
		return lines.slice(-height);
	}
}

export function openMap(
	ctx: ExtensionContext,
	manager: Manager,
	pin: () => number | undefined,
	sync: (doc: Snapshot) => void,
) {
	return ctx.ui.custom<Exit>(
		(host, theme, _keys, done) => {
			// Fullscreen Pi already owns the alternate buffer. Regular Pi lends its terminal until disposal.
			const child =
				host.mode === "regular"
					? new TuiAltScreen(host.terminal, false, undefined, { mouse: false })
					: undefined;
			const viewport: TUI = child ?? host;
			const screen = new MapScreen(manager, theme, pin, sync, done);
			let active = false;
			function restore() {
				if (!child || !active) return;
				active = false;
				try {
					child.stop({ preserveScreen: true });
				} finally {
					host.start();
					host.requestRender();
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

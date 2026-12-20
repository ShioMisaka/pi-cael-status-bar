import type { Theme } from "@earendil-works/pi-coding-agent";
import { type Component, type Focusable, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import type { StatusBarConfig } from "./status-bar/index.ts";
import { paintTps, TIERS, tpsNum } from "./tps/index.ts";

// ── the status bar card ───────────────────────────────────────────────────────

/** Read-only info card shown through `ctx.ui.custom(…, { overlay: true })`; any key closes it. */
export class PrismCard implements Component, Focusable {
	readonly width = 46;
	focused = false;

	// Explicit fields, not parameter properties: `erasableSyntaxOnly` (and Node's type stripping) reject them.
	private readonly cfg: StatusBarConfig;
	private readonly theme: Theme;
	private readonly nowLine: string;
	private readonly done: () => void;

	constructor(cfg: StatusBarConfig, theme: Theme, nowLine: string, done: () => void) {
		this.cfg = cfg;
		this.theme = theme;
		this.nowLine = nowLine;
		this.done = done;
	}

	handleInput(_data: string): void {
		this.done();
	}

	/** Nothing is cached between renders; pi invalidates every open overlay on resize and theme change. */
	invalidate(): void {}

	render(width: number): readonly string[] {
		const th = this.theme;
		// pi sizes the overlay from `width` (clamped to the terminal) and hands that back here: a narrow terminal keeps its frame.
		const outer = Math.max(0, Math.min(this.width, width));
		if (outer < 2) return [];
		const inner = outer - 2;
		// Pads to the frame, or truncates with an ellipsis when a value outgrows it.
		const frame = (s: string): string => {
			const room = inner - visibleWidth(s);
			const body = room >= 0 ? s + " ".repeat(room) : truncateToWidth(s, inner, "…");
			return `${th.fg("borderMuted", "│")}${body}${th.fg("borderMuted", "│")}`;
		};
		const label = (name: string, rest: string) => frame(` ${th.fg("muted", name.padEnd(8))}${rest}`);
		const onOff = (b: boolean) => th.fg(b ? "success" : "error", b ? "on" : "off");
		const lines = [
			th.fg("borderMuted", `╭${"─".repeat(inner)}╮`),
			frame(` ${th.fg("accent", th.bold("status bar"))}`),
			frame(""),
			label(
				"enabled",
				`${onOff(this.cfg.enabled)}      ${th.fg("muted", "icons")} ${this.cfg.icons} · ${this.cfg.style}`,
			),
			label(
				"context",
				`warn ${this.cfg.context.warn} · danger ${this.cfg.context.danger} · bar ${this.cfg.context.barWidth}`,
			),
			label("cache", `good ${this.cfg.cache.good} · ok ${this.cfg.cache.ok}`),
			label("tools", `maxGroups ${this.cfg.tools.maxGroups}`),
			label(
				"tps",
				`${onOff(this.cfg.tps.enabled)} · sparkline ${this.cfg.tps.sparkline} · stats ${this.cfg.tps.stats}`,
			),
			frame(""),
			frame(` ${th.fg("muted", "Speed tiers")}`),
		];
		for (const [i, t] of TIERS.entries()) {
			const next = TIERS[i + 1];
			const range = next ? `${t.from}–${next.from - 1}` : `≥ ${t.from}`;
			// The tier's own lower bound; Slow starts at 0, so it uses 20 to avoid fmtTps(0) reading 0.0.
			const v = t.from === 0 ? 20 : t.from;
			lines.push(
				frame(
					` ${paintTps("██", v, th)} ${th.fg("text", t.label.padEnd(10))}${th.fg("muted", range.padEnd(10))}${tpsNum(v, th)}`,
				),
			);
		}
		lines.push(frame(` ${th.fg("muted", "now")}     ${this.nowLine}`));
		lines.push(frame(` ${th.fg("dim", "any key to close")}`));
		lines.push(th.fg("borderMuted", `╰${"─".repeat(inner)}╯`));
		return lines;
	}
}

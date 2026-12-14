import type { Theme } from "@earendil-works/pi-coding-agent";
import { type Color, visibleWidth } from "@earendil-works/pi-tui";
import { NF } from "../text.ts";
import { blockStyle, powerline, tokenColor } from "../theme.ts";
import type { TpsView } from "./measure.ts";
import { sparkline } from "./sparkline.ts";
import { tierColor, tierOf, tpsNum } from "./tiers.ts";

// ── TPS meter ────────────────────────────────────────────────────────────────

export const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;

/** A session statistic the meter can append, in the order `stats` lists them. */
export type TpsStatKey = "mu" | "p95";

/** The five knobs of `tpsMeter` — the densities the footer and non-footer callers share. Five, and no more: the meter is not a universal component. */
export interface TpsMeterOptions {
	/** Sparkline width; `0` skips the piece. */
	bars: number;
	/** Session statistics, appended in this order. */
	stats: readonly TpsStatKey[];
	/** The spinner / `⣿` head cell. */
	head: boolean;
	/** Paint the row as a tier-tinted powerline block. */
	block: boolean;
	/** Right-align width for every number field (`0` = natural). */
	numWidth: number;
}

/** The rendered meter: its text, visible width, and the block background when it painted one. */
export interface TpsMeterRender {
	text: string;
	w: number;
	bg?: Color;
}

/**
 * Renders `[head] [bars] [number + " tps"][ · μ …][ · p95 …]` from one sampler view. Pieces are joined by one
 * space; the sparkline is skipped at `bars: 0`, the head at `head: false`. Under `block`, on a theme that has
 * `toolPendingBg`, the row becomes a powerline block tinted by the LAST COMPLETED sample's tier (the accent
 * token until one exists) — the live rate never repaints it. The block opens with a left cap and ends on its
 * padding, no closing cap: it sits at a row's right edge, where a cap would only leave a coloured tail against
 * the terminal's border. Hidden when idle with no history; streaming always renders. While streaming with no
 * delta yet, the number is dim `--`.
 */
export function tpsMeter(view: TpsView, opts: TpsMeterOptions, theme: Theme, spin = 0): TpsMeterRender | undefined {
	if (!view.streaming && view.spark.length === 0) return undefined;
	// The tint follows the last completed sample only; `live` never drives the background.
	const surface = opts.block ? tokenColor(theme, "toolPendingBg") : undefined;
	const last = view.spark.at(-1);
	const base =
		last !== undefined ? tierColor(tierOf(last), theme.appearance) : (tokenColor(theme, "accent") ?? surface);
	const { bg, brush, pad, gap } = blockStyle(theme, surface, base);
	// Streaming shows the live rate (`--` before the first delta); idle shows the last completed sample.
	const shown = view.streaming ? view.live : (last ?? 0);
	const num = shown === null ? brush.fg("dim", "--".padStart(opts.numWidth)) : tpsNum(shown, theme, bg, opts.numWidth);
	const pieces: string[] = [];
	if (opts.head) pieces.push(brush.fg("accent", view.streaming ? SPIN[spin % SPIN.length]! : "⣿"));
	if (opts.bars > 0) pieces.push(sparkline(view.spark, opts.bars, theme, view.streaming ? view.live : undefined, bg));
	pieces.push(`${num}${gap}${brush.fg("dim", "tps")}`);
	let inner = pieces.join(gap);
	// Each stat brings its own dim " · ", so the first needs no gap after the number piece.
	for (const key of opts.stats) {
		const v = view[key];
		const value = v <= 0 ? brush.fg("dim", "--".padStart(opts.numWidth)) : tpsNum(v, theme, bg, opts.numWidth);
		inner += `${brush.fg("dim", " · ")}${brush.fg("dim", key === "mu" ? "μ " : "p95 ")}${value}`;
	}
	const text = bg ? `${powerline(theme, bg, undefined, NF.powerlineLeft)}${pad}${inner}${pad}` : inner;
	return { text, w: visibleWidth(text), ...(bg ? { bg } : {}) };
}

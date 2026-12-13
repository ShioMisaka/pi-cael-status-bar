import { basename } from "node:path";
import type { Theme, ThemeAppearance, ThemeColor } from "@earendil-works/pi-coding-agent";
import { type Color, parseColor } from "@earendil-works/pi-tui";
import type { Config, TpsStatsSetting } from "../config.ts";
import type { GitStatus } from "../git.ts";
import { PRI, type Row, type Seg, seg } from "../segments.ts";
import { bar, ICONS } from "../text.ts";
import { type Brush, blockBrush, blockLift, type Piece, plainBrush, powerline, tokenColor, tonal } from "../theme.ts";
import { rainbow, type ThinkingLevel } from "../thinking.ts";
import { type TpsMeterOptions, type TpsMeterRender, type TpsStatKey, type TpsView, tpsMeter } from "../tps/index.ts";

// ── Row 1: identity ──────────────────────────────────────────────────────────

/** The identity block's fixed background: a dark slate that anchors the row, apart from the tinted blocks after it. Light themes get the same hue lifted. */
const MODEL_BG = { dark: parseColor("#283447"), light: parseColor("#d0d8e5") } satisfies Record<ThemeAppearance, Color>;

/** `󰆼 █░░░░░░░░░ 13.8%` → `󰆼 █░░░░ 14%` → `󰆼 14%`; icon, bar and percent share the threshold color (dim when unknown). */
function ctxSeg(pct: number | null, cfg: Config, icon: string, piece: (tint: ThemeColor) => Piece): Seg {
	const token: ThemeColor =
		pct === null ? "dim" : pct >= cfg.context.danger ? "error" : pct >= cfg.context.warn ? "warning" : "accent";
	const p = piece(token);
	const { brush } = p;
	// A piece's trailing space is part of the piece, so it shares the block's background.
	const prefix = icon ? brush.fg(token, `${icon} `) : "";
	if (pct === null) return p.make(`${prefix}${brush.fg(token, `${"─".repeat(cfg.context.barWidth)} ?`)}`, PRI.ctx);
	const rounded = `${Math.round(pct)}%`;
	const min = p.make(`${prefix}${brush.fg(token, rounded)}`, PRI.ctxMin);
	const mid = p.make(
		`${prefix}${brush.fg(token, `${bar(pct / 100, 5, cfg.icons)} `)}${brush.fg(token, rounded)}`,
		PRI.ctxMid,
		{ fallback: () => min },
	);
	return p.make(
		`${prefix}${brush.fg(token, `${bar(pct / 100, cfg.context.barWidth, cfg.icons)} `)}${brush.fg(token, `${pct.toFixed(1)}%`)}`,
		PRI.ctx,
		{ fallback: () => mid },
	);
}

type PieceOf = (tint: ThemeColor, own?: Color) => Piece;

/** `󰉋 .pi` — the working directory, `~` at home. */
function dirSeg(cwd: string, home: string, icon: string, piece: PieceOf): Seg {
	const dir = piece("mdLink");
	const name = cwd === home ? "~" : basename(cwd);
	return dir.make(
		icon ? `${dir.brush.fg("mdLink", `${icon} `)}${dir.brush.fg("mdLink", name)}` : dir.brush.fg("mdLink", name),
		PRI.dir,
	);
}

/**
 * ` main (+8 -8·?1)`: the branch — on a warning tint when detached — and its working-tree status. Under a narrow
 * width the status goes first, the bare name survives one step longer, then the block. `undefined` outside a repository.
 */
function gitSeg(
	branch: string | null,
	status: GitStatus | null | undefined,
	icon: string,
	piece: PieceOf,
): Seg | undefined {
	if (!branch) return undefined;
	const git = branch === "detached" ? piece("warning") : piece("bashMode");
	const name =
		branch === "detached"
			? git.brush.fg("warning", "⚠ detached")
			: `${icon ? git.brush.fg("bashMode", `${icon} `) : ""}${git.brush.fg("bashMode", branch)}`;
	const text = gitStatusText(status, git.brush);
	return git.make(`${name}${text}`, PRI.branch, text ? { fallback: () => git.make(name, PRI.branch) } : {});
}

/** The meter's stat list per `piPrism.tps.stats` setting. */
const STATS = {
	both: ["mu", "p95"],
	mu: ["mu"],
	p95: ["p95"],
	none: [],
} satisfies Record<TpsStatsSetting, readonly TpsStatKey[]>;

/** The tps meter as one Seg with the spec's fallback chain: full → compact (no stats) → minimal (head + rate), each level carrying the block's bg. */
function tpsSeg(v: TpsView | null, cfg: Config, theme: Theme, spin: number): Seg | undefined {
	if (!v) return undefined;
	const base: TpsMeterOptions = {
		bars: cfg.tps.sparkline,
		stats: STATS[cfg.tps.stats],
		head: true,
		block: cfg.style === "blocks" && cfg.icons !== "ascii",
		numWidth: 3,
	};
	const min = tpsMeter(v, { ...base, bars: 0, stats: [] }, theme, spin);
	if (!min) return undefined;
	const toSeg = (m: TpsMeterRender, pri: number, fallback?: () => Seg): Seg =>
		seg(m.text, pri, { ...(m.bg ? { bg: m.bg } : {}), ...(fallback ? { fallback } : {}) });
	const minSeg = toSeg(min, PRI.tpsMin);
	const compSeg = toSeg(tpsMeter(v, { ...base, stats: [] }, theme, spin)!, PRI.tpsCompact, () => minSeg);
	return toSeg(tpsMeter(v, base, theme, spin)!, PRI.tps, () => compSeg);
}

/**
 * Identity row: model (+thinking level), context bar, directory, git branch and its working-tree status.
 * `top` marks the model's highest thinking level. Under `style: "blocks"` each segment sits on a block — tinted
 * from its token, the identity block on its fixed slate — and powerline separators join them; the first block's
 * padding is the column the rows below lead with (`Row.lead`). `ascii` icons and themes without the surface
 * colour render plain. The tps block anchors at the row's right edge; the gap between the two groups absorbs
 * the leftover width. `right` is always an array — `[]` when there is no meter.
 */
export function row1(
	d: {
		model: string;
		thinking: ThinkingLevel | undefined;
		top: boolean;
		pct: number | null;
		cwd: string;
		home: string;
		branch: string | null;
		status?: GitStatus | null;
	},
	cfg: Config,
	theme: Theme,
	tps: TpsView | null = null,
	spin = 0,
): Row & { right: readonly Seg[] } {
	const icons = ICONS[cfg.icons];
	const surface = cfg.style === "blocks" && cfg.icons !== "ascii" ? tokenColor(theme, "toolPendingBg") : undefined;
	const lift = blockLift(theme.appearance);
	const piece = (tint: ThemeColor, own?: Color): Piece => {
		const fg = surface ? tokenColor(theme, tint) : undefined;
		// A block's background: its own fixed colour when it has one, else a tint of the surface.
		const bg = surface ? (own ?? (fg ? tonal(fg, surface, lift) : undefined)) : undefined;
		const brush = bg ? blockBrush(theme, bg) : plainBrush(theme);
		const pad = bg ? theme.style(" ", { bg }) : "";
		const make = (text: string, pri: number, opts: Omit<Seg, "text" | "w" | "pri" | "tint" | "bg"> = {}): Seg =>
			seg(`${pad}${text}${pad}`, pri, { tint, ...(bg ? { bg } : {}), ...opts });
		return { brush, make };
	};
	const model = piece("text", MODEL_BG[theme.appearance]);
	const level = d.thinking
		? d.top
			? model.brush.bold(rainbow(`(${d.thinking})`, theme, model.brush.color))
			: model.brush.level(d.thinking, `(${d.thinking})`)
		: "";
	// Two cells between the identity icon and the name: bold text reads cramped against the glyph at one.
	const modelIcon = icons.model ? model.brush.fg("muted", `${icons.model}  `) : "";
	// Drawn in `text` on the fixed slate, so the identity block stays neutral and distinct from the context block's accent tint.
	const segs = [
		model.make(`${modelIcon}${model.brush.bold(model.brush.fg("text", d.model))}${level}`, PRI.model, {
			sticky: true,
		}),
	];
	segs.push(ctxSeg(d.pct, cfg, icons.ctx, piece));
	segs.push(dirSeg(d.cwd, d.home, icons.dir, piece));
	const git = gitSeg(d.branch, d.status, icons.git, piece);
	if (git) segs.push(git);
	const t = tpsSeg(tps, cfg, theme, spin);
	const right = t ? [t] : [];
	if (!surface) return { segs, sep: " ", right };
	return {
		segs,
		sep: (l, r) => (l.bg && r.bg ? powerline(theme, l.bg, r.bg) : " "),
		tail: (last) => (last.bg ? powerline(theme, last.bg) : ""),
		right,
	};
}

/**
 * The working tree after a branch name: ` (+8 -8·?1)`, each count in a theme colour — additions `success`, deletions
 * `error`, untracked `warning` — with the punctuation dim. Zero and unknown counts are left out; a clean tree is "".
 */
export function gitStatusText(s: GitStatus | null | undefined, brush: Brush): string {
	if (!s) return "";
	const dim = (t: string): string => brush.fg("dim", t);
	const lines = [
		s.added ? brush.fg("success", `+${s.added}`) : "",
		s.deleted ? brush.fg("error", `-${s.deleted}`) : "",
	]
		.filter(Boolean)
		.join(dim(" "));
	const untracked = s.untracked ? brush.fg("warning", `?${s.untracked}`) : "";
	if (!lines && !untracked) return "";
	return `${dim(" (")}${lines}${lines && untracked ? dim("·") : ""}${untracked}${dim(")")}`;
}

import type { Theme, ThemeAppearance, ThemeColor, ThemeToken } from "@earendil-works/pi-coding-agent";
import { backgroundAnsi, type Color, colorToOklch, foregroundAnsi } from "@earendil-works/pi-tui";
import type { Seg } from "./segments.ts";
import { glyph, NF } from "./text.ts";
import type { ThinkingLevel } from "./thinking.ts";

/** `theme.fg()` throws on tokens a custom theme lacks; fall back to `muted`. pi 1.7's theme loader refuses a theme that lacks any token, so this is cross-version insurance for row 1 only — rows 2–3 paint with plain `theme.fg`, and `footerLines`' own catch is the footer-wide safety net. */
export function safeFg(theme: Theme, token: ThemeColor, text: string): string {
	try {
		return theme.fg(token, text);
	} catch {
		return theme.fg("muted", text);
	}
}

/** A theme token's concrete colour, or `undefined` when the theme lacks the token. */
export function tokenColor(theme: Theme, token: ThemeToken): Color | undefined {
	try {
		return theme.colors[token];
	} catch {
		return undefined;
	}
}

/**
 * The colour pi paints the editor's frame with: the thinking level's own tier (`updateEditorBorderColor`), not the
 * stock `borderMuted` — so a rule drawn beside the editor reads as part of its frame. Bash mode repaints the frame
 * once more; an extension cannot see that mode, so a rule drawn during it keeps the thinking tier's colour.
 */
export function frameColor(theme: Theme, thinkingLevel: ThinkingLevel | undefined): (text: string) => string {
	return theme.getThinkingBorderColor(thinkingLevel ?? "off");
}

/** Closes a foreground colour only, unlike `\x1b[0m`, so tier colours compose inside a block or a bold span. */
export const FG_END = "\x1b[39m";

// ── Brushes ──────────────────────────────────────────────────────────────────

/**
 * How row 1 and the tps meter colour the pieces of a segment. A plain brush sets the foreground only. A block's brush also
 * carries the block's background on every piece it paints (the way pi-statusline styles its parts), so
 * no piece can punch a hole in the block.
 */
export interface Brush {
	/** `text` in a theme token's colour; `muted` when the theme lacks the token. */
	fg(token: ThemeColor, text: string): string;
	/** `text` in any colour: the rainbow. */
	color(color: Color, text: string): string;
	/** The thinking level in the theme's own level colour. */
	level(level: ThinkingLevel, text: string): string;
	bold(text: string): string;
}

/** Foreground colours only. */
export function plainBrush(theme: Theme): Brush {
	return {
		fg: (token, text) => safeFg(theme, token, text),
		color: (color, text) => `${foregroundAnsi(color, theme.getColorMode())}${text}${FG_END}`,
		level: (level, text) => theme.getThinkingBorderColor(level)(text),
		bold: (text) => theme.bold(text),
	};
}

/** Every piece carries `bg`. The level colour reopens it around the theme's own colorizer, so the level → token map is not duplicated here. */
export function blockBrush(theme: Theme, bg: Color): Brush {
	return {
		fg: (token, text) => {
			try {
				return theme.style(text, { fg: token, bg });
			} catch {
				return theme.style(text, { fg: theme.colors.muted, bg });
			}
		},
		color: (color, text) => theme.style(text, { fg: color, bg }),
		level: (level, text) => `${backgroundAnsi(bg, theme.getColorMode())}${theme.getThinkingBorderColor(level)(text)}`,
		bold: (text) => theme.bold(text),
	};
}

/** A block background for `fg`: its hue with 30 % of its chroma, at the surface's lightness shifted by `lift` (OKLCH). */
export function tonal(fg: Color, surface: Color, lift: number): Color {
	const s = colorToOklch(surface);
	const f = colorToOklch(fg);
	return { kind: "oklch", l: s.l + lift, c: Math.min(f.c * 0.3, 0.05), h: f.h };
}

/** How far a block's tint sits above the surface's lightness (OKLCH): lifted on dark themes, deepened on light ones. Row 1 and the tps meter share the recipe. */
export const blockLift = (appearance: ThemeAppearance): number => (appearance === "dark" ? 0.035 : -0.035);

/** The powerline separator: coloured as the block it leaves, on the block it enters (or the terminal). The glyph is a parameter — the right cap by default; U+E0B2 (`NF.powerlineLeft`) draws a block's left cap. */
export function powerline(theme: Theme, fg: Color, bg?: Color, cp: number = NF.powerline): string {
	return theme.style(glyph(cp), { fg, ...(bg ? { bg } : {}) });
}

/** One segment's painter and constructor: a brush under the segment's tint, and the block's padding when it has one. */
export interface Piece {
	brush: Brush;
	make(text: string, pri: number, opts?: Omit<Seg, "text" | "w" | "pri" | "tint" | "bg">): Seg;
}

/** The shared block recipe: optional tonal background, matching brush, and the padding/gap pieces that carry it. */
export interface BlockStyle {
	bg?: Color;
	brush: Brush;
	pad: string;
	gap: string;
}

/** One place for the block recipe row 1 and the tps meter share, so their padding, tint and fallback cannot drift. */
export function blockStyle(theme: Theme, surface: Color | undefined, base: Color | undefined, own?: Color): BlockStyle {
	const bg = surface ? (own ?? (base ? tonal(base, surface, blockLift(theme.appearance)) : undefined)) : undefined;
	const brush = bg ? blockBrush(theme, bg) : plainBrush(theme);
	const pad = bg ? theme.style(" ", { bg }) : "";
	return { ...(bg ? { bg } : {}), brush, pad, gap: bg ? pad : " " };
}

import type { Theme } from "@earendil-works/pi-coding-agent";
import { backgroundAnsi, type Color, foregroundAnsi, rgbColor, stripTerminalSequences } from "@earendil-works/pi-tui";

/** Each token's 256-colour index, and the colour pi's built-in dark theme gives it (what `colors` hands to blocks). */
const TOKENS: Record<string, readonly [index: number, hex: string]> = {
	text: [7, "#dee0e1"],
	muted: [8, "#9da5a9"],
	dim: [8, "#7e888e"],
	borderMuted: [8, "#768186"],
	accent: [13, "#a798d7"],
	success: [2, "#68b78d"],
	warning: [3, "#cd9a22"],
	error: [1, "#ea7f81"],
	mdLink: [12, "#69add0"],
	bashMode: [6, "#5eb286"],
	toolTitle: [7, "#dee0e1"],
	toolOutput: [8, "#9da5a9"],
	thinkingOff: [8, "#6c767b"],
	thinkingMinimal: [14, "#68808d"],
	thinkingLow: [14, "#5489a4"],
	thinkingMedium: [13, "#6185cc"],
	thinkingHigh: [13, "#9776e5"],
	thinkingXhigh: [5, "#de54c1"],
	thinkingMax: [1, "#fe5462"],
	toolPendingBg: [17, "#34383a"],
};
const hexRgb = (hex: string): Color =>
	rgbColor(
		Number.parseInt(hex.slice(1, 3), 16),
		Number.parseInt(hex.slice(3, 5), 16),
		Number.parseInt(hex.slice(5, 7), 16),
	);

/**
 * Structural stand-in for pi's Theme, faithful where rendering depends on it: `fg()` closes with SGR 39
 * and `bg()` with 49 (never a full reset), and `style()` closes in reverse order, so colours compose.
 */
export function mockTheme(ap: "dark" | "light" = "dark", mode: "truecolor" | "256color" = "truecolor"): Theme {
	const code = (tok: string): string => {
		if (!(tok in TOKENS)) throw new Error(`Unknown theme color: ${tok}`);
		return `\x1b[38;5;${TOKENS[tok][0]}m`;
	};
	const ansi = (c: unknown, bg: boolean): string => {
		if (typeof c !== "string") return (bg ? backgroundAnsi : foregroundAnsi)(c as Color, mode);
		if (!(c in TOKENS)) throw new Error(`Unknown theme color: ${c}`);
		return `${bg ? "\x1b[48" : "\x1b[38"};5;${TOKENS[c][0]}m`;
	};
	return {
		appearance: ap,
		colors: Object.fromEntries(Object.keys(TOKENS).map((k) => [k, hexRgb(TOKENS[k]![1])])),
		style: (text: string, o: { fg?: unknown; bg?: unknown; bold?: boolean }): string => {
			let prefix = "";
			let suffix = "";
			if (o.fg !== undefined) {
				prefix += ansi(o.fg, false);
				suffix = "\x1b[39m";
			}
			if (o.bg !== undefined) {
				prefix += ansi(o.bg, true);
				suffix = `\x1b[49m${suffix}`;
			}
			if (o.bold) {
				prefix += "\x1b[1m";
				suffix = `\x1b[22m${suffix}`;
			}
			return `${prefix}${text}${suffix}`;
		},
		fg: (tok: string, s: string) => `${code(tok)}${s}\x1b[39m`,
		bg: (tok: string, s: string) => `${ansi(tok, true)}${s}\x1b[49m`,
		bold: (s: string) => `\x1b[1m${s}\x1b[22m`,
		getColorMode: () => mode,
		getFgAnsi: (tok: string) => code(tok),
		getThinkingBorderColor: (lvl: string) => (s: string) =>
			`${code(`thinking${lvl[0]!.toUpperCase()}${lvl.slice(1)}`)}${s}\x1b[39m`,
	} as unknown as Theme;
}
export const T = mockTheme();
export const plain = (s: string): string => stripTerminalSequences(s);
export const paint = (tok: string, s: string): string => `\x1b[38;5;${TOKENS[tok]![0]}m${s}\x1b[39m`;
export const rgb = (hex: string): string => {
	const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
	return `\x1b[38;2;${r};${g};${b}m`;
};

// Nerd Font glyphs by name: oct-cpu, md-database, md-folder, dev-git_branch, md-tools, fa-users, md-pulse, md-clock, md-sigma, fa-file_text, fa-floppy_o, cod-terminal_bash, pl triangle, pl right/left caps.
export const MODEL = "\u{F4BC}",
	CTX = "\u{F01BC}",
	DIR = "\u{F024B}",
	GIT = "\uE725",
	TOOLS = "\u{F1064}",
	RUN = "\u{F0430}",
	UP = "\u{F0954}",
	TOK = "\u{F04A0}",
	USERS = "\u{F0C0}",
	FILE = "\u{F15C}",
	SAVE = "\u{F0C7}",
	TERM = "\u{EBCA}",
	ARROW = "\uE0B0",
	ARROW_L = "\uE0B2";

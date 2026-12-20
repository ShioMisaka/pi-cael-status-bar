import type { Theme, ThemeAppearance } from "@earendil-works/pi-coding-agent";
import { type Color, foregroundAnsi, mixColors, parseColor } from "@earendil-works/pi-tui";
import { FG_END } from "../core/index.ts";

// ── Speed tiers ──────────────────────────────────────────────────────────────

export interface Tier {
	id: string;
	label: string;
	from: number;
	/** Hex for dark backgrounds (bright variant). For `ultra` this is the 256-color fallback. */
	dark: string;
	/** Hex for light backgrounds (deep variant). For `ultra` this is the 256-color fallback. */
	light: string;
}

export const TIERS: readonly Tier[] = [
	{ id: "slow", label: "Slow", from: 0, dark: "#ff6b57", light: "#d8482f" },
	{ id: "moderate", label: "Moderate", from: 40, dark: "#f5b944", light: "#b6791a" },
	{ id: "smooth", label: "Smooth", from: 70, dark: "#3ecf8e", light: "#0f9d6c" },
	{ id: "brisk", label: "Brisk", from: 150, dark: "#2dd4bf", light: "#087d74" },
	{ id: "fast", label: "Fast", from: 200, dark: "#38bdf8", light: "#0875a8" },
	{ id: "rapid", label: "Rapid", from: 300, dark: "#6d9fff", light: "#405fd0" },
	{ id: "veryFast", label: "Very fast", from: 500, dark: "#9b8cff", light: "#6249c6" },
	{ id: "extreme", label: "Extreme", from: 800, dark: "#bb86fc", light: "#8042bd" },
	{ id: "hyper", label: "Hyper", from: 1000, dark: "#d88cff", light: "#9638a8" },
	{ id: "ultra", label: "Ultra", from: 2000, dark: "#a78bfa", light: "#6746d2" },
];

const ULTRA_STOPS = {
	dark: ["#60a5fa", "#a78bfa", "#c084fc"],
	light: ["#3156cb", "#6746d2", "#9139bf"],
} satisfies Record<ThemeAppearance, readonly [string, string, string]>;

/** The tier whose range contains `tps`; non-finite input reads as the slowest tier. */
export function tierOf(tps: number): Tier {
	let found = TIERS[0]!;
	if (!Number.isFinite(tps)) return found;
	for (const t of TIERS) {
		if (tps < t.from) break;
		found = t;
	}
	return found;
}

const tierColors = new Map<string, Color>();

/** The tier's hex resolved to a `Color` for an appearance (cached per `(tier, appearance)`). */
export function tierColor(tier: Tier, appearance: ThemeAppearance): Color {
	const key = `${tier.id}|${appearance}`;
	let color = tierColors.get(key);
	if (!color) {
		color = parseColor(appearance === "light" ? tier.light : tier.dark);
		tierColors.set(key, color);
	}
	return color;
}

const sgrCache = new Map<string, string>();

/** Opening SGR for a tier in the theme's appearance and color mode (cached per `(tier, appearance, mode)`). */
export function tierAnsi(tier: Tier, theme: Theme): string {
	const appearance = theme.appearance;
	const mode = theme.getColorMode();
	const key = `${tier.id}|${appearance}|${mode}`;
	let sgr = sgrCache.get(key);
	if (!sgr) {
		sgr = foregroundAnsi(tierColor(tier, appearance), mode);
		sgrCache.set(key, sgr);
	}
	return sgr;
}

const stopsCache = new Map<ThemeAppearance, Color[]>();
function ultraStops(appearance: ThemeAppearance): Color[] {
	let stops = stopsCache.get(appearance);
	if (!stops) {
		stops = ULTRA_STOPS[appearance].map((h) => parseColor(h));
		stopsCache.set(appearance, stops);
	}
	return stops;
}

/** Per-character three-stop gradient in OKLCH (truecolor only; callers fall back to `tierAnsi` otherwise). With `bg`, each character is its own piece that opens and closes the background. */
export function gradient(text: string, theme: Theme, bg?: Color): string {
	const [a, b, c] = ultraStops(theme.appearance);
	const chars = [...text];
	const n = chars.length;
	if (n === 0) return "";
	const piece =
		bg === undefined
			? (color: Color, ch: string): string => `${foregroundAnsi(color, "truecolor")}${ch}`
			: (color: Color, ch: string): string => theme.style(ch, { fg: color, bg });
	if (n === 1) return piece(b, text) + (bg === undefined ? FG_END : "");
	let out = "";
	for (let i = 0; i < n; i++) {
		const t = i / (n - 1);
		const color = t < 0.5 ? mixColors(a, b, t * 2, "oklch") : mixColors(b, c, (t - 0.5) * 2, "oklch");
		out += piece(color, chars[i]);
	}
	return out + (bg === undefined ? FG_END : "");
}

/** Colors `text` by speed: flat tier color, or the ultra gradient when the terminal is truecolor. Empty text → empty string. With `bg`, the piece opens and closes its own background. */
export function paintTps(text: string, tps: number, theme: Theme, bg?: Color): string {
	if (text === "") return "";
	const tier = tierOf(tps);
	if (bg === undefined) {
		if (tier.id === "ultra" && theme.getColorMode() === "truecolor") return gradient(text, theme);
		return `${tierAnsi(tier, theme)}${text}${FG_END}`;
	}
	if (tier.id === "ultra" && theme.getColorMode() === "truecolor") return gradient(text, theme, bg);
	return theme.style(text, { fg: tierColor(tier, theme.appearance), bg });
}

/** `< 10` keeps one decimal; otherwise a rounded integer. */
export function fmtTps(v: number): string {
	return v < 10 ? v.toFixed(1) : String(Math.round(v));
}

/** A colored tps number, with the `✦` marker on the ultra tier; `width` right-aligns the digits (inside the colored piece). */
export function tpsNum(v: number, theme: Theme, bg?: Color, width = 0): string {
	return paintTps(`${fmtTps(v).padStart(width)}${tierOf(v).id === "ultra" ? "✦" : ""}`, v, theme, bg);
}

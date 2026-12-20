import type { ExtensionAPI, Theme, ThemeAppearance } from "@earendil-works/pi-coding-agent";
import { type Color, parseColor } from "@earendil-works/pi-tui";

// ── Thinking level ───────────────────────────────────────────────────────────

export type ThinkingLevel = ReturnType<ExtensionAPI["getThinkingLevel"]>;

/** pi's thinking levels, lowest first. */
const THINKING_LEVELS = [
	"off",
	"minimal",
	"low",
	"medium",
	"high",
	"xhigh",
	"max",
] as const satisfies readonly ThinkingLevel[];

export { THINKING_LEVELS };

/** Fails to compile when pi gains a level this file does not know about. */
export type AllLevelsListed = [Exclude<ThinkingLevel, (typeof THINKING_LEVELS)[number]>] extends [never] ? true : never;

/** The reasoning fields `ctx.model` carries; a structural subset, so tests can pass plain objects. */
export interface ReasoningCapable {
	reasoning?: boolean;
	thinkingLevelMap?: Partial<Record<ThinkingLevel, string | null>>;
}

/** Whether the model supports `level`: `xhigh` and `max` need an explicit mapping, and a `null` mapping opts a level out. Mirrors pi's `getSupportedThinkingLevels()` rule, kept here so the extension keeps pi-tui as its only runtime import. */
function supportsLevel(model: ReasoningCapable, level: ThinkingLevel): boolean {
	const mapped = model.thinkingLevelMap?.[level];
	return mapped !== null && ((level !== "xhigh" && level !== "max") || mapped !== undefined);
}

/**
 * The highest thinking level a model supports, or `undefined` when it does not reason. Kept here so the
 * extension keeps pi-tui as its only runtime import.
 */
export function topThinkingLevel(model: ReasoningCapable | undefined): ThinkingLevel | undefined {
	if (!model?.reasoning) return undefined;
	let top: ThinkingLevel = "off";
	for (const level of THINKING_LEVELS) if (supportsLevel(model, level)) top = level;
	return top;
}

/**
 * The lowest thinking level a model supports, or `undefined` when it does not reason or supports nothing.
 * Walks `THINKING_LEVELS` from the bottom under `supportsLevel`'s mapping rule, so the enhancement flow can ask a
 * model for as little reasoning as it can go.
 */
export function lowestThinkingLevel(model: ReasoningCapable | undefined): ThinkingLevel | undefined {
	if (!model?.reasoning) return undefined;
	for (const level of THINKING_LEVELS) if (supportsLevel(model, level)) return level;
	return undefined;
}

/** The top level's rainbow, sampled per character; deeper hues on light backgrounds. */
const RAINBOW = {
	dark: ["#c084fc", "#f472b6", "#fb923c", "#facc15", "#4ade80", "#22d3ee", "#60a5fa"].map(parseColor),
	light: ["#7c3aed", "#db2777", "#ea580c", "#ca8a04", "#16a34a", "#0891b2", "#2563eb"].map(parseColor),
} satisfies Record<ThemeAppearance, readonly Color[]>;

/** `text` with each character taking the nearest rainbow stop, so `(max)` reads as five distinct hues. `color` paints one character in any colour (a brush's `color`). */
export function rainbow(text: string, theme: Theme, color: (c: Color, t: string) => string): string {
	const stops = RAINBOW[theme.appearance];
	const chars = [...text];
	return chars
		.map((c, i) => color(stops[Math.round((i * (stops.length - 1)) / Math.max(1, chars.length - 1))]!, c))
		.join("");
}

import { THINKING_LEVELS, type ThinkingLevel } from "./thinking.ts";

// ── Config ────────────────────────────────────────────────────────────────────

export type TpsStatsSetting = "both" | "mu" | "p95" | "none";

/** `lowest` is not a pi level: it means "ask for as little reasoning as the model can go", resolved per model later. */
export type EnhanceThinking = "lowest" | ThinkingLevel;

interface AttentionConfig {
	enabled: boolean;
	sound: boolean;
	volume: number;
	title: boolean;
}

export type { AttentionConfig };

export interface EnhanceConfig {
	enabled: boolean;
	model: string;
	thinking: EnhanceThinking;
	context: { enabled: boolean; turns: number; maxChars: number };
	systemPrompt: string;
	promptFile: string;
}

interface DisplayConfig {
	/** `compact`: pi's built-in tools render as one line each. `off`: pi's own rendering. */
	tools: "compact" | "off";
	/** Whether the editor frame's working status reads `Thinking… Ns` while the model streams thinking. */
	thinking: boolean;
}

export type { DisplayConfig };

export interface Config {
	enabled: boolean;
	icons: "nerd" | "ascii";
	/** `blocks`: row 1 as tinted blocks joined by powerline separators. `plain`: text separated by spaces. */
	style: "blocks" | "plain";
	context: { warn: number; danger: number; barWidth: number };
	cache: { good: number; ok: number };
	tools: { maxGroups: number };
	tps: { enabled: boolean; sparkline: number; stats: TpsStatsSetting };
	attention: AttentionConfig;
	enhance: EnhanceConfig;
	display: DisplayConfig;
}

export const DEFAULTS: Config = {
	enabled: true,
	icons: "nerd",
	style: "blocks",
	context: { warn: 50, danger: 80, barWidth: 10 },
	cache: { good: 80, ok: 50 },
	tools: { maxGroups: 4 },
	tps: { enabled: true, sparkline: 12, stats: "both" },
	attention: { enabled: true, sound: true, volume: 100, title: true },
	enhance: {
		enabled: true,
		model: "",
		thinking: "lowest",
		context: { enabled: true, turns: 3, maxChars: 8000 },
		systemPrompt: "",
		promptFile: "",
	},
	display: { tools: "compact", thinking: true },
};

const RANGES = {
	"context.warn": [0, 100],
	"context.danger": [0, 100],
	"context.barWidth": [3, 20],
	"cache.good": [0, 100],
	"cache.ok": [0, 100],
	"tools.maxGroups": [1, 10],
	"tps.sparkline": [0, 24],
	"attention.volume": [0, 100],
	"enhance.context.turns": [1, 10],
	"enhance.context.maxChars": [1000, 20000],
} satisfies Record<string, readonly [number, number]>;

/** All numeric setting paths; a typo at a `num()` call site is a compile error. */
type NumPath = keyof typeof RANGES;

type Warnings = string[];

/** Every settings warning names the full `piPrism.` path, whether the helper received a short or full one. */
const configPath = (path: string): string =>
	path === "piPrism" || path.startsWith("piPrism.") ? path : `piPrism.${path}`;

/** `JSON.stringify` for warning messages, capped so a pathological value cannot flood the notify line. */
function show(v: unknown): string {
	const s = String(JSON.stringify(v));
	return s.length > 40 ? `${s.slice(0, 39)}…` : s;
}

function obj(raw: unknown, path: string, warnings: Warnings): Record<string, unknown> {
	if (raw === undefined) return {};
	if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) return raw as Record<string, unknown>;
	warnings.push(`${configPath(path)}: expected an object, got ${show(raw)}; ignored`);
	return {};
}

function num(raw: unknown, path: NumPath, def: number, warnings: Warnings): number {
	const [lo, hi] = RANGES[path];
	if (typeof raw === "number" && Number.isInteger(raw) && raw >= lo && raw <= hi) return raw;
	if (raw !== undefined)
		warnings.push(`${configPath(path)}: expected an integer ${lo}–${hi}, got ${show(raw)}; using ${def}`);
	return def;
}

function bool(raw: unknown, path: string, def: boolean, warnings: Warnings): boolean {
	if (typeof raw === "boolean") return raw;
	if (raw !== undefined) warnings.push(`${configPath(path)}: expected a boolean, got ${show(raw)}; using ${def}`);
	return def;
}

/** Free-text settings (a model id, a prompt file path) accept any string; only a non-string falls back to empty. */
function str(raw: unknown, path: string, warnings: Warnings): string {
	if (typeof raw === "string") return raw;
	if (raw !== undefined) warnings.push(`${configPath(path)}: expected a string, got ${show(raw)}; using ""`);
	return "";
}

function oneOf<T extends string>(
	raw: unknown,
	path: string,
	allowed: readonly [T, ...T[]],
	def: T,
	warnings: Warnings,
): T {
	if ((allowed as readonly unknown[]).includes(raw)) return raw as T;
	if (raw !== undefined)
		warnings.push(
			`${configPath(path)}: expected ${allowed.map((a) => `"${a}"`).join(" or ")}, got ${show(raw)}; using "${def}"`,
		);
	return def;
}

/** Validates the `piPrism` settings namespace. Unknown keys are ignored; invalid values fall back to defaults with a warning. */
export function loadConfig(raw: unknown): { cfg: Config; warnings: Warnings } {
	const warnings: Warnings = [];
	const r = obj(raw, "piPrism", warnings);
	const contextRaw = obj(r.context, "piPrism.context", warnings);
	const cacheRaw = obj(r.cache, "piPrism.cache", warnings);
	const tools = obj(r.tools, "piPrism.tools", warnings);
	const tps = obj(r.tps, "piPrism.tps", warnings);
	const attention = obj(r.attention, "piPrism.attention", warnings);
	const enhance = obj(r.enhance, "piPrism.enhance", warnings);
	const enhanceCtx = obj(enhance.context, "piPrism.enhance.context", warnings);
	const display = obj(r.display, "piPrism.display", warnings);
	const context = {
		warn: num(contextRaw.warn, "context.warn", DEFAULTS.context.warn, warnings),
		danger: num(contextRaw.danger, "context.danger", DEFAULTS.context.danger, warnings),
		barWidth: num(contextRaw.barWidth, "context.barWidth", DEFAULTS.context.barWidth, warnings),
	};
	// An inverted pair would silently disable the middle band (danger is tested before warn): the defaults are safer.
	if (context.warn > context.danger) {
		warnings.push(
			`piPrism.context: warn (${context.warn}) is above danger (${context.danger}); using ${DEFAULTS.context.warn} / ${DEFAULTS.context.danger}`,
		);
		context.warn = DEFAULTS.context.warn;
		context.danger = DEFAULTS.context.danger;
	}
	const cache = {
		good: num(cacheRaw.good, "cache.good", DEFAULTS.cache.good, warnings),
		ok: num(cacheRaw.ok, "cache.ok", DEFAULTS.cache.ok, warnings),
	};
	if (cache.good < cache.ok) {
		warnings.push(
			`piPrism.cache: good (${cache.good}) is below ok (${cache.ok}); using ${DEFAULTS.cache.good} / ${DEFAULTS.cache.ok}`,
		);
		cache.good = DEFAULTS.cache.good;
		cache.ok = DEFAULTS.cache.ok;
	}
	return {
		cfg: {
			enabled: bool(r.enabled, "piPrism.enabled", DEFAULTS.enabled, warnings),
			icons: oneOf(r.icons, "piPrism.icons", ["nerd", "ascii"], DEFAULTS.icons, warnings),
			style: oneOf(r.style, "piPrism.style", ["blocks", "plain"], DEFAULTS.style, warnings),
			context,
			cache,
			tools: { maxGroups: num(tools.maxGroups, "tools.maxGroups", DEFAULTS.tools.maxGroups, warnings) },
			tps: {
				enabled: bool(tps.enabled, "piPrism.tps.enabled", DEFAULTS.tps.enabled, warnings),
				sparkline: num(tps.sparkline, "tps.sparkline", DEFAULTS.tps.sparkline, warnings),
				stats: oneOf(tps.stats, "piPrism.tps.stats", ["both", "mu", "p95", "none"], DEFAULTS.tps.stats, warnings),
			},
			attention: {
				enabled: bool(attention.enabled, "piPrism.attention.enabled", DEFAULTS.attention.enabled, warnings),
				sound: bool(attention.sound, "piPrism.attention.sound", DEFAULTS.attention.sound, warnings),
				volume: num(attention.volume, "attention.volume", DEFAULTS.attention.volume, warnings),
				title: bool(attention.title, "piPrism.attention.title", DEFAULTS.attention.title, warnings),
			},
			enhance: {
				enabled: bool(enhance.enabled, "piPrism.enhance.enabled", DEFAULTS.enhance.enabled, warnings),
				// Trim once at config load so model resolution, /prism enhance status and PrismCard agree on blank refs.
				model: str(enhance.model, "piPrism.enhance.model", warnings).trim(),
				thinking: oneOf(
					enhance.thinking,
					"piPrism.enhance.thinking",
					["lowest", ...THINKING_LEVELS],
					DEFAULTS.enhance.thinking,
					warnings,
				),
				context: {
					enabled: bool(
						enhanceCtx.enabled,
						"piPrism.enhance.context.enabled",
						DEFAULTS.enhance.context.enabled,
						warnings,
					),
					turns: num(enhanceCtx.turns, "enhance.context.turns", DEFAULTS.enhance.context.turns, warnings),
					maxChars: num(
						enhanceCtx.maxChars,
						"enhance.context.maxChars",
						DEFAULTS.enhance.context.maxChars,
						warnings,
					),
				},
				systemPrompt: str(enhance.systemPrompt, "piPrism.enhance.systemPrompt", warnings),
				promptFile: str(enhance.promptFile, "piPrism.enhance.promptFile", warnings),
			},
			display: {
				tools: oneOf(display.tools, "piPrism.display.tools", ["compact", "off"], DEFAULTS.display.tools, warnings),
				thinking: bool(display.thinking, "piPrism.display.thinking", DEFAULTS.display.thinking, warnings),
			},
		},
		warnings,
	};
}

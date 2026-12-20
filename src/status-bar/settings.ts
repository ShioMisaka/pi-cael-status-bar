import { bool, defineTable, int, localized as L, oneOf, resolveTable, type SettingsOf } from "../core/index.ts";

/**
 * The status bar's declaration table: the one place its settings exist, from which validation, the panel
 * and the generated docs all derive. The `legacy` paths are the old `piPrism.*` keys — leaf for leaf the
 * names the pre-Cael status bar read — which the engine falls back to when the new key is unset in the
 * same scope, and which `migrate` copies to their new keys.
 */
export const STATUS_BAR_TABLE = defineTable({
	id: "statusBar",
	title: L("Status bar", "状态栏"),
	summary: L(
		"Pi's three-row status bar with a ten-tier tokens-per-second meter.",
		"pi 的三行状态栏，带十档每秒 token 数仪表。",
	),
	constraints: [
		{
			keys: ["context.warn", "context.danger"],
			holds: "at-most",
			message: L(
				"context.warn is above context.danger; both fell back to their defaults.",
				"context.warn 高于 context.danger；两者都退回默认值。",
			),
		},
		{
			keys: ["cache.ok", "cache.good"],
			holds: "at-most",
			message: L(
				"cache.ok is above cache.good; both fell back to their defaults.",
				"cache.ok 高于 cache.good；两者都退回默认值。",
			),
		},
	],
	settings: [
		bool({
			key: "enabled",
			default: true,
			legacy: ["enabled"],
			label: L("Enabled", "开关"),
			description: L(
				"The master switch: off hands the footer straight back to pi.",
				"总开关：关闭后立即把页脚还给 pi。",
			),
		}),
		oneOf({
			key: "icons",
			default: "nerd",
			options: ["nerd", "ascii"],
			legacy: ["icons"],
			label: L("Icons", "图标"),
			description: L("Nerd Font glyphs or plain ASCII across the bar.", "状态栏用 Nerd Font 字形还是纯 ASCII。"),
		}),
		oneOf({
			key: "style",
			default: "blocks",
			options: ["blocks", "plain"],
			legacy: ["style"],
			label: L("Style", "样式"),
			description: L(
				"Tinted blocks or plain text; ascii icons always render plain.",
				"色块还是纯文本；ascii 图标下始终渲染为纯文本。",
			),
		}),
		int({
			key: "context.warn",
			default: 50,
			range: { min: 0, max: 100, step: 5 },
			legacy: ["context.warn"],
			label: L("Context warning", "上下文警告"),
			description: L(
				"Percent where the context bar takes the warning color; at most context.danger.",
				"上下文占比达到这一百分比时进度条变为警告色；不得高于 context.danger。",
			),
		}),
		int({
			key: "context.danger",
			default: 80,
			range: { min: 0, max: 100, step: 5 },
			legacy: ["context.danger"],
			label: L("Context danger", "上下文危险"),
			description: L(
				"Percent where the context bar takes the danger color.",
				"上下文占比达到这一百分比时进度条变为危险色。",
			),
		}),
		int({
			key: "context.barWidth",
			default: 10,
			range: { min: 3, max: 20, step: 1 },
			legacy: ["context.barWidth"],
			label: L("Context bar width", "上下文条宽"),
			description: L("Cells the context bar takes on row 1.", "上下文进度条在第 1 行占的格数。"),
		}),
		int({
			key: "cache.good",
			default: 80,
			range: { min: 0, max: 100, step: 5 },
			legacy: ["cache.good"],
			label: L("Cache good", "缓存良好"),
			description: L(
				"Percent where the cache rate is drawn as good; at least cache.ok.",
				"缓存命中率视为良好的百分比；不得低于 cache.ok。",
			),
		}),
		int({
			key: "cache.ok",
			default: 50,
			range: { min: 0, max: 100, step: 5 },
			legacy: ["cache.ok"],
			label: L("Cache ok", "缓存尚可"),
			description: L("Percent where the cache rate is still drawn as ok.", "缓存命中率视为尚可的百分比。"),
		}),
		int({
			key: "tools.maxGroups",
			default: 4,
			range: { min: 1, max: 10, step: 1 },
			legacy: ["tools.maxGroups"],
			label: L("Max tool groups", "工具组上限"),
			description: L(
				"Tool groups row 2 lists before it folds into a count.",
				"第 2 行最多列出的工具组数，超出的折叠为计数。",
			),
		}),
		bool({
			key: "tps.enabled",
			default: true,
			legacy: ["tps.enabled"],
			label: L("Tps", "每秒 token 数"),
			description: L("The tokens-per-second meter on row 1.", "第 1 行右侧的每秒 token 数仪表。"),
		}),
		int({
			key: "tps.sparkline",
			default: 12,
			range: { min: 0, max: 24, step: 1 },
			legacy: ["tps.sparkline"],
			label: L("Sparkline", "迷你图"),
			description: L("Samples the tps sparkline keeps; 0 hides it.", "每秒 token 数迷你图保留的样本数；0 为隐藏。"),
		}),
		oneOf({
			key: "tps.stats",
			default: "both",
			options: ["both", "mu", "p95", "none"],
			legacy: ["tps.stats"],
			label: L("Stats", "统计值"),
			description: L(
				"Which tps statistics the meter labels: mean, p95, both or none.",
				"仪表标注哪些统计值：均值、p95、两者或都不标。",
			),
		}),
	],
});

export type StatusBarConfig = SettingsOf<typeof STATUS_BAR_TABLE>;

/**
 * The table's own defaults, resolved once: the pure modules' tests start here rather than at a
 * hand-copied literal that could drift from the rows above.
 */
export const DEFAULTS: StatusBarConfig = resolveTable(STATUS_BAR_TABLE, []).values;

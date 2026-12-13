import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, loadConfig } from "../src/config.ts";

test("loadConfig: undefined → defaults, no warnings", () => {
	const r = loadConfig(undefined);
	assert.equal(r.cfg.enabled, true);
	assert.equal(r.cfg.icons, "nerd");
	assert.equal(r.cfg.style, "blocks");
	assert.deepEqual(r.cfg.context, { warn: 50, danger: 80, barWidth: 10 });
	assert.deepEqual(r.cfg.cache, { good: 80, ok: 50 });
	assert.deepEqual(r.cfg.tools, { maxGroups: 4 });
	assert.deepEqual(r.cfg.tps, { enabled: true, sparkline: 12, stats: "both" });
	assert.deepEqual(r.cfg.attention, { enabled: true, sound: true, volume: 100, title: true });
	assert.deepEqual(r.cfg.enhance, {
		enabled: true,
		model: "",
		thinking: "lowest",
		context: { enabled: true, turns: 3, maxChars: 8000 },
		systemPrompt: "",
		promptFile: "",
	});
	assert.deepEqual(r.cfg.display, { tools: "compact", thinking: true });
	assert.deepEqual(r.warnings, []);
});

test("loadConfig: valid values pass through and missing keys keep defaults", () => {
	const r = loadConfig({
		enabled: false,
		icons: "ascii",
		style: "plain",
		context: { warn: 60, barWidth: 6 },
		cache: { good: 90 },
		tools: { maxGroups: 2 },
		tps: { sparkline: 0, stats: "p95" },
		attention: { sound: false, volume: 40 },
		enhance: { model: "zai/glm-5.3-air", thinking: "low", context: { turns: 5 } },
		display: { tools: "off", thinking: false },
	});
	assert.deepEqual(r.cfg, {
		enabled: false,
		icons: "ascii",
		style: "plain",
		context: { warn: 60, danger: 80, barWidth: 6 },
		cache: { good: 90, ok: 50 },
		tools: { maxGroups: 2 },
		tps: { enabled: true, sparkline: 0, stats: "p95" },
		attention: { enabled: true, sound: false, volume: 40, title: true },
		enhance: {
			enabled: true,
			model: "zai/glm-5.3-air",
			thinking: "low",
			context: { enabled: true, turns: 5, maxChars: 8000 },
			systemPrompt: "",
			promptFile: "",
		},
		display: { tools: "off", thinking: false },
	});
	assert.deepEqual(r.warnings, []);
});

test("loadConfig: wrong types and out-of-range values fall back with one warning each; unknown keys ignored", () => {
	const r = loadConfig({
		enabled: "yes",
		icons: "emoji",
		context: { warn: 101, barWidth: 2.5 },
		cache: [],
		tps: { sparkline: 25, stats: "nope" },
		attention: { enabled: 1, volume: 101, title: "yes" },
		enhance: { model: 42, thinking: "ultra", context: { turns: 0 } },
		display: { tools: "all", thinking: 1 },
		bogus: 1,
	});
	assert.equal(r.cfg.enabled, true);
	assert.equal(r.cfg.icons, "nerd");
	assert.deepEqual(r.cfg.context, { warn: 50, danger: 80, barWidth: 10 });
	assert.deepEqual(r.cfg.cache, { good: 80, ok: 50 });
	assert.deepEqual(r.cfg.tools, { maxGroups: 4 });
	assert.deepEqual(r.cfg.tps, { enabled: true, sparkline: 12, stats: "both" });
	assert.deepEqual(r.cfg.attention, { enabled: true, sound: true, volume: 100, title: true });
	assert.deepEqual(r.cfg.enhance, DEFAULTS.enhance);
	assert.deepEqual(r.cfg.display, { tools: "compact", thinking: true });
	assert.equal(r.warnings.length, 15);
	assert.ok(r.warnings.some((w) => w.includes("piPrism.icons")));
	assert.ok(r.warnings.some((w) => w.includes("piPrism.cache")));
	assert.ok(r.warnings.some((w) => w.includes("piPrism.attention.volume")));
	assert.ok(r.warnings.some((w) => w.includes("piPrism.enhance.thinking")));
	assert.ok(r.warnings.some((w) => w.includes("piPrism.enhance.model")));
	assert.ok(r.warnings.some((w) => w.includes("piPrism.display.tools")));
	assert.ok(r.warnings.every((w) => w.startsWith("piPrism.")));
	assert.ok(r.warnings.every((w) => !w.includes("bogus")));
});

test("loadConfig: display.tools is compact or off, display.thinking is a boolean; a non-object namespace is ignored", () => {
	const r = loadConfig({ display: { tools: "all", thinking: 1 } });
	assert.deepEqual(r.warnings, [
		'piPrism.display.tools: expected "compact" or "off", got "all"; using "compact"',
		"piPrism.display.thinking: expected a boolean, got 1; using true",
	]);
	assert.deepEqual(loadConfig({ display: "nope" }).warnings, [
		'piPrism.display: expected an object, got "nope"; ignored',
	]);
});

test("loadConfig: every setting is validated — an invalid value on any path warns and falls back", () => {
	// Walks the defaults, so a setting added below without a validator fails here.
	const leaves = (o: object, prefix = ""): string[] =>
		Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? leaves(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
	// Free-text settings accept any string, so "__invalid__" is a valid value for them; the invalid case there is a non-string.
	const FREE_TEXT = ["enhance.model", "enhance.systemPrompt", "enhance.promptFile"];
	const poisoned = (path: string, value: unknown) => {
		const bad: Record<string, unknown> = {};
		let node: Record<string, unknown> = bad;
		const parts = path.split(".");
		for (const p of parts.slice(0, -1)) node = node[p] = {} as Record<string, unknown>;
		node[parts.at(-1)!] = value;
		return loadConfig(bad);
	};
	for (const path of leaves(DEFAULTS).filter((p) => !FREE_TEXT.includes(p))) {
		const r = poisoned(path, "__invalid__");
		assert.ok(
			r.warnings.some((w) => w.startsWith(`piPrism.${path}`)),
			`${path} warns`,
		);
		assert.deepEqual(r.cfg, DEFAULTS, `${path} falls back`);
	}
	for (const path of FREE_TEXT) {
		const r = poisoned(path, 42);
		assert.ok(
			r.warnings.some((w) => w.startsWith(`piPrism.${path}`)),
			`${path} warns`,
		);
		assert.deepEqual(r.cfg, DEFAULTS, `${path} falls back`);
	}
	assert.deepEqual(loadConfig({ style: "boxed" }).warnings, [
		'piPrism.style: expected "blocks" or "plain", got "boxed"; using "blocks"',
	]);
});

test("loadConfig: enhance.thinking accepts lowest and every pi level, and rejects anything else", () => {
	for (const thinking of ["lowest", "off", "minimal", "low", "medium", "high", "xhigh", "max"] as const) {
		assert.equal(loadConfig({ enhance: { thinking } }).cfg.enhance.thinking, thinking);
	}
	const r = loadConfig({ enhance: { thinking: "none" } });
	assert.equal(r.cfg.enhance.thinking, "lowest");
	assert.deepEqual(r.warnings, [
		'piPrism.enhance.thinking: expected "lowest" or "off" or "minimal" or "low" or "medium" or "high" or "xhigh" or "max", got "none"; using "lowest"',
	]);
});

test("loadConfig: context bounds are inclusive", () => {
	assert.equal(loadConfig({ enhance: { context: { turns: 1 } } }).cfg.enhance.context.turns, 1);
	assert.equal(loadConfig({ enhance: { context: { turns: 10 } } }).cfg.enhance.context.turns, 10);
	assert.equal(loadConfig({ enhance: { context: { maxChars: 1000 } } }).cfg.enhance.context.maxChars, 1000);
	assert.equal(loadConfig({ enhance: { context: { maxChars: 20000 } } }).cfg.enhance.context.maxChars, 20000);
	const below = loadConfig({ enhance: { context: { turns: 0, maxChars: 999 } } });
	assert.deepEqual(below.cfg.enhance.context, { enabled: true, turns: 3, maxChars: 8000 });
	assert.deepEqual(below.warnings, [
		"piPrism.enhance.context.turns: expected an integer 1–10, got 0; using 3",
		"piPrism.enhance.context.maxChars: expected an integer 1000–20000, got 999; using 8000",
	]);
	const above = loadConfig({ enhance: { context: { turns: 11, maxChars: 20001 } } });
	assert.deepEqual(above.cfg.enhance.context, { enabled: true, turns: 3, maxChars: 8000 });
	assert.deepEqual(above.warnings, [
		"piPrism.enhance.context.turns: expected an integer 1–10, got 11; using 3",
		"piPrism.enhance.context.maxChars: expected an integer 1000–20000, got 20001; using 8000",
	]);
});

test("loadConfig: a non-object namespace → one warning and full defaults", () => {
	for (const bad of [null, "piPrism", 42, []]) {
		const r = loadConfig(bad);
		assert.deepEqual(r.cfg, DEFAULTS);
		assert.equal(r.warnings.length, 1);
		assert.ok(r.warnings[0]!.startsWith("piPrism: expected an object"));
	}
});

test("loadConfig: inverted threshold pairs fall back to the default pair with a warning; equal thresholds are allowed", () => {
	const r = loadConfig({ context: { warn: 90, danger: 80, barWidth: 6 }, cache: { good: 50, ok: 80 } });
	assert.deepEqual(r.cfg.context, { warn: 50, danger: 80, barWidth: 6 });
	assert.deepEqual(r.cfg.cache, { good: 80, ok: 50 });
	assert.deepEqual(r.warnings, [
		"piPrism.context: warn (90) is above danger (80); using 50 / 80",
		"piPrism.cache: good (50) is below ok (80); using 80 / 50",
	]);
	assert.deepEqual(loadConfig({ context: { warn: 80, danger: 80 }, cache: { good: 50, ok: 50 } }).warnings, []);
});

test("loadConfig: tps.sparkline accepts 0 (no bars) and rejects 25; tps.stats falls back to both", () => {
	assert.deepEqual(loadConfig({ tps: { sparkline: 0, stats: "none" } }).cfg.tps, {
		enabled: true,
		sparkline: 0,
		stats: "none",
	});
	const r = loadConfig({ tps: { sparkline: 25, stats: "avg" } });
	assert.deepEqual(r.cfg.tps, DEFAULTS.tps);
	assert.deepEqual(r.warnings, [
		"piPrism.tps.sparkline: expected an integer 0–24, got 25; using 12",
		'piPrism.tps.stats: expected "both" or "mu" or "p95" or "none", got "avg"; using "both"',
	]);
});

test("loadConfig: enhance.model trims outer whitespace and treats whitespace-only strings as unset without warnings", () => {
	const blank = loadConfig({ enhance: { model: "   \t " } });
	assert.equal(blank.cfg.enhance.model, "");
	assert.deepEqual(blank.warnings, []);
	const padded = loadConfig({ enhance: { model: "  zai/glm-5.4  " } });
	assert.equal(padded.cfg.enhance.model, "zai/glm-5.4");
	assert.deepEqual(padded.warnings, []);
});

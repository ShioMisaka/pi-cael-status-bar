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
		bogus: 1,
	});
	assert.equal(r.cfg.enabled, true);
	assert.equal(r.cfg.icons, "nerd");
	assert.deepEqual(r.cfg.context, { warn: 50, danger: 80, barWidth: 10 });
	assert.deepEqual(r.cfg.cache, { good: 80, ok: 50 });
	assert.deepEqual(r.cfg.tools, { maxGroups: 4 });
	assert.deepEqual(r.cfg.tps, { enabled: true, sparkline: 12, stats: "both" });
	assert.deepEqual(r.cfg.attention, { enabled: true, sound: true, volume: 100, title: true });
	assert.equal(r.warnings.length, 10);
	assert.ok(r.warnings.some((w) => w.includes("piPrism.icons")));
	assert.ok(r.warnings.some((w) => w.includes("piPrism.cache")));
	assert.ok(r.warnings.some((w) => w.includes("piPrism.attention.volume")));
	assert.ok(r.warnings.every((w) => w.startsWith("piPrism.")));
	assert.ok(r.warnings.every((w) => !w.includes("bogus")));
});

test("loadConfig: every setting is validated — an invalid value on any path warns and falls back", () => {
	// Walks the defaults, so a setting added below without a validator fails here.
	const leaves = (o: object, prefix = ""): string[] =>
		Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? leaves(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
	for (const path of leaves(DEFAULTS)) {
		const bad: Record<string, unknown> = {};
		let at: Record<string, unknown> = bad;
		const parts = path.split(".");
		for (const p of parts.slice(0, -1)) at = at[p] = {} as Record<string, unknown>;
		at[parts.at(-1)!] = "__invalid__";
		const r = loadConfig(bad);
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

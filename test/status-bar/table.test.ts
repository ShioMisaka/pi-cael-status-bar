import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { tableProblems } from "../../src/core/index.ts";
import { STATUS_BAR_TABLE } from "../../src/status-bar/index.ts";
import { PLUGIN_VERSION } from "../../src/version.ts";

/** The one row of the table, or a failed assertion: every lookup below names a key the requirements list. */
const rowOf = (key: string) => {
	const row = STATUS_BAR_TABLE.settings.find((def) => def.key === key);
	assert.ok(row, `${key} is declared`);
	return row;
};

test("version: PLUGIN_VERSION is the package version", () => {
	const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
	assert.equal(PLUGIN_VERSION, pkg.version);
});

test("table: statusBar matches section I of the requirements and declares both pair constraints", () => {
	assert.deepEqual(tableProblems(STATUS_BAR_TABLE), []);
	assert.equal(STATUS_BAR_TABLE.id, "statusBar");
	// Twelve rows, in the order the requirements list them, each carrying the old `piPrism.*` path it
	// falls back to (the leaf names never changed in the move).
	assert.deepEqual(
		STATUS_BAR_TABLE.settings.map((def) => [def.key, def.type, def.default, def.legacy]),
		[
			["enabled", "boolean", true, ["enabled"]],
			["icons", "enum", "nerd", ["icons"]],
			["style", "enum", "blocks", ["style"]],
			["context.warn", "integer", 50, ["context.warn"]],
			["context.danger", "integer", 80, ["context.danger"]],
			["context.barWidth", "integer", 10, ["context.barWidth"]],
			["cache.good", "integer", 80, ["cache.good"]],
			["cache.ok", "integer", 50, ["cache.ok"]],
			["tools.maxGroups", "integer", 4, ["tools.maxGroups"]],
			["tps.enabled", "boolean", true, ["tps.enabled"]],
			["tps.sparkline", "integer", 12, ["tps.sparkline"]],
			["tps.stats", "enum", "both", ["tps.stats"]],
		],
	);
	// Percentages step by 5, every other integer by 1; the ranges are the old repository's.
	assert.deepEqual(rowOf("context.warn").range, { min: 0, max: 100, step: 5 });
	assert.deepEqual(rowOf("context.danger").range, { min: 0, max: 100, step: 5 });
	assert.deepEqual(rowOf("context.barWidth").range, { min: 3, max: 20, step: 1 });
	assert.deepEqual(rowOf("cache.good").range, { min: 0, max: 100, step: 5 });
	assert.deepEqual(rowOf("cache.ok").range, { min: 0, max: 100, step: 5 });
	assert.deepEqual(rowOf("tools.maxGroups").range, { min: 1, max: 10, step: 1 });
	assert.deepEqual(rowOf("tps.sparkline").range, { min: 0, max: 24, step: 1 });
	assert.deepEqual(rowOf("icons").options, ["nerd", "ascii"]);
	assert.deepEqual(rowOf("style").options, ["blocks", "plain"]);
	assert.deepEqual(rowOf("tps.stats").options, ["both", "mu", "p95", "none"]);
	// The two pairs the old loader guarded by hand, now declared: warn at most danger, ok at most good.
	assert.deepEqual(
		STATUS_BAR_TABLE.constraints.map((constraint) => [constraint.keys, constraint.holds]),
		[
			[["context.warn", "context.danger"], "at-most"],
			[["cache.ok", "cache.good"], "at-most"],
		],
	);
});

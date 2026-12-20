import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { fit } from "../../src/core/index.ts";
import { row2 } from "../../src/rows/row2.ts";
import { DEFAULTS } from "../../src/status-bar/index.ts";
import { newToolState } from "../../src/tools.ts";
import { toolFixture } from "../support/fixtures.ts";
import { plain, T } from "../support/theme.ts";

test("row2: wraps toolSeg; empty when no tools", () => {
	assert.deepEqual(row2(newToolState(), DEFAULTS, T, 0, { agents: 0, workflows: 0 }), []);
	assert.equal(
		plain(fit(row2(toolFixture(), DEFAULTS, T, 0, { agents: 0, workflows: 0 }), 999, " · ")),
		"󱁤  ✓ bash ×2 · ✓ web-search-prime_web_search_prime ×1 · ✗ bash ×1",
	);
});
test("row2: running subagents and workflows follow the tool groups, pluralized, iconless under ascii", () => {
	const line = (counts: { agents: number; workflows: number }, cfg = DEFAULTS) =>
		plain(fit(row2(toolFixture(), cfg, T, 0, counts), 999, " · "));
	assert.equal(line({ agents: 0, workflows: 0 }), "󱁤  ✓ bash ×2 · ✓ web-search-prime_web_search_prime ×1 · ✗ bash ×1");
	assert.equal(
		line({ agents: 2, workflows: 1 }),
		"󱁤  ✓ bash ×2 · ✓ web-search-prime_web_search_prime ×1 · ✗ bash ×1 ·  2 agents ·  1 workflow",
	);
	assert.equal(
		line({ agents: 1, workflows: 0 }),
		"󱁤  ✓ bash ×2 · ✓ web-search-prime_web_search_prime ×1 · ✗ bash ×1 ·  1 agent",
	);
	assert.equal(
		line({ agents: 1, workflows: 2 }, { ...DEFAULTS, icons: "ascii" }),
		"✓ bash ×2 · ✓ web-search-prime_web_search_prime ×1 · ✗ bash ×1 · 1 agent · 2 workflows",
	);
	assert.deepEqual(
		row2(newToolState(), DEFAULTS, T, 0, { agents: 2, workflows: 1 }).map((s) => s.pri),
		[60, 60],
	);
});

test("row2: a narrow row drops the subagent counts before it shortens the tool groups", () => {
	const segs = row2(toolFixture(), DEFAULTS, T, 0, { agents: 1, workflows: 0 });
	const tools = plain(fit(row2(toolFixture(), DEFAULTS, T, 0, { agents: 0, workflows: 0 }), 999, " · "));
	const full = plain(fit(segs, 999, " · "));
	assert.equal(plain(fit(segs, visibleWidth(full) - 1, " · ")), tools);
});

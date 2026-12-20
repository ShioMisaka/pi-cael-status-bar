import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { fit } from "../../src/core/index.ts";
import { row3 } from "../../src/rows/row3.ts";
import { newRun, type RunState } from "../../src/rows/state.ts";
import type { SessStats } from "../../src/session.ts";
import { DEFAULTS } from "../../src/status-bar/index.ts";
import { paint, plain, RUN, T, TOK, TOOLS, UP } from "../support/theme.ts";

const run3: RunState = { status: "done", startMs: 0, endMs: 204_000, turns: 13 };
const sess3: SessStats = {
	startMs: 1_000_000 - 2 * 3_600_000 - 32 * 60_000,
	toolCalls: 84,
	tokens: 3_900_000,
	toolResultTokens: 0,
	cacheHit: 98,
};
const HEAD = `${RUN}  ✓ 3m 24s`;

test("row3: full render and the drop order — tokens, tools, session age, turns, cache, then the sticky head", () => {
	const r = row3({ run: run3, cacheHit: 98, sess: sess3 }, DEFAULTS, T, 1_000_000);
	const expected = [
		`${HEAD} · cache 98% · turns 13 · ${UP} 2h 32m · ${TOOLS} 84 · ${TOK} 3.9M`,
		`${HEAD} · cache 98% · turns 13 · ${UP} 2h 32m · ${TOOLS} 84`,
		`${HEAD} · cache 98% · turns 13 · ${UP} 2h 32m`,
		`${HEAD} · cache 98% · turns 13`,
		`${HEAD} · cache 98%`,
		HEAD,
	];
	let w = 999;
	for (const e of expected) {
		assert.equal(plain(fit(r, w, " · ")), e);
		w = visibleWidth(e) - 1;
	}
	assert.ok(plain(fit(r, w, " · ")).endsWith("…"), "truncated inside the sticky head, never wider than asked");
});

test("row3: idle shows only the row icon; ascii icons", () => {
	assert.deepEqual(
		row3({ run: newRun(), cacheHit: null, sess: null }, DEFAULTS, T, 0).map((s) => plain(s.text)),
		[RUN],
	);
	const ascii = row3(
		{ run: { ...run3, turns: 1 }, cacheHit: 98, sess: { ...sess3, startMs: 0 } },
		{ ...DEFAULTS, icons: "ascii" },
		T,
		0,
	);
	assert.equal(plain(fit(ascii, 999, " · ")), "✓ 3m 24s · cache 98% · turns 1 · up 0.0s · tools 84 · tok 3.9M");
});

test("row3: a cancelled run ends as ✗", () => {
	assert.deepEqual(
		row3({ run: { ...newRun(), status: "cancelled", endMs: 1500 }, cacheHit: null, sess: null }, DEFAULTS, T, 0).map(
			(s) => plain(s.text),
		),
		[`${RUN}  ✗ 1.5s`],
	);
});

test("row3: cache hit colors follow the good/ok thresholds, applied to the rounded value shown", () => {
	const seg = (cacheHit: number) => row3({ run: newRun(), cacheHit, sess: null }, DEFAULTS, T, 0)[1]!.text;
	assert.ok(seg(80).includes(paint("success", "80%")));
	assert.ok(seg(79.9).includes(paint("success", "80%")));
	assert.ok(seg(79.4).includes(paint("warning", "79%")));
	assert.ok(seg(50).includes(paint("warning", "50%")));
	assert.ok(seg(49.4).includes(paint("error", "49%")));
});

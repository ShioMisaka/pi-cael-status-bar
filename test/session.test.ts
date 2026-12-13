import assert from "node:assert/strict";
import { test } from "node:test";
import { sessionStats, subagentTokens } from "../src/session.ts";

test("sessionStats: empty → zeros and nulls", () => {
	assert.deepEqual(sessionStats([], undefined, 1000), {
		startMs: null,
		toolCalls: 0,
		tokens: 0,
		toolResultTokens: 0,
		cacheHit: null,
	});
});

test("sessionStats: sums usage across entry kinds, counts toolResults, keeps the last assistant's cache hit", () => {
	const now = Date.parse("2026-12-01T12:00:00Z");
	const entries = [
		{
			type: "message",
			message: { role: "assistant", usage: { input: 100, output: 20, cacheRead: 300, cacheWrite: 0 } },
		},
		{ type: "message", message: { role: "toolResult", usage: { input: 0, output: 5 } } },
		{ type: "usage", usage: { input: 50 } },
		{ type: "compaction", usage: { input: 10, cacheRead: 10 } },
		{ type: "branch_summary", usage: { input: 7 } },
		{ type: "message", message: { role: "toolResult" } },
		{ type: "message", message: { role: "user" } },
		{ type: "message", message: { role: "assistant", usage: { input: 10, output: 1, cacheRead: 0, cacheWrite: 0 } } },
	];
	assert.deepEqual(sessionStats(entries, "2026-12-01T10:00:00Z", now), {
		startMs: Date.parse("2026-12-01T10:00:00Z"),
		toolCalls: 2,
		tokens: 513,
		toolResultTokens: 5,
		cacheHit: 0,
	});
	assert.equal(sessionStats(entries.slice(0, 1), undefined, now).cacheHit, 75);
});

test("sessionStats: garbage usage is ignored (zero prompt → null cache hit); invalid or far-future timestamps → null", () => {
	const garbage = [{ type: "message", message: { role: "assistant", usage: { input: "x", output: -1 } } }];
	assert.equal(sessionStats(garbage, undefined, 0).tokens, 0);
	assert.equal(sessionStats(garbage, undefined, 0).cacheHit, null);
	assert.equal(sessionStats([], "nope", 1000).startMs, null);
	assert.equal(sessionStats([], new Date(5000).toISOString(), 1000).startMs, 5000);
	assert.equal(sessionStats([], new Date(100_000).toISOString(), 1000).startMs, null);
});

test("subagentTokens: totalTokens when it is a non-negative finite number, else the sum of the numeric parts; anything else is 0", () => {
	assert.equal(subagentTokens({ usage: { totalTokens: 5, input: 1, output: 2 } }), 5);
	assert.equal(subagentTokens({ usage: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4 } }), 10);
	assert.equal(subagentTokens({ usage: { input: "x", cacheRead: 2 } }), 2);
	assert.equal(subagentTokens({ usage: { totalTokens: -3 } }), 0);
	assert.equal(subagentTokens({ usage: { totalTokens: Number.POSITIVE_INFINITY } }), 0);
	assert.equal(subagentTokens({ usage: { totalTokens: Number.NaN } }), 0);
	assert.equal(subagentTokens({}), 0);
	assert.equal(subagentTokens(undefined), 0);
});

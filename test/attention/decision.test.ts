import assert from "node:assert/strict";
import { test } from "node:test";
import {
	baseTitle,
	beginRun,
	initialState,
	noteAssistantStopReason,
	parseVolume,
	settle,
	titleFor,
} from "../../src/attention/decision.ts";

test("decision: baseTitle formats pi title with and without a session name", () => {
	assert.equal(baseTitle(undefined, "/home/me/proj"), "π - proj");
	assert.equal(baseTitle("", "/home/me/proj"), "π - proj");
	assert.equal(baseTitle("refactor", "/home/me/proj"), "π - refactor - proj");
	// A filesystem root has no basename; keep the root path instead of a blank title segment.
	assert.equal(baseTitle(undefined, "/"), "π - /");
	assert.equal(baseTitle("refactor", "/"), "π - refactor - /");
});

test("decision: titleFor prepends 🟢 / 🔴 and returns base unchanged for null", () => {
	assert.equal(titleFor(null, "π - proj"), "π - proj");
	assert.equal(titleFor("done", "π - proj"), "🟢 π - proj");
	assert.equal(titleFor("error", "π - proj"), "🔴 π - proj");
});

test("decision: beginRun clears mark and lastStopReason and reports whether a mark was shown", () => {
	const state = initialState();
	assert.equal(beginRun(state), false);

	state.mark = "done";
	state.lastStopReason = "error";
	assert.equal(beginRun(state), true);
	assert.equal(state.mark, null);
	assert.equal(state.lastStopReason, undefined);
	assert.equal(beginRun(state), false);
});

test("decision: noteAssistantStopReason records assistant messages only and keeps the latest stopReason", () => {
	const state = initialState();
	noteAssistantStopReason(state, "user", "error");
	assert.equal(state.lastStopReason, undefined);

	noteAssistantStopReason(state, "assistant", "error");
	assert.equal(state.lastStopReason, "error");

	noteAssistantStopReason(state, "toolResult", "stop");
	assert.equal(state.lastStopReason, "error");

	noteAssistantStopReason(state, "assistant", "stop");
	assert.equal(state.lastStopReason, "stop");
});

test("decision: settle suppresses when aborted or background work is busy; otherwise alerts error or done", () => {
	const state = initialState();
	assert.deepEqual(settle(state, false), { type: "alert", mark: "done" });

	noteAssistantStopReason(state, "assistant", "error");
	assert.deepEqual(settle(state, false), { type: "alert", mark: "error" });
	assert.deepEqual(settle(state, true), { type: "none" });
	assert.deepEqual(settle(state, false, true), { type: "none" });
	assert.deepEqual(settle(state, false), { type: "alert", mark: "error" });
	// settle must not mutate state directly.
	assert.equal(state.mark, null);
});

test("decision: parseVolume accepts 0–100 integers with optional trailing % and rejects everything else", () => {
	assert.equal(parseVolume("0"), 0);
	assert.equal(parseVolume("42"), 42);
	assert.equal(parseVolume("100"), 100);
	assert.equal(parseVolume(" 65% "), 65);
	assert.equal(parseVolume("0%"), 0);

	for (const bad of ["", "-1", "101", "50.5", "abc", "50%%", "50 %", "1e2"]) {
		assert.equal(parseVolume(bad), null, `rejects ${JSON.stringify(bad)}`);
	}
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
	begin,
	doneLine,
	type EnhanceSnapshot,
	finish,
	formatEnhanceStatus,
	initialState,
	outcome,
	parseEnhanceArgs,
	preflight,
	progressLine,
	sameTarget,
	splitModelRef,
} from "../../src/enhance/flow.ts";

test("enhance: preflight rejects blank, command and over-long drafts and passes a valid draft through untouched", () => {
	assert.deepEqual(preflight("  \n"), { ok: false, message: "Nothing to enhance" });
	assert.deepEqual(preflight("  /prism reload"), { ok: false, message: "Commands are not enhanced" });
	assert.deepEqual(preflight("x".repeat(20001)), {
		ok: false,
		message: "Draft is too long to enhance (>20000 chars)",
	});
	assert.deepEqual(preflight("  keep me  "), { ok: true, draft: "  keep me  " });
});

test("enhance: begin, sameTarget and finish track the request's own target", () => {
	const state = initialState();
	const snapshot: EnhanceSnapshot = { sessionId: "s1", leafId: "l1", draft: "d" };
	const controller = new AbortController();
	begin(state, snapshot, controller, 1000, 2);
	assert.equal(state.status, "enhancing");
	assert.equal(state.controller, controller);
	assert.equal(state.startMs, 1000);
	assert.equal(state.turnCount, 2);
	assert.equal(sameTarget(state, { sessionId: "s1", leafId: "l1", draft: "d" }), true);
	// The draft changed while the request was in flight, so the write-back must not apply.
	assert.equal(sameTarget(state, { sessionId: "s1", leafId: "l1", draft: "changed" }), false);
	assert.equal(sameTarget(state, { sessionId: "s2", leafId: "l1", draft: "d" }), false);
	assert.equal(sameTarget(state, { sessionId: "s1", leafId: null, draft: "d" }), false);
	// A state that never began has no target at all.
	assert.equal(sameTarget(initialState(), snapshot), false);
	finish(state);
	assert.deepEqual(state, initialState());
});

test("enhance: progressLine and doneLine format the elapsed time, the cancel key and the attached history", () => {
	assert.equal(progressLine(1200, 0, "Alt+E"), "⠋ Enhancing prompt… 1.2s (Alt+E to cancel)");
	// Ten frames, so index 11 wraps around to the second one.
	assert.ok(progressLine(1200, 11, "Alt+E").startsWith("⠙"));
	assert.equal(doneLine(1800, 0, 0), "Prompt enhanced (1.8s)");
	assert.equal(doneLine(1800, 2, 2100), "Prompt enhanced (1.8s · 2 turns, 2.1k chars)");
	assert.equal(doneLine(1000, 1, 350), "Prompt enhanced (1.0s · 1 turn, 350 chars)");
});

test("enhance: outcome applies a cleaned reply and names every other ending", () => {
	const fenced = { stopReason: "stop", content: [{ type: "text", text: "```\nBetter\n```" }] };
	assert.deepEqual(outcome(fenced, "d", undefined), { type: "apply", text: "Better" });
	assert.deepEqual(outcome({ stopReason: "aborted", content: [] }, "d", undefined), {
		type: "skip",
		message: "Prompt enhancement cancelled",
	});
	// A caller-reported failure outranks whatever the dead reply still carries.
	assert.deepEqual(outcome(fenced, "d", "timeout"), { type: "skip", message: "Prompt enhancement timed out" });
	assert.deepEqual(outcome({ stopReason: "error", content: [] }, "d", undefined), {
		type: "skip",
		message: "Prompt enhancement failed (error)",
	});
	assert.deepEqual(outcome({ stopReason: "stop", content: [] }, "d", undefined), {
		type: "skip",
		message: "Prompt enhancement failed (empty response)",
	});
	// No reply at all, but the caller reports an error: the reason falls back to "error".
	assert.deepEqual(outcome(undefined, "d", "error"), { type: "skip", message: "Prompt enhancement failed (error)" });
});

test("enhance: splitModelRef splits on the longest known provider prefix and refuses a bare or empty id", () => {
	assert.deepEqual(splitModelRef("openrouter/moonshotai/kimi", ["zai", "openrouter"]), {
		provider: "openrouter",
		id: "moonshotai/kimi",
	});
	assert.equal(splitModelRef("glm", ["zai"]), undefined);
	assert.equal(splitModelRef("zai/", ["zai"]), undefined);
});

test("enhance: formatEnhanceStatus prints one line and parseEnhanceArgs accepts run and status only", () => {
	const defaults = {
		enabled: true,
		model: "",
		thinking: "lowest",
		context: { enabled: true, turns: 3, maxChars: 8000 },
	};
	assert.equal(
		formatEnhanceStatus(defaults, "p/m"),
		"enhance on · model current (p/m) · thinking lowest · context on, 3 turns, 8000 chars · Alt+E",
	);
	assert.equal(
		formatEnhanceStatus({ ...defaults, model: "zai/glm-5.3-air" }, "p/m"),
		"enhance on · model zai/glm-5.3-air · thinking lowest · context on, 3 turns, 8000 chars · Alt+E",
	);
	assert.equal(
		formatEnhanceStatus({ ...defaults, enabled: false }, "p/m"),
		"enhance off · model current (p/m) · thinking lowest · context on, 3 turns, 8000 chars · Alt+E",
	);
	assert.deepEqual(parseEnhanceArgs([]), { type: "run" });
	assert.deepEqual(parseEnhanceArgs(["status"]), { type: "status" });
	assert.deepEqual(parseEnhanceArgs(["on"]), { type: "usage" });
});

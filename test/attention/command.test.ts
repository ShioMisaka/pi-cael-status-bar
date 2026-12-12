import assert from "node:assert/strict";
import { test } from "node:test";
import { formatAttentionStatus, formatVolume, parseAttentionCommand } from "../../src/attention/command.ts";
import { initialState } from "../../src/attention/decision.ts";

test("command: parseAttentionCommand parses status, mutators, previews, clear and rejects invalid input", () => {
	assert.deepEqual(parseAttentionCommand([]), { type: "status" });
	assert.deepEqual(parseAttentionCommand(["status"]), { type: "status" });
	assert.deepEqual(parseAttentionCommand(["on"]), {
		type: "patch",
		patch: { enabled: true },
		summary: "attention on",
	});
	assert.deepEqual(parseAttentionCommand(["off"]), {
		type: "patch",
		patch: { enabled: false },
		summary: "attention off",
	});
	assert.deepEqual(parseAttentionCommand(["sound", "off"]), {
		type: "patch",
		patch: { sound: false },
		summary: "attention sound off",
	});
	assert.deepEqual(parseAttentionCommand(["title", "on"]), {
		type: "patch",
		patch: { title: true },
		summary: "attention title on",
	});
	assert.deepEqual(parseAttentionCommand(["volume"]), { type: "query_volume" });
	assert.deepEqual(parseAttentionCommand(["volume", "45%"]), {
		type: "patch",
		patch: { volume: 45 },
		summary: "attention volume: 45%",
		previewVolume: 45,
	});
	assert.deepEqual(parseAttentionCommand(["volume", "0"]), {
		type: "patch",
		patch: { volume: 0 },
		summary: "attention volume: 0% (muted)",
		previewVolume: undefined,
	});
	assert.deepEqual(parseAttentionCommand(["done"]), { type: "preview", kind: "done", mark: "done" });
	assert.deepEqual(parseAttentionCommand(["error"]), { type: "preview", kind: "error", mark: "error" });
	assert.deepEqual(parseAttentionCommand(["question"]), { type: "preview", kind: "question", mark: null });
	assert.deepEqual(parseAttentionCommand(["clear"]), { type: "clear" });

	const badVol = parseAttentionCommand(["volume", "150"]);
	assert.equal(badVol.type, "error");
	assert.match(badVol.message, /0–100/);

	const badSub = parseAttentionCommand(["unknown"]);
	assert.equal(badSub.type, "error");
	assert.match(badSub.message, /^Usage: \/prism attention/);
});

test("command: formatVolume and formatAttentionStatus format muted and active states", () => {
	assert.equal(formatVolume(0), "0% (muted)");
	assert.equal(formatVolume(75), "75%");
	const state = initialState();
	state.mark = "done";
	state.running.add("s1");
	assert.equal(
		formatAttentionStatus({ enabled: true, sound: true, volume: 0, title: false }, state),
		"attention: on · sound: on (0% (muted)) · title: off · mark: done · subagents: 1",
	);
	assert.equal(
		formatAttentionStatus({ enabled: false, sound: false, volume: 80, title: true }, initialState()),
		"attention: off · sound: off · title: on · mark: none · subagents: 0",
	);
});

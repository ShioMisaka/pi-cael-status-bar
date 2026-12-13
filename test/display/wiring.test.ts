import assert from "node:assert/strict";
import { test } from "node:test";
import type { ToolRenderers } from "@earendil-works/pi-coding-agent";
import { Container, Text } from "@earendil-works/pi-tui";
import { GIT_POLL_MS } from "../../src/git.ts";
import { renderCtx } from "../support/display.ts";
import { harness } from "../support/harness.ts";
import { T } from "../support/theme.ts";

const base: ToolRenderers = { renderCall: () => new Text("x", 0, 0), renderResult: () => new Container() };
const intervals = (h: ReturnType<typeof harness>) => [...h.intervals.values()].map((i) => i.ms);

test("wiring: display registers one resolver; built-ins get the self shell, everything else — and every tool under display.tools off — comes back untouched", () => {
	const h = harness();
	h.fire("session_start");
	assert.equal(h.renderers.length, 1);
	assert.equal(
		h.renderers[0]!("Agent", () => base),
		base,
	);
	assert.equal(h.renderers[0]!("read", () => base)?.renderShell, "self");
	const off = harness(() => ({ piPrism: { display: { tools: "off" } } }));
	off.fire("session_start");
	assert.equal(
		off.renderers[0]!("read", () => base),
		base,
	);
});

test("wiring: the animation tick runs only while a built-in tool executes, and redraws that row through its invalidate", () => {
	const h = harness();
	h.fire("session_start");
	h.fire("agent_start");
	h.fire("tool_execution_start", { toolCallId: "t1", toolName: "Agent" });
	assert.deepEqual(intervals(h), [GIT_POLL_MS, 1000], "not a built-in: no tick");
	h.fire("tool_execution_end", { toolCallId: "t1", toolName: "Agent", result: "", isError: false });
	h.fire("tool_execution_start", { toolCallId: "t2", toolName: "bash" });
	assert.deepEqual(intervals(h), [GIT_POLL_MS, 1000, 200]);
	let redrawn = 0;
	h.renderers[0]!("bash", () => base)!.renderCall!(
		{},
		T,
		renderCtx({ toolCallId: "t2", invalidate: () => redrawn++ }),
	);
	h.tick(200);
	assert.equal(redrawn, 1);
	h.fire("tool_execution_end", { toolCallId: "t2", toolName: "bash", result: "", isError: false });
	assert.deepEqual(intervals(h), [GIT_POLL_MS, 1000]);
});

test("wiring: the tick stops at agent_end and session_start, goes with /prism reload when the display turns off, and never starts in a print-mode session", async () => {
	let settings: unknown = {};
	const h = harness(() => settings);
	h.fire("session_start");
	h.fire("agent_start");
	h.fire("tool_execution_start", { toolCallId: "t1", toolName: "read" });
	h.fire("agent_end", { messages: [] });
	assert.deepEqual(intervals(h), [GIT_POLL_MS], "agent_end stops the tick along with the footer's own timers");
	h.fire("tool_execution_start", { toolCallId: "t2", toolName: "read" });
	// The display tick alone comes back here: the run timers only return with agent_start, and this second tool starts without one.
	assert.deepEqual(intervals(h), [GIT_POLL_MS, 200]);
	h.fire("session_start");
	assert.deepEqual(intervals(h), [GIT_POLL_MS]);
	h.fire("agent_start");
	h.fire("tool_execution_start", { toolCallId: "t3", toolName: "read" });
	settings = { piPrism: { display: { tools: "off" } } };
	await h.prism()("reload", h.ctx);
	assert.deepEqual(intervals(h), [GIT_POLL_MS, 1000], "the tick goes with the setting");
	h.fire("tool_execution_start", { toolCallId: "t4", toolName: "read" });
	assert.deepEqual(intervals(h), [GIT_POLL_MS, 1000]);
	const print = harness();
	print.ctx.mode = "print";
	print.fire("session_start");
	print.fire("agent_start");
	print.fire("tool_execution_start", { toolCallId: "t1", toolName: "read" });
	assert.equal(print.intervals.size, 0);
});

test("wiring: session_shutdown stops the animation tick with a built-in tool still in flight, leaving only the footer's poll", () => {
	const h = harness();
	h.fire("session_start");
	h.fire("agent_start");
	h.fire("tool_execution_start", { toolCallId: "t1", toolName: "read" });
	h.fire("session_shutdown", { reason: "quit" });
	assert.deepEqual(intervals(h), [GIT_POLL_MS], "a tick must never outlive the session");
});

test("wiring: concurrent built-in tools share one animation tick, which the last one to end stops", () => {
	const h = harness();
	h.fire("session_start");
	h.fire("agent_start");
	h.fire("tool_execution_start", { toolCallId: "t1", toolName: "read" });
	h.fire("tool_execution_start", { toolCallId: "t2", toolName: "bash" });
	assert.equal(intervals(h).filter((ms) => ms === 200).length, 1, "one tick, however many tools are in flight");
	h.fire("tool_execution_end", { toolCallId: "t1", toolName: "read", result: "", isError: false });
	assert.deepEqual(intervals(h), [GIT_POLL_MS, 1000, 200], "the tick stays while t2 still runs");
	h.fire("tool_execution_end", { toolCallId: "t2", toolName: "bash", result: "", isError: false });
	// The tick is gone; the run's own slow timer stays, because no agent_end has fired.
	assert.deepEqual(intervals(h), [GIT_POLL_MS, 1000]);
});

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

test("wiring: the resolver answers from the setting alone, before any session_start has brought the context", () => {
	// A resumed session renders its rows before pi emits `session_start`, so the resolver cannot wait for the context:
	// asking for the mode there handed every old row back to pi's rendering.
	const h = harness();
	assert.equal(h.renderers[0]!("read", () => base)?.renderShell, "self");
	const off = harness(() => ({ piPrism: { display: { tools: "off" } } }));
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

const delta = (h: ReturnType<typeof harness>, type: string): void =>
	h.fire("message_update", { message: { role: "assistant" }, assistantMessageEvent: { type, delta: "x" } });
const endMessage = (h: ReturnType<typeof harness>): void =>
	h.fire("message_end", { message: { role: "assistant", usage: { output: 1 } } });

test("wiring: streaming thinking turns pi's working status into Thinking… Ns, refreshed per delta, and restores it when visible output begins", (t) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const h = harness();
	h.fire("session_start");
	h.fire("agent_start");
	delta(h, "thinking_delta");
	t.mock.timers.tick(2500);
	delta(h, "thinking_delta");
	assert.deepEqual(h.workingMessages, ["Thinking… 0.0s", "Thinking… 2.5s"]);
	delta(h, "text_delta");
	delta(h, "thinking_delta"); // thinking again: the clock restarts
	assert.deepEqual(h.workingMessages.slice(-2), [undefined, "Thinking… 0.0s"]);
	endMessage(h);
	assert.equal(h.workingMessages.at(-1), undefined);
	assert.equal(h.workingMessages.length, 5, "nothing new is said when pi's own message is already back");
	delta(h, "thinking_delta");
	h.fire("agent_end", { messages: [{ role: "assistant", stopReason: "aborted" }] }); // Esc mid-thought
	assert.deepEqual(h.workingMessages.slice(-2), ["Thinking… 0.0s", undefined]);
	delta(h, "thinking_delta");
	delta(h, "toolcall_delta"); // tool-call arguments stream: visible output, so pi's status comes back exactly once
	assert.deepEqual(h.workingMessages.slice(-2), ["Thinking… 0.0s", undefined]);
});

test("wiring: Thinking… needs display.thinking and a tui session, and does not need tps measurement", () => {
	const off = harness(() => ({ piPrism: { display: { thinking: false } } }));
	off.fire("session_start");
	off.fire("agent_start");
	delta(off, "thinking_delta");
	assert.deepEqual(off.workingMessages, []);
	const noTps = harness(() => ({ piPrism: { tps: { enabled: false } } }));
	noTps.fire("session_start");
	noTps.fire("agent_start");
	delta(noTps, "thinking_delta");
	assert.deepEqual(noTps.workingMessages, ["Thinking… 0.0s"]);
	const print = harness();
	print.ctx.mode = "print";
	print.fire("session_start");
	print.fire("agent_start");
	delta(print, "thinking_delta");
	assert.deepEqual(print.workingMessages, []);
});

test("wiring: /prism reload that turns thinking off, and session_start, both restore pi's working message", async () => {
	let settings: unknown = {};
	const h = harness(() => settings);
	h.fire("session_start");
	h.fire("agent_start");
	delta(h, "thinking_delta");
	settings = { piPrism: { display: { thinking: false } } };
	await h.prism()("reload", h.ctx);
	assert.equal(h.workingMessages.at(-1), undefined);
	delta(h, "thinking_delta");
	assert.equal(h.workingMessages.length, 2, "off: pi's status is left alone");
	const i = harness();
	i.fire("session_start");
	i.fire("agent_start");
	delta(i, "thinking_delta");
	i.fire("session_start");
	assert.equal(i.workingMessages.at(-1), undefined);
});

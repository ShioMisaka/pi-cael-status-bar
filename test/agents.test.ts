import assert from "node:assert/strict";
import { test } from "node:test";
import { createAgentTracker } from "../src/agents.ts";

function fakeBus() {
	const handlers = new Map<string, ((data: unknown) => void)[]>();
	const on = (channel: string, handler: (data: unknown) => void): (() => void) => {
		const list = handlers.get(channel) ?? [];
		list.push(handler);
		handlers.set(channel, list);
		return () => {};
	};
	const emit = (channel: string, data: unknown): void => {
		for (const handler of handlers.get(channel) ?? []) handler(data);
	};
	return { on, emit };
}

test("agents: tracker counts background agents and workflows separately, ignores malformed ids and dedupes repeated starts", () => {
	const bus = fakeBus();
	const tracker = createAgentTracker({ events: { on: bus.on } });
	bus.emit("subagents:created", { id: "a" });
	bus.emit("subagents:created", { id: "a" });
	bus.emit("subagents:created", {});
	bus.emit("subagents:workflow_started", { id: "w1" });
	assert.equal(tracker.busy(), true);
	assert.equal(tracker.total(), 2);
	assert.deepEqual(tracker.active(), { agents: 1, workflows: 1 });

	bus.emit("subagents:completed", { id: "a" });
	bus.emit("subagents:failed", { id: "missing" });
	assert.deepEqual(tracker.active(), { agents: 0, workflows: 1 });

	// Workflow ids share one namespace with plain agents only through their prefix, so they cannot collide.
	bus.emit("subagents:workflow_settled", { id: "w1" });
	assert.equal(tracker.busy(), false);
	bus.emit("subagents:created", { id: "b" });
	tracker.clear();
	assert.equal(tracker.busy(), false);
	assert.deepEqual(tracker.active(), { agents: 0, workflows: 0 });
});

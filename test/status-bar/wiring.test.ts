import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeRegister, type RegisterMessage } from "../../src/core/index.ts";
import { harness } from "../support/harness.ts";

test("wiring: an enabled status bar installs its footer at session_start and an apply that turns it off restores pi's footer at once", () => {
	const h = harness();
	h.writeUser({ cael: { statusBar: { enabled: true } } });
	h.fire("session_start");
	assert.ok(h.footer(), "the bar is up");
	// The panel turns the bar off by writing the file and applying; pi's own footer comes back at once,
	// without a reload, because the runtime's stop hands the slot straight back.
	h.writeUser({ cael: { statusBar: { enabled: false } } });
	h.emit("cael:apply", { requestId: "r1", reason: "file-sync" });
	assert.equal(h.footer(), undefined);
	const applied = h.sent.find((message) => message.channel === "cael:applied");
	assert.deepEqual(applied?.data, { id: "statusBar", requestId: "r1", changed: ["enabled"], issues: [] });
});

test("wiring: the entry answers cael:query with its table and applies cael:apply", () => {
	const h = harness();
	h.fire("session_start");
	h.emit("cael:query", { protocol: 1, requestId: "q1", panelVersion: "0.1.0" });
	const register = h.sent.find((message) => message.channel === "cael:register");
	assert.ok(register, "a register went out");
	// The answer must survive the wire's own decoder: whatever the panel could not decode is a dead entry.
	const decoded = decodeRegister(register.data);
	assert.ok(decoded !== null && decoded.status === "ok");
	const ok = decoded as Extract<RegisterMessage, { status: "ok" }>;
	assert.deepEqual(
		{
			id: ok.id,
			kind: ok.kind,
			protocol: ok.protocol,
			source: ok.source,
			commands: ok.commands,
			rows: ok.table.settings.length,
			tableId: ok.table.id,
			enabled: ok.enabled,
		},
		{
			id: "statusBar",
			kind: "plugin",
			protocol: 1,
			source: "git:github.com/ShioMisaka/pi-cael-status-bar",
			commands: [
				{ name: "cael:status-bar", description: "Status bar: open the card, or on | off | reload | migrate" },
			],
			rows: 12,
			tableId: "statusBar",
			enabled: true,
		},
	);
	// A file-sync apply from the panel is answered with the ack the panel's hint line and refresh read.
	h.emit("cael:apply", { requestId: "a1", target: "statusBar", reason: "file-sync" });
	const applied = h.sent.find(
		(message) => message.channel === "cael:applied" && (message.data as { requestId: string }).requestId === "a1",
	);
	assert.deepEqual(applied?.data, { id: "statusBar", requestId: "a1", changed: [], issues: [] });
});

test("wiring: legacy piPrism keys drive the status bar alone and a cael.statusBar key wins over them", () => {
	const h = harness();
	h.writeUser({ piPrism: { style: "plain" } });
	h.fire("session_start");
	assert.ok(!h.rows()[0]!.includes("\x1b[48;"), "the legacy style applies");
	// A new key always wins over the legacy one in the same scope, so the user who already moved a value
	// through Cael is not dragged back by what is left under piPrism.
	h.writeUser({ piPrism: { style: "plain" }, cael: { statusBar: { style: "blocks" } } });
	h.emit("cael:apply", { requestId: "r2", reason: "file-sync" });
	assert.ok(h.rows()[0]!.includes("\x1b[48;"), "the new key wins over the legacy one");
});

test("wiring: cael:open for statusBar opens the card after the panel closed itself, and another target is ignored", async () => {
	const h = harness();
	h.fire("session_start");
	// The panel sends this after closing itself, so the card appears with no command involved.
	h.emit("cael:open", { target: "statusBar" });
	await h.settle();
	assert.equal(h.customCalls.length, 1);
	assert.deepEqual(h.customCalls[0]!.options, { overlay: true });
	const other = harness();
	other.fire("session_start");
	other.emit("cael:open", { target: "enhance" });
	await other.settle();
	assert.equal(other.customCalls.length, 0, "another plugin's card is not ours to open");
});

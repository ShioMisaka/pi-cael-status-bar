import assert from "node:assert/strict";
import { test } from "node:test";
import { harness } from "../support/harness.ts";

// ── Attention wiring & /prism attention commands ────────────────────────────

const settleWith = (h: ReturnType<typeof harness>, stopReason: string, aborted = false): void => {
	h.fire("message_end", { message: { role: "assistant", usage: { output: 10 }, stopReason } });
	h.fire("agent_settled", { aborted });
};

test("wiring: attention plays done/error sound and sets 🟢/🔴 tab title on settle, clears on agent_start and shutdown, skips aborted and non-tui", () => {
	const h = harness();
	h.fire("session_start");
	h.setSessionName("refactor");
	settleWith(h, "stop");
	assert.deepEqual(h.sounds, [{ kind: "done", volume: 100 }]);
	assert.deepEqual(h.titles, ["🟢 π - refactor - .pi"]);

	h.fire("agent_start");
	assert.equal(h.titles.at(-1), "π - refactor - .pi");

	settleWith(h, "error");
	assert.deepEqual(h.sounds.at(-1), { kind: "error", volume: 100 });
	assert.equal(h.titles.at(-1), "🔴 π - refactor - .pi");

	// Esc abort suppresses sound and title dot.
	h.fire("agent_start");
	settleWith(h, "aborted", true);
	assert.equal(h.sounds.length, 2);
	assert.equal(h.titles.at(-1), "π - refactor - .pi");

	// session_shutdown clears an active dot.
	settleWith(h, "stop");
	assert.equal(h.titles.at(-1), "🟢 π - refactor - .pi");
	h.fire("session_shutdown", { reason: "quit" });
	assert.equal(h.titles.at(-1), "π - refactor - .pi");

	// Non-tui mode stays silent and untouched.
	h.ctx.mode = "print";
	settleWith(h, "stop");
	assert.equal(h.sounds.length, 3);
	assert.equal(h.titles.at(-1), "π - refactor - .pi");
});

test("wiring: attention suppresses during active subagents and workflows and resumes after completion, failure, settled or disposed", () => {
	const h = harness();
	h.fire("session_start");

	h.emit("subagents:created", { id: "a" });
	settleWith(h, "stop");
	assert.equal(h.sounds.length, 0);
	h.emit("subagents:completed", { id: "a" });
	h.fire("agent_start");
	settleWith(h, "stop");

	h.emit("subagents:created", { id: "b" });
	settleWith(h, "stop");
	h.emit("subagents:failed", { id: "b" });
	h.fire("agent_start");
	settleWith(h, "stop");

	h.emit("subagents:workflow_started", { id: "wf1" });
	settleWith(h, "stop");
	h.emit("subagents:workflow_settled", { id: "wf1" });
	h.fire("agent_start");
	settleWith(h, "stop");

	h.emit("subagents:created", { id: "c" });
	settleWith(h, "stop");
	h.emit("subagents:disposed", {});
	h.fire("agent_start");
	settleWith(h, "stop");

	assert.deepEqual(
		h.sounds.map((s) => s.kind),
		["done", "done", "done", "done"],
	);
});

test("wiring: attention plays question sound on rpiv:ask-user:prompt when enabled, sound on, volume > 0 and tui", () => {
	const h = harness(() => ({ piPrism: { attention: { volume: 60 } } }));
	h.fire("session_start");
	h.emit("rpiv:ask-user:prompt", { toolCallId: "q1", questions: [] });
	assert.deepEqual(h.sounds, [{ kind: "question", volume: 60 }]);
	assert.deepEqual(h.titles, [], "question prompt does not alter tab title");

	// Non-tui skips question sound.
	h.ctx.mode = "print";
	h.emit("rpiv:ask-user:prompt", { toolCallId: "q2", questions: [] });
	assert.equal(h.sounds.length, 1);

	// Disabled sound skips question sound.
	const muted = harness(() => ({ piPrism: { attention: { sound: false } } }));
	muted.fire("session_start");
	muted.emit("rpiv:ask-user:prompt", { toolCallId: "q3", questions: [] });
	assert.deepEqual(muted.sounds, []);
});

test("wiring: session_info_changed restores active dot after rename, and cancels stale timer if cleared first", () => {
	const h = harness();
	h.fire("session_start");
	h.setSessionName("old");
	settleWith(h, "stop");
	h.setSessionName("new");
	h.fire("session_info_changed", { name: "new" });
	assert.equal(h.timeouts.size, 1);
	h.flushTimeouts();
	assert.equal(h.titles.at(-1), "🟢 π - new - .pi");

	// If a new run starts before the deferred timer fires, the stale timer is cancelled and does not re-apply the dot.
	h.setSessionName("renamed-again");
	h.fire("session_info_changed", { name: "renamed-again" });
	assert.equal(h.timeouts.size, 1);
	h.fire("agent_start");
	assert.equal(h.timeouts.size, 0);
	assert.equal(h.titles.at(-1), "π - renamed-again - .pi");
	h.flushTimeouts();
	assert.equal(h.titles.at(-1), "π - renamed-again - .pi");
});

test("wiring: piPrism.attention config works independently of piPrism.enabled", () => {
	// Footer off, attention on: alerts still run.
	const footerOff = harness(() => ({ piPrism: { enabled: false, attention: { volume: 55 } } }));
	footerOff.fire("session_start");
	assert.equal(footerOff.footer(), undefined);
	settleWith(footerOff, "stop");
	assert.deepEqual(footerOff.sounds, [{ kind: "done", volume: 55 }]);
	assert.deepEqual(footerOff.titles, ["🟢 π - .pi"]);

	// Attention off, footer on: footer runs, alerts suppressed.
	const attnOff = harness(() => ({ piPrism: { attention: { enabled: false } } }));
	attnOff.fire("session_start");
	assert.ok(attnOff.footer());
	settleWith(attnOff, "stop");
	attnOff.emit("rpiv:ask-user:prompt", {});
	assert.deepEqual(attnOff.sounds, []);
	assert.deepEqual(attnOff.titles, []);

	// Sound off, title on; and sound on, title off.
	const titleOnly = harness(() => ({ piPrism: { attention: { sound: false, title: true } } }));
	titleOnly.fire("session_start");
	settleWith(titleOnly, "stop");
	assert.deepEqual(titleOnly.sounds, []);
	assert.deepEqual(titleOnly.titles, ["🟢 π - .pi"]);

	const soundOnly = harness(() => ({ piPrism: { attention: { sound: true, title: false, volume: 70 } } }));
	soundOnly.fire("session_start");
	settleWith(soundOnly, "stop");
	assert.deepEqual(soundOnly.sounds, [{ kind: "done", volume: 70 }]);
	assert.deepEqual(soundOnly.titles, []);
});

test("wiring: /prism attention mutators persist, preview volume > 0, clear active dots on off, and survive /prism reload while honoring project overrides", async () => {
	const h = harness(() => ({ piPrism: { attention: { volume: 100 } } }));
	h.fire("session_start");
	settleWith(h, "stop");
	assert.equal(h.titles.at(-1), "🟢 π - .pi");

	// volume 40%: persists and plays done preview at 40.
	await h.prism()("attention volume 40%", h.ctx);
	assert.deepEqual(h.persisted.at(-1), { volume: 40 });
	assert.deepEqual(h.sounds.at(-1), { kind: "done", volume: 40 });
	assert.match(h.toasts.at(-1)![0], /40%/);

	// volume 0: persists, no preview sound, query prints muted.
	const beforeZero = h.sounds.length;
	await h.prism()("attention volume 0", h.ctx);
	assert.deepEqual(h.persisted.at(-1), { volume: 0 });
	assert.equal(h.sounds.length, beforeZero);
	await h.prism()("attention volume", h.ctx);
	assert.match(h.toasts.at(-1)![0], /0% \(muted\)/);

	// sound off / on and title off / on.
	await h.prism()("attention sound off", h.ctx);
	assert.deepEqual(h.persisted.at(-1), { sound: false });
	await h.prism()("attention title off", h.ctx);
	assert.deepEqual(h.persisted.at(-1), { title: false });
	assert.equal(h.titles.at(-1), "π - .pi", "turning title off clears active dot");

	await h.prism()("attention title on", h.ctx);
	await h.prism()("attention sound on", h.ctx);
	await h.prism()("attention volume 55", h.ctx);
	// /prism reload keeps persisted global edits even if pi.getSettings() is still stale.
	await h.prism()("reload", h.ctx);
	await h.prism()("attention volume", h.ctx);
	assert.match(h.toasts.at(-1)![0], /55%/);

	// Project override wins on reload and triggers a hint when persisting.
	h.setProjectAttention({ volume: 25 });
	await h.prism()("attention volume 80", h.ctx);
	assert.match(h.toasts.at(-1)![0], /overridden by \.pi\/settings\.json/);
	await h.prism()("reload", h.ctx);
	await h.prism()("attention volume", h.ctx);
	assert.match(h.toasts.at(-1)![0], /100%/, "reload does not let global overwrite a project-overridden key");

	// attention off clears an active dot and stops alerts.
	settleWith(h, "stop");
	assert.equal(h.titles.at(-1), "🟢 π - .pi");
	await h.prism()("attention off", h.ctx);
	assert.equal(h.titles.at(-1), "π - .pi");
	const soundsWhenOff = h.sounds.length;
	settleWith(h, "stop");
	assert.equal(h.sounds.length, soundsWhenOff);
	// Explicit `/prism attention volume <n>` still auditions the chosen loudness even while muted/off.
	await h.prism()("attention volume 35", h.ctx);
	assert.deepEqual(h.sounds.at(-1), { kind: "done", volume: 35 });
	await h.prism()("attention on", h.ctx);
	assert.deepEqual(h.persisted.at(-1), { enabled: true });
});

test("wiring: /prism attention persist failure warns and still applies for the current session", async () => {
	const h = harness();
	h.fire("session_start");
	h.setPersistResult({ ok: false, reason: "settings.json contains invalid JSON" });
	await h.prism()("attention volume 30", h.ctx);
	assert.equal(h.toasts.at(-1)![1], "warning");
	assert.match(h.toasts.at(-1)![0], /applied for this session only/);
	assert.deepEqual(h.sounds.at(-1), { kind: "done", volume: 30 });
	settleWith(h, "stop");
	assert.deepEqual(h.sounds.at(-1), { kind: "done", volume: 30 });
});

test("wiring: /prism attention previews (done/error/question), clear resets stale subagents, status and invalid usage", async () => {
	const h = harness();
	h.fire("session_start");

	await h.prism()("attention done", h.ctx);
	assert.deepEqual(h.sounds.at(-1), { kind: "done", volume: 100 });
	assert.equal(h.titles.at(-1), "🟢 π - .pi");

	await h.prism()("attention error", h.ctx);
	assert.deepEqual(h.sounds.at(-1), { kind: "error", volume: 100 });
	assert.equal(h.titles.at(-1), "🔴 π - .pi");

	await h.prism()("attention question", h.ctx);
	assert.deepEqual(h.sounds.at(-1), { kind: "question", volume: 100 });
	assert.equal(h.titles.at(-1), "🔴 π - .pi", "question preview leaves title dot alone");

	h.emit("subagents:created", { id: "stale" });
	await h.prism()("attention status", h.ctx);
	assert.match(h.toasts.at(-1)![0], /mark: error · subagents: 1/);
	await h.prism()("attention", h.ctx);
	assert.match(h.toasts.at(-1)![0], /attention: on/);

	await h.prism()("attention clear", h.ctx);
	assert.equal(h.titles.at(-1), "π - .pi");
	settleWith(h, "stop");
	assert.deepEqual(h.sounds.at(-1), { kind: "done", volume: 100 });

	for (const bad of [
		"attention bogus",
		"attention sound maybe",
		"attention title yes",
		"attention volume 101",
		"attention done extra",
	]) {
		await h.prism()(bad, h.ctx);
		assert.match(h.toasts.at(-1)![0], /Usage:|integer 0–100/);
	}
});

test("wiring: /prism reload keeps active subagent count and clears active dot when reloaded config disables attention or title", async () => {
	let current: Record<string, unknown> = { piPrism: { attention: { enabled: true, title: true } } };
	const h = harness(() => current);
	h.fire("session_start");
	settleWith(h, "stop");
	assert.equal(h.titles.at(-1), "🟢 π - .pi");

	h.emit("subagents:created", { id: "keep-me" });
	current = { piPrism: { attention: { enabled: true, title: false } } };
	await h.prism()("reload", h.ctx);
	assert.equal(h.titles.at(-1), "π - .pi", "reload clears dot when title is disabled");
	const before = h.sounds.length;
	settleWith(h, "stop");
	assert.equal(h.sounds.length, before, "reload kept running subagent count");
});

test("wiring: persisted /prism attention edits survive a new session_start while honoring project overrides", async () => {
	const h = harness(() => ({ piPrism: { attention: { sound: true, volume: 100 } } }));
	h.fire("session_start");
	await h.prism()("attention volume 50", h.ctx);
	await h.prism()("attention sound off", h.ctx);

	// `/new` or `/resume` fires session_start while pi.getSettings() still serves the startup snapshot.
	h.fire("session_start");
	await h.prism()("attention status", h.ctx);
	assert.match(h.toasts.at(-1)![0], /sound: off/);
	await h.prism()("attention volume", h.ctx);
	assert.match(h.toasts.at(-1)![0], /50%/);

	// With a project override on volume only, global sound: false still survives while volume stays at the loaded value.
	h.setProjectAttention({ volume: 25 });
	h.fire("session_start");
	await h.prism()("attention status", h.ctx);
	assert.match(h.toasts.at(-1)![0], /sound: off/);
	await h.prism()("attention volume", h.ctx);
	assert.match(h.toasts.at(-1)![0], /100%/);
});

test("wiring: a failed /prism attention persist does not mark disk mutated for subsequent reloads", async () => {
	let current: Record<string, unknown> = { piPrism: { attention: { volume: 100 } } };
	const h = harness(() => current);
	h.fire("session_start");
	h.setPersistResult({ ok: false, reason: "EACCES" });
	await h.prism()("attention volume 30", h.ctx);
	assert.equal(h.toasts.at(-1)![1], "warning");

	// Reload still reflects pi.getSettings() rather than assuming disk was updated.
	current = { piPrism: { attention: { volume: 75 } } };
	await h.prism()("reload", h.ctx);
	await h.prism()("attention volume", h.ctx);
	assert.match(h.toasts.at(-1)![0], /75%/);
});

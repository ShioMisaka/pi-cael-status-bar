import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import {
	CONTEXT_RULES,
	type EditorFactory,
	EnhanceEditor,
	type EnhanceReply,
	SYSTEM_PROMPT,
} from "../../src/enhance/index.ts";
import { type EnhanceCall, harness } from "../support/harness.ts";
import { paint, plain } from "../support/theme.ts";

// The model `ctx.model` reports in these tests: a reasoning model with no level map, so the lowest
// supported level is plain "off" and the request must carry exactly that.
const MODEL = { provider: "p", id: "m", name: "m", reasoning: true };
/** What the flow receives when the stream promise settles on an abort instead of a real reply. */
const ABORTED: EnhanceReply = { stopReason: "aborted", content: [] };

/** A held reply the test resolves by hand, so the request is observably in flight. */
function heldReply(h: ReturnType<typeof harness>): (reply: EnhanceReply) => void {
	let release!: (reply: EnhanceReply) => void;
	// The promise is created eagerly, so the resolver exists before the first stream call asks for it.
	const pending = new Promise<EnhanceReply>((resolve) => {
		release = resolve;
	});
	h.replyEnhance(() => pending);
	return release;
}

/** A reply that only settles when its request is aborted, as pi's own stream does on a cancel or timeout. */
function replyOnAbort(h: ReturnType<typeof harness>): void {
	h.replyEnhance(
		(call) =>
			new Promise<EnhanceReply>((resolve) => {
				call.options.signal.addEventListener("abort", () => resolve(ABORTED));
			}),
	);
}

/** Pushes one completed user/assistant turn onto the branch `getBranch()` serves. */
function pushTurn(h: ReturnType<typeof harness>, user: string, assistant: string): void {
	h.session.branch.push(
		{ type: "message", message: { role: "user", content: [{ type: "text", text: user }] } },
		{
			type: "message",
			message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: assistant }] },
		},
	);
}

/** A harness primed the way every test below starts: the editor draft set and the current model in place. */
function primed(settings: () => unknown = () => ({})): ReturnType<typeof harness> {
	const h = harness(settings);
	h.fire("session_start");
	h.setEditor("fix the bug");
	h.ctx.model = { ...MODEL };
	return h;
}

test("enhance: Alt+E shows the progress line, sends the system prompt and the draft, then writes the reply into the editor", async (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const h = primed();
	const release = heldReply(h);
	const pending = h.press("alt+e");
	// While the request is in flight the status takes the editor's top border, laid out like pi's own working
	// status: edge to edge. Nothing is added under the editor any more.
	const status = "⠋ Enhancing prompt… 0.0s (Alt+E to cancel)";
	const top = () => plain(h.editor()!.render(100)[0]!);
	assert.equal(top(), `── ${status} ${"─".repeat(100 - status.length - 4)}`);
	assert.equal(h.widgets.has("pi-prism-enhance"), false);
	assert.equal(h.enhanceCalls.length, 1);
	assert.equal(h.enhanceCalls[0]!.systemPrompt, SYSTEM_PROMPT);
	// The draft travels as a JSON string, so no line of it can read as an instruction to the model.
	assert.ok(h.enhanceCalls[0]!.userText.includes(JSON.stringify("fix the bug")));
	assert.equal(h.enhanceCalls[0]!.model.id, "m");
	// The entry passes the resolved level untouched; a plain reasoning model's lowest level is "off".
	assert.equal(h.enhanceCalls[0]!.options.reasoning, "off");
	release({ stopReason: "stop", content: [{ type: "text", text: "ENHANCED" }] });
	await pending;
	assert.deepEqual(h.editorWrites, ["ENHANCED"]);
	assert.deepEqual(h.toasts.at(-1), ["Prompt enhanced (0.0s)", "info"]);
	// The reply landing handed the border back to pi.
	assert.equal(top(), "─".repeat(100));
	// The tick is gone; the footer's own poll interval may stay.
	assert.ok(![...h.intervals.values()].some((i) => i.ms === 200));
});

test("enhance: the progress line advances every 200 ms", async () => {
	const h = primed();
	// The reply resolves on the abort, so cancelling below settles the request instead of leaving it dangling.
	replyOnAbort(h);
	const pending = h.press("alt+e");
	const line = () => plain(h.editor()!.render(80)[0]!);
	const first = line();
	h.tick(200);
	const second = line();
	h.tick(200);
	const third = line();
	// The spinner is the first cell after the lead-in; the rest of the line is fixed by the terminal's width.
	assert.notEqual(second.slice(3, 4), first.slice(3, 4));
	assert.notEqual(third.slice(3, 4), second.slice(3, 4));
	// The elapsed part keeps its shape as the spinner turns, and the rule stays exactly as wide as the terminal.
	assert.match(third, /^── [⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏] Enhancing prompt… \d+\.\ds \(Alt\+E to cancel\) ─+$/);
	assert.equal(third.length, 80);
	assert.equal([...h.intervals.values()].filter((i) => i.ms === 200).length, 1);
	await h.press("alt+e");
	assert.deepEqual(h.toasts.at(-1), ["Prompt enhancement cancelled", "info"]);
	await pending;
	// The cancelled request handed the border back; no request is left behind.
	assert.equal(line(), "─".repeat(80));
});

test("enhance: the editor is replaced at session start, and a second session start keeps it", () => {
	const h = primed();
	assert.ok(h.editor() instanceof EnhanceEditor);
	const factory = h.ctx.ui.getEditorComponent();
	assert.equal(typeof factory, "function");
	h.fire("session_start");
	assert.equal(h.ctx.ui.getEditorComponent(), factory);
	assert.ok(h.editor() instanceof EnhanceEditor);
});

test("enhance: with enhancement off the editor stays pi's own", () => {
	const h = primed(() => ({ piPrism: { enhance: { enabled: false } } }));
	assert.equal(h.ctx.ui.getEditorComponent(), undefined);
	assert.equal(h.editor(), undefined);
});

test("enhance: the rule in the editor's frame is painted with the colour pi gave that editor", async () => {
	const h = primed();
	// pi copies the frame colour from its default editor onto a replacement; there it follows the thinking level.
	(h.editor() as EnhanceEditor).borderColor = (text) => paint("thinkingHigh", text);
	replyOnAbort(h);
	const pending = h.press("alt+e");
	const line = h.editor()!.render(100)[0]!;
	assert.equal(line, paint("thinkingHigh", plain(line)));
	await h.press("alt+e");
	await pending;
});

test("enhance: while pi shows its own status in the editor's top border, the progress takes the bottom one", async () => {
	const h = primed();
	// What pi hands an embedding editor while the agent works.
	(h.editor() as EnhanceEditor).setWorkingStatusIndicator({
		kind: "working",
		renderInBorder: () => "⠋ Working (esc to interrupt)",
		renderSpinnerInBorder: () => "⠋",
	} as unknown as Parameters<EnhanceEditor["setWorkingStatusIndicator"]>[0]);
	replyOnAbort(h);
	const pending = h.press("alt+e");
	const lines = h.editor()!.render(100).map(plain);
	assert.match(lines[0]!, /^── ⠋ Working \(esc to interrupt\) ─+$/);
	assert.match(lines.at(-1)!, /^── ⠋ Enhancing prompt… \d+\.\ds \(Alt\+E to cancel\) ─+$/);
	await h.press("alt+e");
	await pending;
	assert.equal(plain(h.editor()!.render(100).at(-1)!), "─".repeat(100));
});

test("enhance: another extension's editor is left alone, and the progress falls back to the line under the editor", async () => {
	const foreign: EditorFactory = () => ({ render: () => [] }) as unknown as ReturnType<EditorFactory>;
	const h = harness(() => ({}));
	h.ctx.ui.setEditorComponent(foreign);
	h.fire("session_start");
	h.setEditor("fix the bug");
	h.ctx.model = { ...MODEL };
	h.ctx.thinkingLevel = "high";
	replyOnAbort(h);
	const pending = h.press("alt+e");
	assert.equal(h.ctx.ui.getEditorComponent(), foreign);
	// The fallback keeps its place under the editor, painted with the colour pi paints the frame with at that level.
	const status = "⠋ Enhancing prompt… 0.0s (Alt+E to cancel)";
	const rule = h.renderWidget("pi-prism-enhance", 100)[0]!;
	assert.equal(plain(rule), `── ${status} ${"─".repeat(100 - status.length - 4)}`);
	assert.equal(rule, paint("thinkingHigh", plain(rule)));
	assert.deepEqual(h.widgetOptions["pi-prism-enhance"], { placement: "belowEditor" });
	await h.press("alt+e");
	await pending;
	assert.equal(h.widgets.has("pi-prism-enhance"), false);
});

test("enhance: /prism enhance while a request runs cancels it like a second Alt+E", async () => {
	const h = primed();
	replyOnAbort(h);
	const pending = h.press("alt+e");
	await h.prism()("enhance", h.ctx);
	assert.deepEqual(h.toasts.at(-1), ["Prompt enhancement cancelled", "info"]);
	// The command cancel handed the border back, as a second Alt+E does.
	assert.equal(plain(h.editor()!.render(100)[0]!), "─".repeat(100));
	assert.equal(h.enhanceCalls[0]!.options.signal.aborted, true);
	await pending;
	assert.deepEqual(h.editorWrites, []);
});

test("enhance: a blank draft, a command and an over-long draft never reach the model", async () => {
	for (const [draft, message] of [
		["   ", "Nothing to enhance"],
		["  /compact now", "Commands are not enhanced"],
		["x".repeat(20_001), "Draft is too long to enhance (>20000 chars)"],
	] as const) {
		const h = primed();
		h.setEditor(draft);
		await h.press("alt+e");
		assert.deepEqual(h.toasts.at(-1), [message, "warning"]);
		assert.equal(h.enhanceCalls.length, 0);
	}
});

test("enhance: /prism enhance runs the same flow and /prism enhance status prints one line", async () => {
	const h = primed();
	await h.prism()("enhance", h.ctx);
	assert.deepEqual(h.editorWrites, ["ENHANCED"]);
	await h.prism()("enhance status", h.ctx);
	assert.deepEqual(h.toasts.at(-1), [
		"enhance on · model current (p/m) · thinking lowest · context on, 3 turns, 8000 chars · Alt+E",
		"info",
	]);
	await h.prism()("enhance on", h.ctx);
	assert.deepEqual(h.toasts.at(-1), ["Usage: /prism [on|off|reload|attention ...|enhance [status]]", "info"]);
});

test("enhance: pressing Alt+E again cancels and the late reply lands nowhere", async () => {
	const h = primed();
	const release = heldReply(h);
	const first = h.press("alt+e");
	await h.press("alt+e");
	assert.deepEqual(h.toasts.at(-1), ["Prompt enhancement cancelled", "info"]);
	// The cancel handed the border back to pi.
	assert.equal(plain(h.editor()!.render(100)[0]!), "─".repeat(100));
	assert.equal(h.enhanceCalls[0]!.options.signal.aborted, true);
	const toastsAfterCancel = h.toasts.length;
	release({ stopReason: "stop", content: [{ type: "text", text: "LATE" }] });
	await first;
	assert.deepEqual(h.editorWrites, []);
	assert.equal(h.toasts.length, toastsAfterCancel);
});

test("enhance: a cancelled request's stale reply never touches the next request's border or editor", async () => {
	const h = primed();
	const releaseFirst = heldReply(h);
	const first = h.press("alt+e");
	await h.press("alt+e");
	const releaseSecond = heldReply(h);
	const second = h.press("alt+e");
	// The second request owns the border now, and its line is fixed until the next tick.
	const shown = h.editor()!.render(100)[0]!;
	assert.match(plain(shown), /^── ⠋ Enhancing prompt… /);
	releaseFirst({ stopReason: "stop", content: [{ type: "text", text: "STALE" }] });
	await first;
	assert.equal(h.editor()!.render(100)[0]!, shown);
	assert.deepEqual(h.editorWrites, []);
	releaseSecond({ stopReason: "stop", content: [{ type: "text", text: "SECOND" }] });
	await second;
	assert.deepEqual(h.editorWrites, ["SECOND"]);
});

test("enhance: a reply that arrives after the draft or the session changed is not applied", async () => {
	const changed = (h: ReturnType<typeof harness>): void => {
		assert.deepEqual(h.toasts.at(-1), ["Prompt not applied (draft changed)", "warning"]);
		assert.deepEqual(h.editorWrites, []);
	};
	// The user kept typing while the request was in flight.
	const h = primed();
	let release = heldReply(h);
	let pending = h.press("alt+e");
	h.setEditor("fix the bug, but better");
	release({ stopReason: "stop", content: [{ type: "text", text: "ENHANCED" }] });
	await pending;
	changed(h);
	// The session identity moved (a switch or a compaction).
	release = heldReply(h);
	pending = h.press("alt+e");
	h.session.id = "s2";
	release({ stopReason: "stop", content: [{ type: "text", text: "ENHANCED" }] });
	await pending;
	changed(h);
});

test("enhance: the branch tip moving while the request runs does not drop the write-back", async (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const h = primed();
	const release = heldReply(h);
	const pending = h.press("alt+e");
	// The agent settles mid-request and its reply moves the leaf: the editor itself is unaffected,
	// so the rewrite still applies — the branch is not part of the write-back's identity.
	h.session.leaf = "leaf2";
	release({ stopReason: "stop", content: [{ type: "text", text: "ENHANCED" }] });
	await pending;
	assert.deepEqual(h.editorWrites, ["ENHANCED"]);
	assert.deepEqual(h.toasts.at(-1), ["Prompt enhanced (0.0s)", "info"]);
});

test("enhance: a request that runs past 60 s is aborted and reported", async () => {
	const h = primed();
	replyOnAbort(h);
	const pending = h.press("alt+e");
	const call: EnhanceCall | undefined = h.enhanceCalls[0];
	h.flushTimeouts();
	await pending;
	assert.equal(call!.options.signal.aborted, true);
	assert.deepEqual(h.toasts.at(-1), ["Prompt enhancement timed out", "warning"]);
	assert.deepEqual(h.editorWrites, []);
	// The timeout settled the flow itself, so the border and its tick are back to pi's before the reply lands.
	assert.equal(plain(h.editor()!.render(100)[0]!), "─".repeat(100));
	assert.ok(![...h.intervals.values()].some((i) => i.ms === 200));
});

test("enhance: a provider whose promise never settles still loses the status at 60 s and Alt+E starts over", async (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const h = primed();
	// The provider ignores the abort entirely: the promise never resolves, so the settle path never runs.
	h.replyEnhance(() => new Promise<EnhanceReply>(() => {}));
	const stranded = h.press("alt+e");
	h.flushTimeouts();
	// The timeout settles the request on its own: no status in the border, no tick, the timeout named in a warning.
	assert.equal(plain(h.editor()!.render(100)[0]!), "─".repeat(100));
	assert.ok(![...h.intervals.values()].some((i) => i.ms === 200));
	assert.ok(![...h.timeouts.values()].some((timer) => timer.ms === 60_000));
	assert.deepEqual(h.toasts.at(-1), ["Prompt enhancement timed out", "warning"]);
	assert.deepEqual(h.editorWrites, []);
	// The flow is idle again, so the next Alt+E starts a fresh request instead of cancelling nothing.
	h.replyEnhance(() => ({ stopReason: "stop", content: [{ type: "text", text: "SECOND" }] }));
	await h.press("alt+e");
	assert.equal(h.enhanceCalls.length, 2);
	assert.deepEqual(h.editorWrites, ["SECOND"]);
	assert.deepEqual(h.toasts.at(-1), ["Prompt enhanced (0.0s)", "info"]);
	// The first request's promise never settles — that is the fixture, not a leak.
	void stranded;
});

test("enhance: a rejected model call names its cleaned message in the failure toast", async () => {
	const h = primed();
	// A newline inside a provider error must not survive into a single-line toast.
	h.replyEnhance(() => Promise.reject(new Error("provider 401: bad\nrequest")));
	await h.press("alt+e");
	assert.deepEqual(h.toasts.at(-1), ["Prompt enhancement failed (provider 401: badrequest)", "warning"]);
	assert.deepEqual(h.editorWrites, []);
});

test("enhance: other failures leave the editor alone", async () => {
	const h = primed();
	h.replyEnhance(() => ({ stopReason: "error", content: [{ type: "text", text: "provider exploded" }] }));
	await h.press("alt+e");
	assert.deepEqual(h.toasts.at(-1), ["Prompt enhancement failed (error)", "warning"]);
	assert.deepEqual(h.editorWrites, []);
	// A rejection that is not an Error carries no message either: the fallback reason stands.
	h.replyEnhance(() => Promise.reject("hard failure"));
	await h.press("alt+e");
	assert.deepEqual(h.toasts.at(-1), ["Prompt enhancement failed (error)", "warning"]);
	assert.deepEqual(h.editorWrites, []);
	h.replyEnhance(() => ({ stopReason: "stop", content: [{ type: "text", text: "   " }] }));
	await h.press("alt+e");
	assert.deepEqual(h.toasts.at(-1), ["Prompt enhancement failed (empty response)", "warning"]);
	assert.deepEqual(h.editorWrites, []);
});

test("enhance: enhance.enabled false and non-tui modes refuse without a request", async () => {
	const off = primed(() => ({ piPrism: { enhance: { enabled: false } } }));
	await off.press("alt+e");
	assert.deepEqual(off.toasts.at(-1), ["Prompt enhancement is off", "warning"]);
	assert.equal(off.enhanceCalls.length, 0);
	const rpc = primed();
	rpc.ctx.mode = "rpc";
	await rpc.press("alt+e");
	assert.deepEqual(rpc.toasts.at(-1), ["piPrism requires terminal mode", "info"]);
	assert.equal(rpc.enhanceCalls.length, 0);
});

test("enhance: no model selected warns and sends nothing", async () => {
	const h = primed();
	h.ctx.model = undefined;
	await h.press("alt+e");
	assert.deepEqual(h.toasts.at(-1), ["No model selected", "warning"]);
	assert.equal(h.enhanceCalls.length, 0);
	assert.equal(h.widgets.size, 0);
});

test("enhance: it works with the status bar off", async () => {
	const h = primed(() => ({ piPrism: { enabled: false } }));
	const release = heldReply(h);
	const pending = h.press("alt+e");
	// The status bar's switch does not gate this: the editor is still replaced, and still carries the status.
	assert.match(plain(h.editor()!.render(100)[0]!), /^── ⠋ Enhancing prompt… /);
	release({ stopReason: "stop", content: [{ type: "text", text: "ENHANCED" }] });
	await pending;
	assert.deepEqual(h.editorWrites, ["ENHANCED"]);
});

test("enhance: recent conversation is attached only when context is on and fits the budget, and the toast says how much", async (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const h = primed(() => ({ piPrism: { enhance: { context: { maxChars: 2000 } } } }));
	// Three 1500-character turns against a 1900-character room: whole turns only, so exactly one travels.
	for (let i = 0; i < 3; i++) pushTurn(h, "u".repeat(750), "a".repeat(750));
	h.setEditor("d".repeat(100));
	await h.press("alt+e");
	assert.ok(h.enhanceCalls[0]!.userText.includes("referenceConversation"));
	assert.equal(h.toasts.at(-1)![0], "Prompt enhanced (0.0s · 1 turn, 1.5k chars)");
	const off = primed(() => ({ piPrism: { enhance: { context: { enabled: false } } } }));
	pushTurn(off, "u".repeat(750), "a".repeat(750));
	off.setEditor("d".repeat(100));
	await off.press("alt+e");
	// Without context the request is the bare draft, and the toast names no turns.
	assert.ok(!off.enhanceCalls[0]!.userText.includes("referenceConversation"));
	assert.ok(off.enhanceCalls[0]!.userText.includes("User draft (JSON string)"));
	assert.equal(off.toasts.at(-1)![0], "Prompt enhanced (0.0s)");
});

test("enhance: an agent run in flight does not block enhancing and history comes from the turns before it", async () => {
	const h = primed();
	pushTurn(h, "earlier question", "earlier answer");
	// The branch ends with a user entry no assistant has answered: the agent is still running.
	h.session.branch.push({
		type: "message",
		message: { role: "user", content: [{ type: "text", text: "queued while the agent runs" }] },
	});
	await h.press("alt+e");
	assert.ok(h.enhanceCalls[0]!.userText.includes("earlier question"));
	assert.ok(!h.enhanceCalls[0]!.userText.includes("queued while the agent runs"));
	assert.deepEqual(h.editorWrites, ["ENHANCED"]);
});

test("enhance: a configured model resolves by the longest provider prefix and an unknown one falls back with a warning", async (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const h = primed(() => ({ piPrism: { enhance: { model: "openrouter/moonshotai/kimi" } } }));
	h.setModels([{ provider: "openrouter", id: "moonshotai/kimi", name: "Kimi", reasoning: true }]);
	await h.press("alt+e");
	// The id keeps its inner slash; only the provider prefix was split off.
	assert.equal(h.enhanceCalls[0]!.model.provider, "openrouter");
	assert.equal(h.enhanceCalls[0]!.model.id, "moonshotai/kimi");
	assert.deepEqual(h.editorWrites, ["ENHANCED"]);
	const unknown = primed(() => ({ piPrism: { enhance: { model: "nope/x" } } }));
	await unknown.press("alt+e");
	assert.equal(unknown.enhanceCalls[0]!.model.id, "m");
	assert.deepEqual(unknown.toasts[0], ['Enhance model "nope/x" not found; using the current model', "warning"]);
	assert.deepEqual(unknown.toasts.at(-1), ["Prompt enhanced (0.0s)", "info"]);
	// A whitespace-only ref is unset: the current model, and no not-found warning at all.
	const blank = primed(() => ({ piPrism: { enhance: { model: "   " } } }));
	await blank.press("alt+e");
	assert.equal(blank.enhanceCalls[0]!.model.id, "m");
	assert.deepEqual(blank.toasts, [["Prompt enhanced (0.0s)", "info"]]);
});

test("enhance: thinking defaults to the model's lowest level and follows piPrism.enhance.thinking", async () => {
	const mapped = primed();
	mapped.ctx.model = { ...MODEL, thinkingLevelMap: { off: null } };
	await mapped.press("alt+e");
	// "off" is mapped away, so the lowest level the model can actually go to is "minimal".
	assert.equal(mapped.enhanceCalls[0]!.options.reasoning, "minimal");
	const configured = primed(() => ({ piPrism: { enhance: { thinking: "low" } } }));
	await configured.press("alt+e");
	assert.equal(configured.enhanceCalls[0]!.options.reasoning, "low");
	const plain = primed();
	plain.ctx.model = { ...MODEL, reasoning: false };
	await plain.press("alt+e");
	// No reasoning at all: the level is undefined and the request carries no reasoning key.
	assert.equal(plain.enhanceCalls[0]!.options.reasoning, undefined);
});

test("enhance: a custom system prompt wins over the built-in one and promptFile wins over both", async () => {
	const custom = primed(() => ({ piPrism: { enhance: { systemPrompt: "CUSTOM" } } }));
	await custom.press("alt+e");
	assert.equal(custom.enhanceCalls[0]!.systemPrompt, "CUSTOM");
	const file = primed(() => ({ piPrism: { enhance: { systemPrompt: "CUSTOM", promptFile: "/tmp/x.md" } } }));
	file.setPromptFile("FILE");
	await file.press("alt+e");
	assert.equal(file.enhanceCalls[0]!.systemPrompt, "FILE");
	// With history attached the reference rules are appended even under a custom prompt.
	const withHistory = primed(() => ({ piPrism: { enhance: { systemPrompt: "CUSTOM" } } }));
	pushTurn(withHistory, "q", "a");
	await withHistory.press("alt+e");
	assert.equal(withHistory.enhanceCalls[0]!.systemPrompt, `CUSTOM\n${CONTEXT_RULES}`);
});

test("enhance: session_shutdown and /prism reload cancel an enhancement in flight and leave no widget or timer behind", async () => {
	const noLeftovers = (h: ReturnType<typeof harness>): void => {
		assert.equal(h.widgets.size, 0);
		assert.ok(![...h.intervals.values()].some((i) => i.ms === 200));
		assert.ok(![...h.timeouts.values()].some((t) => t.ms === 60_000));
	};
	// Shutdown happens outside the flow: no toast, the request just dies quietly.
	const h = primed();
	replyOnAbort(h);
	const pending = h.press("alt+e");
	h.fire("session_shutdown");
	await pending;
	assert.equal(h.toasts.length, 0);
	noLeftovers(h);
	// A reload cancels with the toast before re-reading settings.
	const r = primed();
	replyOnAbort(r);
	const pendingReload = r.press("alt+e");
	await r.prism()("reload", r.ctx);
	await pendingReload;
	assert.deepEqual(r.toasts.at(-2), ["Prompt enhancement cancelled", "info"]);
	assert.deepEqual(r.toasts.at(-1), ["prism reloaded", "info"]);
	noLeftovers(r);
});

test("enhance: /prism off, /prism on, /prism reload and a second session_start do not reconstruct an already-installed editor", async () => {
	const h = primed();
	const installed = h.editor();
	assert.equal(h.editorSetCalls.length, 1);
	await h.prism()("off", h.ctx);
	await h.prism()("on", h.ctx);
	await h.prism()("reload", h.ctx);
	h.fire("session_start");
	assert.equal(h.editorSetCalls.length, 1);
	assert.equal(h.editor(), installed);
});

test("enhance: /prism reload releases EnhanceEditor when disabled and installs it when re-enabled, leaving a foreign editor untouched", async () => {
	let enabled = true;
	const h = primed(() => ({ piPrism: { enhance: { enabled } } }));
	assert.ok(h.editor() instanceof EnhanceEditor);
	enabled = false;
	await h.prism()("reload", h.ctx);
	assert.equal(h.ctx.ui.getEditorComponent(), undefined);
	assert.equal(h.editor(), undefined);
	assert.equal(h.editorSetCalls.at(-1), undefined);

	// Re-enabling mid-session installs EnhanceEditor again so Alt+E uses the border.
	enabled = true;
	await h.prism()("reload", h.ctx);
	assert.ok(h.editor() instanceof EnhanceEditor);
	const release = heldReply(h);
	const pending = h.press("alt+e");
	assert.match(plain(h.editor()!.render(100)[0]!), /^── ⠋ Enhancing prompt… /);
	assert.equal(h.widgets.has("pi-prism-enhance"), false);
	release({ stopReason: "stop", content: [{ type: "text", text: "ENHANCED" }] });
	await pending;

	// Disabling while another extension owns the editor must never clear that foreign editor.
	const foreign: EditorFactory = () => ({ render: () => [] }) as unknown as ReturnType<EditorFactory>;
	h.ctx.ui.setEditorComponent(foreign);
	const before = h.editorSetCalls.length;
	enabled = false;
	await h.prism()("reload", h.ctx);
	assert.equal(h.ctx.ui.getEditorComponent(), foreign);
	assert.equal(h.editorSetCalls.length, before);
});

test("enhance: if another extension replaces the editor after session_start or mid-request, progress dynamically falls back to the widget and cleans up", async () => {
	const foreign: EditorFactory = () => ({ render: () => [] }) as unknown as ReturnType<EditorFactory>;
	const h = primed();
	h.ctx.thinkingLevel = "high";

	// Replaced after session_start, before Alt+E: falls back immediately to the widget.
	h.ctx.ui.setEditorComponent(foreign);
	replyOnAbort(h);
	let pending = h.press("alt+e");
	assert.equal(h.widgets.has("pi-prism-enhance"), true);
	assert.match(plain(h.renderWidget("pi-prism-enhance", 100)[0]!), /^── ⠋ Enhancing prompt… /);
	await h.press("alt+e");
	await pending;
	assert.equal(h.widgets.has("pi-prism-enhance"), false);

	// Replaced mid-request between ticks: clears the old border line, moves to the widget, and clears it on cancel.
	h.ctx.ui.setEditorComponent(undefined);
	h.fire("session_start");
	const ownEditor = h.editor()!;
	h.setEditor("fix the bug");
	replyOnAbort(h);
	pending = h.press("alt+e");
	assert.match(plain(ownEditor.render(100)[0]!), /^── ⠋ Enhancing prompt… /);
	h.ctx.ui.setEditorComponent(foreign);
	h.tick(200);
	assert.equal(plain(ownEditor.render(100)[0]!), "─".repeat(100));
	assert.equal(h.widgets.has("pi-prism-enhance"), true);
	await h.press("alt+e");
	await pending;
	assert.equal(h.widgets.has("pi-prism-enhance"), false);
});

test("enhance: a whitespace-only enhance.model renders as current in /prism enhance status", async () => {
	const h = primed(() => ({ piPrism: { enhance: { model: "   " } } }));
	await h.prism()("enhance status", h.ctx);
	assert.deepEqual(h.toasts.at(-1), [
		"enhance on · model current (p/m) · thinking lowest · context on, 3 turns, 8000 chars · Alt+E",
		"info",
	]);
});

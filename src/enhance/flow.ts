// Pure state machine and user-facing copy for the Alt+E enhancement flow: preflight checks on the
// draft, the in-flight request state, the progress and completion lines, and the reply outcome.
// No I/O and no dependency on pi, so every rule is unit-tested directly and the notification copy
// the wiring task shows is assembled nowhere else.

import { cleanOutput, DRAFT_MAX } from "./prompt.ts";

/** The slice of a completed model call the flow reasons about, independent of pi's message types. */
export interface EnhanceReply {
	stopReason: string | undefined;
	content: readonly { type: string; text?: string }[];
}

export type EnhanceStatus = "idle" | "enhancing";

/**
 * Identity of the editor the request was built from. The write-back fires only while both still
 * match, so a draft the user keeps typing (or a session that moved) is never overwritten.
 */
export interface EnhanceSnapshot {
	sessionId: string;
	draft: string;
}

export interface EnhanceState {
	status: EnhanceStatus;
	controller: AbortController | undefined;
	snapshot: EnhanceSnapshot | undefined;
	startMs: number;
	turnCount: number;
}

export function initialState(): EnhanceState {
	return { status: "idle", controller: undefined, snapshot: undefined, startMs: 0, turnCount: 0 };
}

/** Marks a request as in flight; `now` and `turnCount` feed the progress and completion lines later. */
export function begin(
	state: EnhanceState,
	snapshot: EnhanceSnapshot,
	controller: AbortController,
	now: number,
	turnCount: number,
): void {
	state.status = "enhancing";
	state.controller = controller;
	state.snapshot = snapshot;
	state.startMs = now;
	state.turnCount = turnCount;
}

export function finish(state: EnhanceState): void {
	// Reset in place rather than by reassignment: callers hold this shared object across events, so
	// handing back a fresh one would leave them reading the stale enhancing snapshot forever.
	Object.assign(state, initialState());
}

/**
 * Whether the in-flight request still targets the editor exactly as it stood when the request began.
 * The branch tip is deliberately ignored: the write-back lands in the editor, which is independent
 * of the branch, so the agent's own reply, a compaction or a /tree jump moving the leaf mid-request
 * must not drop a valid rewrite — a session switch is caught by the session id, typing by the draft.
 */
export function sameTarget(state: EnhanceState, now: EnhanceSnapshot): boolean {
	const held = state.snapshot;
	if (held === undefined) return false;
	return held.sessionId === now.sessionId && held.draft === now.draft;
}

export type Preflight = { ok: true; draft: string } | { ok: false; message: string };

// A draft whose first non-blank character is "/" is a pi command, not prose: rewriting it would
// turn the command name into text pi no longer recognizes. The blank and command checks run before
// the length check, because those drafts are not enhancement targets at all — their messages should
// say why, not measure them.
export function preflight(draft: string): Preflight {
	const trimmed = draft.trim();
	if (trimmed.length === 0) return { ok: false, message: "Nothing to enhance" };
	if (trimmed.startsWith("/")) return { ok: false, message: "Commands are not enhanced" };
	if (draft.length > DRAFT_MAX) return { ok: false, message: `Draft is too long to enhance (>${DRAFT_MAX} chars)` };
	return { ok: true, draft };
}

/** Braille spinner frames for the progress line, matching pi's own loading animation style. */
export const SPIN_FRAMES: readonly string[] = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export function progressLine(elapsedMs: number, frame: number, keyLabel: string): string {
	// The tick counter grows without bound, so the frame index wraps instead of being clamped.
	const spin = SPIN_FRAMES[frame % SPIN_FRAMES.length]!;
	return `${spin} Enhancing prompt… ${(elapsedMs / 1000).toFixed(1)}s (${keyLabel} to cancel)`;
}

// Counts past 999 switch to one decimal with a "k" suffix so a long context stays one short word;
// below that the exact number is more useful than an approximation.
function formatChars(chars: number): string {
	return chars < 1000 ? String(chars) : `${(chars / 1000).toFixed(1)}k`;
}

export function doneLine(elapsedMs: number, turnCount: number, chars: number): string {
	const seconds = (elapsedMs / 1000).toFixed(1);
	if (turnCount === 0) return `Prompt enhanced (${seconds}s)`;
	return `Prompt enhanced (${seconds}s · ${turnCount} ${turnCount === 1 ? "turn" : "turns"}, ${formatChars(chars)} chars)`;
}

export type Outcome = { type: "apply"; text: string } | { type: "skip"; message: string };

// Providers split one reply across several parts and reasoning models interleave non-text blocks
// among them, so the prompt text is every text part concatenated in order.
function textOf(content: EnhanceReply["content"]): string {
	return content
		.filter((part) => part.type === "text")
		.map((part) => part.text ?? "")
		.join("");
}

/**
 * Names the ending of an enhancement attempt. The caller's `failure` verdict outranks whatever the
 * reply carries: on a timeout or a cancel the request never completed, so its stop reason describes
 * a dead attempt rather than a model verdict. Otherwise an `aborted` stop reason is a cancel, any
 * other non-`stop` reason is a named failure, and an empty cleaned reply is the empty-response
 * failure; only a reply with prompt text applies.
 */
export function outcome(
	reply: EnhanceReply | undefined,
	draft: string,
	failure: "timeout" | "cancelled" | "error" | undefined,
): Outcome {
	if (failure === "timeout") return { type: "skip", message: "Prompt enhancement timed out" };
	if (failure === "cancelled") return { type: "skip", message: "Prompt enhancement cancelled" };
	const stopReason = reply?.stopReason;
	// The reply that triggered the error keeps its own reason in the message; when none came back
	// the fallback is the failure kind itself.
	if (failure === "error") return { type: "skip", message: `Prompt enhancement failed (${stopReason ?? "error"})` };
	if (stopReason === "aborted") return { type: "skip", message: "Prompt enhancement cancelled" };
	if (stopReason !== undefined && stopReason !== "stop")
		return { type: "skip", message: `Prompt enhancement failed (${stopReason})` };
	// A missing reply with no failure is a caller bug, but reporting it as an empty response keeps
	// the flow from ever crashing on the way to a notification.
	const text = reply === undefined ? "" : cleanOutput(textOf(reply.content), draft);
	if (text.length === 0) return { type: "skip", message: "Prompt enhancement failed (empty response)" };
	return { type: "apply", text };
}

// The configured ref may or may not carry a provider prefix, and a model id may itself contain
// slashes ("moonshotai/kimi"), so the ref is split on the longest known provider prefix rather
// than on the first slash.
export function splitModelRef(ref: string, providers: readonly string[]): { provider: string; id: string } | undefined {
	let best: { provider: string; id: string } | undefined;
	for (const provider of providers) {
		const prefix = `${provider}/`;
		if (!ref.startsWith(prefix)) continue;
		const id = ref.slice(prefix.length);
		// "zai/" names no model, so an empty id is refused like a bare ref.
		if (id.length === 0) continue;
		if (best === undefined || provider.length > best.provider.length) best = { provider, id };
	}
	return best;
}

export function formatEnhanceStatus(
	s: {
		enabled: boolean;
		model: string;
		thinking: string;
		context: { enabled: boolean; turns: number; maxChars: number };
	},
	currentModel: string,
): string {
	const model = s.model.length > 0 ? s.model : `current (${currentModel})`;
	const context = s.context.enabled ? `on, ${s.context.turns} turns, ${s.context.maxChars} chars` : "off";
	return `enhance ${s.enabled ? "on" : "off"} · model ${model} · thinking ${s.thinking} · context ${context} · Alt+E`;
}

export function parseEnhanceArgs(tokens: readonly string[]): { type: "run" } | { type: "status" } | { type: "usage" } {
	if (tokens.length === 0) return { type: "run" };
	if (tokens.length === 1 && tokens[0] === "status") return { type: "status" };
	return { type: "usage" };
}

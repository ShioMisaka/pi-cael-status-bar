// Pure attention state machine: alert eligibility, subagent tracking, tab-title formatting and volume parsing.
// No I/O and no dependency on pi, so every rule is unit-tested directly.

import { basename } from "node:path";

/** Tab-title indicator dot: green for completion, red for error. */
export type Mark = "done" | "error";

/** Built-in synthesized notification tones. */
export type SoundKind = "done" | "error" | "question";

export interface AttentionState {
	/** Active tab-title dot; null means the title is unprefixed. */
	mark: Mark | null;
	/** Stop reason of the latest assistant message in the current run. */
	lastStopReason: string | undefined;
	/** Identifiers of active background subagents and workflows suppressing alerts. */
	running: Set<string>;
}

export function initialState(): AttentionState {
	return { mark: null, lastStopReason: undefined, running: new Set() };
}

/** Matches pi's own window title format (`π - <name> - <dir>`, or `π - <dir>` without a session name). */
export function baseTitle(sessionName: string | undefined, cwd: string): string {
	const dir = basename(cwd);
	return sessionName ? `π - ${sessionName} - ${dir}` : `π - ${dir}`;
}

const EMOJI = { done: "🟢", error: "🔴" } as const satisfies Record<Mark, string>;

/** Prepends the status dot to the base title, or returns the base unchanged when `mark` is null. */
export function titleFor(mark: Mark | null, base: string): string {
	return mark === null ? base : `${EMOJI[mark]} ${base}`;
}

/** Called on `agent_start`: clears the dot and last stop reason, returning whether a dot was previously shown. */
export function beginRun(state: AttentionState): boolean {
	const had = state.mark !== null;
	state.mark = null;
	state.lastStopReason = undefined;
	return had;
}

/** Records the stop reason from `message_end` when the message came from the assistant. */
export function noteAssistantStopReason(state: AttentionState, role: string, stopReason: string | undefined): void {
	if (role !== "assistant") return;
	state.lastStopReason = stopReason;
}

/** Tracks an active background subagent or workflow; undefined ids are ignored at the event-bus boundary. */
export function noteSubagentStarted(state: AttentionState, id: string | undefined): void {
	if (id !== undefined) state.running.add(id);
}

/** Removes a finished (completed or failed) background subagent or workflow from the active set. */
export function noteSubagentFinished(state: AttentionState, id: string | undefined): void {
	if (id !== undefined) state.running.delete(id);
}

/** Clears all tracked background subagents/workflows (on `subagents:disposed` or manual reset). */
export function noteSubagentsDisposed(state: AttentionState): void {
	state.running.clear();
}

export type SettledAction = { type: "none" } | { type: "alert"; mark: Mark };

/**
 * Decides what to do on `agent_settled`: an Esc abort or any active background subagent/workflow suppresses
 * the alert; otherwise the last assistant `error` stop reason triggers `"error"`, and everything else `"done"`.
 */
export function settle(state: AttentionState, aborted: boolean): SettledAction {
	if (aborted || state.running.size > 0) return { type: "none" };
	return { type: "alert", mark: state.lastStopReason === "error" ? "error" : "done" };
}

/** Parses a 0–100 integer volume (optional trailing `%`); returns null on any invalid input. */
export function parseVolume(raw: string): number | null {
	const match = /^(\d+)%?$/.exec(raw.trim());
	if (!match) return null;
	const value = Number(match[1]);
	return Number.isInteger(value) && value >= 0 && value <= 100 ? value : null;
}

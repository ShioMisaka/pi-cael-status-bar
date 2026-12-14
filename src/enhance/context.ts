// Pure selection of the recent completed conversation turns that travel with an
// enhancement request. The walk runs backwards over the branch so the newest turns
// win the budget, and an aborted or errored reply bounds what counts as history.

import type { RefMessage } from "./prompt.ts";

/** Structural subset of a pi branch entry the collector reads; tests pass plain objects. */
export interface BranchEntryLike {
	type: string;
	message?: { role?: string; stopReason?: string; content?: unknown };
}

/** Flattens a pi message content into plain text: a bare string passes through, and text parts join with `sep`. */
export function contentText(content: unknown, sep = "\n"): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const parts: string[] = [];
	for (const part of content) {
		if (
			typeof part === "object" &&
			part !== null &&
			(part as { type?: unknown }).type === "text" &&
			typeof (part as { text?: unknown }).text === "string"
		) {
			parts.push((part as { text: string }).text);
		}
	}
	return parts.join(sep);
}

/** Total characters a set of messages contributes to the request; the budget arithmetic keys on this. */
export function turnChars(turns: readonly RefMessage[]): number {
	return turns.reduce((sum, message) => sum + message.content.length, 0);
}

/**
 * Collects the recent completed user/assistant turns of the branch, newest turns first in
 * the walk, and returns them flattened and chronological (oldest first).
 *
 * The walk rules exist because pi's branch is a flat list, not a turn list: a multi-tool
 * exchange looks like assistant("toolUse") → toolResult → assistant("stop"), and only the
 * final "stop" reply of that chain stands on its own as the turn's answer. An aborted or
 * errored reply ends the walk entirely — what came before it no longer reflects the
 * conversation the user experienced.
 */
export function recentTurns(
	entries: readonly BranchEntryLike[],
	opts: { draft: string; maxTurns: number; maxChars: number },
): RefMessage[] {
	const room = opts.maxChars - opts.draft.length;
	if (room <= 0) return [];
	const newestFirst: RefMessage[][] = [];
	let pending: string | undefined;
	for (let i = entries.length - 1; i >= 0; i--) {
		const entry = entries[i];
		if (entry.type !== "message" || entry.message === undefined) continue;
		const { role, stopReason, content } = entry.message;
		if (role === "user") {
			// A user message with no pending reply is an unfinished turn at the tail, not history.
			if (pending !== undefined) {
				const text = contentText(content);
				// A blank half would send the model an empty-side turn, so the pair must both speak.
				if (text.trim().length > 0 && pending.trim().length > 0) {
					newestFirst.push([
						{ role: "user", content: text },
						{ role: "assistant", content: pending },
					]);
				}
				pending = undefined;
			}
			continue;
		}
		if (role === "assistant") {
			if (stopReason === "aborted" || stopReason === "error") break;
			// Anything other than "stop" is an intermediate tool-call reply that never stands alone.
			if (stopReason === "stop") pending = contentText(content);
		}
		// toolResult (and any other role) carries no prose the model needs.
	}
	const selected: RefMessage[][] = [];
	let used = 0;
	let taken = 0;
	for (const turn of newestFirst) {
		// Whole turns only: the first that does not fit ends the walk, so history stays contiguous.
		if (taken >= opts.maxTurns) break;
		const chars = turnChars(turn);
		if (used + chars > room) break;
		used += chars;
		taken++;
		selected.push(turn);
	}
	// Turn order flips to oldest first, but each turn keeps its user-then-assistant order.
	return selected.toReversed().flat();
}

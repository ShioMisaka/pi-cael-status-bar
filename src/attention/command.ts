// Pure command parser and status formatter for `/prism attention ...`.

import { type AttentionState, type Mark, parseVolume, type SoundKind } from "./decision.ts";
import type { AttentionPatch } from "./persist.ts";

const ATTENTION_USAGE =
	"Usage: /prism attention [on|off|sound on|off|title on|off|volume [0-100]|done|error|question|clear|status]";

type AttentionCommand =
	| { type: "status" }
	| { type: "patch"; patch: AttentionPatch; summary: string; previewVolume?: number }
	| { type: "query_volume" }
	| { type: "preview"; kind: SoundKind; mark: Mark | null }
	| { type: "clear" }
	| { type: "error"; message: string };

export function formatVolume(volume: number): string {
	return volume === 0 ? "0% (muted)" : `${volume}%`;
}

export function formatAttentionStatus(
	cfg: { enabled: boolean; sound: boolean; volume: number; title: boolean },
	state: AttentionState,
	runningSubagents: number,
): string {
	const soundText = cfg.sound ? `on (${formatVolume(cfg.volume)})` : "off";
	return `attention: ${cfg.enabled ? "on" : "off"} · sound: ${soundText} · title: ${cfg.title ? "on" : "off"} · mark: ${state.mark ?? "none"} · subagents: ${runningSubagents}`;
}

/** Parses tokens following `/prism attention` into a typed command action. */
export function parseAttentionCommand(tokens: readonly string[]): AttentionCommand {
	const [sub = "status", ...rest] = tokens;
	if (sub === "status" && rest.length === 0) return { type: "status" };
	if ((sub === "on" || sub === "off") && rest.length === 0)
		return { type: "patch", patch: { enabled: sub === "on" }, summary: `attention ${sub}` };
	if ((sub === "sound" || sub === "title") && rest.length === 1 && (rest[0] === "on" || rest[0] === "off")) {
		const on = rest[0] === "on";
		return {
			type: "patch",
			patch: sub === "sound" ? { sound: on } : { title: on },
			summary: `attention ${sub} ${rest[0]}`,
		};
	}
	if (sub === "volume") {
		if (rest.length === 0) return { type: "query_volume" };
		const parsed = rest.length === 1 ? parseVolume(rest[0]!) : null;
		if (parsed === null) return { type: "error", message: "attention volume must be an integer 0–100" };
		return {
			type: "patch",
			patch: { volume: parsed },
			summary: `attention volume: ${formatVolume(parsed)}`,
			previewVolume: parsed > 0 ? parsed : undefined,
		};
	}
	if ((sub === "done" || sub === "error") && rest.length === 0) return { type: "preview", kind: sub, mark: sub };
	if (sub === "question" && rest.length === 0) return { type: "preview", kind: "question", mark: null };
	if (sub === "clear" && rest.length === 0) return { type: "clear" };
	return { type: "error", message: ATTENTION_USAGE };
}

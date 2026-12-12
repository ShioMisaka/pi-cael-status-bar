// Public facade for the attention subsystem — everything outside `src/attention/` imports from here only.

import type { SoundKind } from "./decision.ts";
import {
	type AttentionPatch,
	defaultSettingsPath,
	type PersistResult,
	projectSettingsPath,
	readAttentionFromFile,
	writeAttentionPatch,
} from "./persist.ts";
import { playSound } from "./sound.ts";

export { formatAttentionStatus, formatVolume, parseAttentionCommand } from "./command.ts";
export {
	type AttentionState,
	baseTitle,
	beginRun,
	initialState,
	type Mark,
	noteAssistantStopReason,
	noteSubagentFinished,
	noteSubagentStarted,
	noteSubagentsDisposed,
	type SettledAction,
	type SoundKind,
	settle,
	titleFor,
} from "./decision.ts";
export type { AttentionPatch, PersistResult } from "./persist.ts";

/** Injectable I/O boundary for attention: audio playback and global settings persistence. */
export interface AttentionIO {
	play(kind: SoundKind, volume: number): void;
	persist(patch: AttentionPatch, cwd: string): PersistResult;
	readGlobal(): AttentionPatch | undefined;
	readProject(cwd: string): AttentionPatch | undefined;
}

export const SYSTEM_ATTENTION_IO: AttentionIO = {
	play: (kind, volume) => playSound(kind, volume),
	persist: (patch, cwd) => writeAttentionPatch(defaultSettingsPath(), patch, projectSettingsPath(cwd)),
	readGlobal: () => readAttentionFromFile(defaultSettingsPath()),
	readProject: (cwd) => readAttentionFromFile(projectSettingsPath(cwd)),
};

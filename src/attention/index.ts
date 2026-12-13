// Public facade for the attention subsystem — everything outside `src/attention/` imports from here only.

import type { AttentionIO } from "./controller.ts";
import { defaultSettingsPath, projectSettingsPath, readAttentionFromFile, writeAttentionPatch } from "./persist.ts";
import { playSound } from "./sound.ts";

export {
	type AttentionController,
	type AttentionControllerDeps,
	type AttentionIO,
	createAttention,
} from "./controller.ts";
export type { SoundKind } from "./decision.ts";
export type { AttentionPatch, PersistResult } from "./persist.ts";

export const SYSTEM_ATTENTION_IO: AttentionIO = {
	play: (kind, volume) => playSound(kind, volume),
	persist: (patch, cwd) => writeAttentionPatch(defaultSettingsPath(), patch, projectSettingsPath(cwd)),
	readGlobal: () => readAttentionFromFile(defaultSettingsPath()),
	readProject: (cwd) => readAttentionFromFile(projectSettingsPath(cwd)),
};

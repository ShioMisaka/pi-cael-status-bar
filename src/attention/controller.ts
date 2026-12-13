// Stateful runtime controller for attention alerts, tab-title marks, subagent tracking and `/prism attention`.

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { AttentionConfig } from "../config.ts";
import type { TimerHandle, Timers } from "../timers.ts";
import { formatAttentionStatus, formatVolume, parseAttentionCommand } from "./command.ts";
import {
	baseTitle,
	beginRun,
	initialState,
	type Mark,
	noteAssistantStopReason,
	noteSubagentFinished,
	noteSubagentStarted,
	noteSubagentsDisposed,
	type SoundKind,
	settle,
	titleFor,
} from "./decision.ts";
import { ATTENTION_PATCH_KEYS, type AttentionPatch, type PersistResult } from "./persist.ts";

/** Injectable I/O boundary for attention: audio playback and global settings persistence. */
export interface AttentionIO {
	play(kind: SoundKind, volume: number): void;
	persist(patch: AttentionPatch, cwd: string): PersistResult;
	readGlobal(): AttentionPatch | undefined;
	readProject(cwd: string): AttentionPatch | undefined;
}

interface AttentionControllerDeps {
	pi: Pick<ExtensionAPI, "getSessionName" | "events">;
	timers: Timers;
	io: AttentionIO;
	getCtx: () => ExtensionContext | undefined;
	getConfig: () => AttentionConfig;
	setConfig: (next: AttentionConfig) => void;
}

interface AttentionController {
	/** Merges persisted global attention edits onto `loaded` when this instance has mutated settings.json, honoring project overrides. */
	resolveConfig(loaded: AttentionConfig, cwd: string): AttentionConfig;
	/** Clears an active tab dot when updated config disables attention or title marks. */
	syncConfig(): void;
	/**
	 * Splits the tracked background set into plain agents and workflows: the set holds background agents,
	 * workflows and the agents a workflow owns. A foreground `Agent` call never emits `subagents:created`
	 * and is already on the row as a running tool.
	 */
	active(): { agents: number; workflows: number };
	/** Clears any active dot, cancels pending rename timer, and resets attention state (session_start / session_shutdown). */
	reset(): void;
	onAgentStart(): void;
	onMessageEnd(role: string, stopReason: string | undefined): void;
	onAgentSettled(aborted: boolean, c: ExtensionContext): void;
	onSessionInfoChanged(c: ExtensionContext): void;
	handleCommand(tokens: readonly string[], c: ExtensionContext): void;
}

export type { AttentionController, AttentionControllerDeps };

/** Extracts a string `id` at the untyped `pi.events` bus boundary. */
// pi-lens-ignore: no-unknown-parameters
function eventIdOf(data: unknown): string | undefined {
	const id = (data as { id?: unknown } | null | undefined)?.id;
	// pi-lens-ignore: no-runtime-typeof
	return typeof id === "string" ? id : undefined;
}

/** Prefixes workflow ids so they cannot collide with subagent ids in the running set. */
const WORKFLOW_PREFIX = "workflow:";

function workflowKey(id: string | undefined): string | undefined {
	return id === undefined ? undefined : `${WORKFLOW_PREFIX}${id}`;
}

/** Copies one persisted global key onto `target` unless the project `.pi/settings.json` overrides that key. */
function pickPersistedKey<K extends keyof AttentionConfig>(
	target: AttentionConfig,
	key: K,
	globalAttn: Partial<AttentionConfig>,
	projectAttn: Partial<AttentionConfig> | undefined,
): void {
	const value = globalAttn[key];
	if (value !== undefined && projectAttn?.[key] === undefined) target[key] = value;
}

/**
 * Applies freshly persisted global `piPrism.attention` keys onto a loaded `AttentionConfig`.
 * pi's `getSettings()` snapshot does not re-read `settings.json` after extension writes (including across
 * `/new` or `/resume` session starts); merging disk values for keys not overridden by project `.pi/settings.json`
 * keeps reloads and new sessions consistent without clobbering project overrides.
 */
function applyPersistedAttention(loaded: AttentionConfig, io: AttentionIO, cwd: string): AttentionConfig {
	const globalAttn = io.readGlobal();
	if (!globalAttn) return loaded;
	const projectAttn = io.readProject(cwd);
	const next = { ...loaded };
	for (const key of ATTENTION_PATCH_KEYS) pickPersistedKey(next, key, globalAttn, projectAttn);
	return next;
}

export function createAttention(deps: AttentionControllerDeps): AttentionController {
	const { pi, timers, io, getCtx, getConfig, setConfig } = deps;
	let state = initialState();
	// Process-lifetime flag: only flips after a successful write to global settings.json and is intentionally not
	// cleared on session_start, because pi only refreshes its in-memory settings snapshot on full `/reload`.
	let mutated = false;
	let titleTimer: TimerHandle | undefined;

	const stopTitleTimer = (): void => {
		if (titleTimer !== undefined) timers.clearTimeout(titleTimer);
		titleTimer = undefined;
	};

	const isTui = (c: ExtensionContext | undefined = getCtx()): boolean => c?.mode === "tui";

	/** Updates the tracked dot and terminal title; cancels any deferred rename re-apply timer. */
	const showMark = (mark: Mark | null): void => {
		stopTitleTimer();
		state.mark = mark;
		const ctx = getCtx();
		if (!isTui(ctx) || !ctx) return;
		ctx.ui.setTitle(titleFor(mark, baseTitle(pi.getSessionName(), ctx.cwd)));
	};

	/** Plays `kind` when in TUI mode and attention audio is enabled with non-zero volume. */
	const playAlert = (kind: SoundKind): void => {
		const cfg = getConfig();
		if (!isTui() || !cfg.enabled || !cfg.sound || cfg.volume <= 0) return;
		io.play(kind, cfg.volume);
	};

	/** Applies a partial attention update in-memory and persists it atomically to global settings.json. */
	const applyPatch = (c: ExtensionContext, patch: AttentionPatch, summary: string): void => {
		const next = { ...getConfig(), ...patch };
		setConfig(next);
		if ((!next.enabled || !next.title) && state.mark !== null) showMark(null);
		const res = io.persist(patch, c.cwd);
		if (res.ok) {
			mutated = true;
			const note = res.projectOverrides.length > 0 ? " (overridden by .pi/settings.json on reload)" : "";
			c.ui.notify(`${summary}${note}`, "info");
			return;
		}
		c.ui.notify(`${summary} (failed to save: ${res.reason}; applied for this session only)`, "warning");
	};

	// pi-subagents event bus: background subagents and workflows suppress alerts until they settle.
	pi.events.on("subagents:workflow_started", (data) => noteSubagentStarted(state, workflowKey(eventIdOf(data))));
	pi.events.on("subagents:workflow_settled", (data) => noteSubagentFinished(state, workflowKey(eventIdOf(data))));
	pi.events.on("subagents:created", (data) => noteSubagentStarted(state, eventIdOf(data)));
	pi.events.on("subagents:completed", (data) => noteSubagentFinished(state, eventIdOf(data)));
	pi.events.on("subagents:failed", (data) => noteSubagentFinished(state, eventIdOf(data)));
	pi.events.on("subagents:disposed", () => noteSubagentsDisposed(state));
	// @juicesharp/rpiv-ask-user-question emits this stable event when a questionnaire awaits user input.
	pi.events.on("rpiv:ask-user:prompt", () => playAlert("question"));

	return {
		resolveConfig: (loaded, cwd) => (mutated ? applyPersistedAttention(loaded, io, cwd) : loaded),
		syncConfig: () => {
			const cfg = getConfig();
			if ((!cfg.enabled || !cfg.title) && state.mark !== null) showMark(null);
		},
		active: () => {
			let agents = 0;
			let workflows = 0;
			for (const key of state.running) {
				if (key.startsWith(WORKFLOW_PREFIX)) workflows++;
				else agents++;
			}
			return { agents, workflows };
		},
		reset: () => {
			if (state.mark !== null) showMark(null);
			else stopTitleTimer();
			state = initialState();
		},
		onAgentStart: () => {
			if (beginRun(state)) showMark(null);
		},
		onMessageEnd: (role, stopReason) => {
			noteAssistantStopReason(state, role, stopReason);
		},
		onAgentSettled: (aborted, c) => {
			const cfg = getConfig();
			if (!cfg.enabled || !isTui(c)) return;
			const action = settle(state, aborted);
			if (action.type !== "alert") return;
			playAlert(action.mark);
			if (cfg.title) showMark(action.mark);
		},
		onSessionInfoChanged: (c) => {
			const cfg = getConfig();
			const mark = state.mark;
			if (mark === null || !cfg.enabled || !cfg.title || !isTui(c)) return;
			stopTitleTimer();
			// pi rewrites the window title on session rename; re-apply the active dot on the next tick.
			titleTimer = timers.setTimeout(() => {
				titleTimer = undefined;
				const latest = getConfig();
				if (state.mark === mark && latest.enabled && latest.title) showMark(mark);
			}, 0);
		},
		handleCommand: (tokens, c) => {
			const action = parseAttentionCommand(tokens);
			const cfg = getConfig();
			switch (action.type) {
				case "status":
					c.ui.notify(formatAttentionStatus(cfg, state), "info");
					return;
				case "query_volume":
					c.ui.notify(`attention volume: ${formatVolume(cfg.volume)}`, "info");
					return;
				case "patch":
					applyPatch(c, action.patch, action.summary);
					if (action.previewVolume !== undefined) io.play("done", action.previewVolume);
					return;
				case "preview":
					if (cfg.volume > 0) io.play(action.kind, cfg.volume);
					if (action.mark !== null) showMark(action.mark);
					return;
				case "clear":
					showMark(null);
					// Reset tracked background tasks as an escape hatch if a completion bus event was dropped.
					noteSubagentsDisposed(state);
					c.ui.notify("attention cleared (dot and subagent count reset)", "info");
					return;
				case "error":
					c.ui.notify(action.message, "info");
					return;
				default: {
					const _exhaustive: never = action;
					void _exhaustive;
					return;
				}
			}
		},
	};
}

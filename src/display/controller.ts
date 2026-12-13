// Stateful runtime controller for the compact tool rows: registers the one tool-renderer resolver with pi and owns
// the animation tick that redraws in-flight rows while their tool executes.

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Config, DisplayConfig } from "../config.ts";
import { fmtDuration } from "../text.ts";
import type { TimerHandle, Timers } from "../timers.ts";
import { isBuiltin } from "./classify.ts";
import { builtinRenderers } from "./renderer.ts";

interface DisplayControllerDeps {
	pi: Pick<ExtensionAPI, "registerToolRenderer">;
	timers: Timers;
	getCtx: () => ExtensionContext | undefined;
	getConfig: () => DisplayConfig;
	icons: () => Config["icons"];
}

interface DisplayController {
	/** Stops the animation tick when freshly loaded settings turn the compact rows off (/prism reload). */
	syncConfig(): void;
	/** Drops every row and stops the tick; runs on session_start, so a new session never inherits stale rows. */
	reset(): void;
	onToolStart(toolCallId: string, toolName: string): void;
	onToolEnd(toolCallId: string): void;
	/** Shows `Thinking… Ns` in pi's working status; the seconds move with the deltas themselves, so no timer of ours runs. */
	onThinkingDelta(): void;
	/** Hands pi's working status back the moment visible output streams, because thinking is over. */
	onVisibleDelta(): void;
	/** Same restore for a message that ends without visible output (a bare thought, an Esc, an error). */
	onAssistantMessageEnd(): void;
	/** Clears every tracked row and stops the tick, whatever is in flight (agent_end / session_shutdown). */
	clearTools(): void;
}

export type { DisplayController, DisplayControllerDeps };

export function createDisplay(deps: DisplayControllerDeps): DisplayController {
	const { pi, timers, getCtx, getConfig, icons } = deps;
	const inFlight = new Set<string>();
	// Each row's `invalidate`, keyed by its tool call id. pi renders a row before `tool_execution_start` too (the
	// call arrives while arguments still stream), so the renderer registers here whatever is in flight.
	const rows = new Map<string, () => void>();
	let tick: TimerHandle | undefined;

	// The tick runs only in a tui session with the compact rows on: a second Prism instance inside a subagent's
	// print-mode session must neither tick nor touch anything the user sees.
	const live = (): boolean => getCtx()?.mode === "tui" && getConfig().tools === "compact";

	const stopTick = (): void => {
		if (tick !== undefined) timers.clearInterval(tick);
		tick = undefined;
	};

	const clearTools = (): void => {
		inFlight.clear();
		rows.clear();
		stopTick();
	};

	// The clock behind `Thinking… Ns`, started by the first thinking delta and cleared by the first thing that ends
	// the thinking; `messageSet` remembers the status line is ours, so we only ever take it back once.
	let thinkingSince: number | undefined;
	let messageSet = false;

	// No argument means pi shows its own `Working` again; without the guard a plain message end would clear a
	// status pi itself has already replaced.
	const endThinking = (): void => {
		thinkingSince = undefined;
		if (!messageSet) return;
		messageSet = false;
		getCtx()?.ui.setWorkingMessage();
	};

	// pi redraws its own running bash line with a 200 ms timer and offers no `requestRender` on `ctx.ui`, so the
	// row's render-context `invalidate` is the only way to move the spinner and the elapsed time while it runs.
	const startTick = (): void => {
		if (tick !== undefined || !live()) return;
		tick = timers.setInterval(() => {
			for (const id of inFlight) rows.get(id)?.();
		}, 200);
	};

	const rowRendered = (toolCallId: string, invalidate: () => void): void => {
		rows.set(toolCallId, invalidate);
	};

	// The resolver reads the setting alone, never the context: when pi switches sessions it builds this extension's
	// fresh instance and resolves every row of the resumed session *before* it emits `session_start`, so nothing has
	// handed over a context yet — a mode check there handed each old row back to pi's own rendering. No gate is
	// needed: pi consults renderers only where something renders them, the tui chat and /export, never in print mode.
	pi.registerToolRenderer((toolName, next) =>
		isBuiltin(toolName) && getConfig().tools === "compact"
			? builtinRenderers(toolName, next(), { icons, rowRendered })
			: next(),
	);

	return {
		syncConfig() {
			// `/prism reload` re-reads the settings: with the rows off the tick goes, in flight or not. The resolver
			// itself needs no sync — it reads the setting at resolve time, so the next resolve simply hands back `next()`.
			if (!live()) clearTools();
			// A reload that turns the thinking status off must not leave our message sitting in pi's frame.
			if (!getConfig().thinking) endThinking();
		},
		reset() {
			clearTools();
			// A new session starts with pi's own status, never a `Thinking…` carried over from the old one.
			endThinking();
		},
		onThinkingDelta() {
			// A second Prism instance inside a subagent's print-mode session must never touch what the user sees.
			if (getCtx()?.mode !== "tui" || !getConfig().thinking) return;
			// No timer drives the seconds: each delta re-reads the clock, so a slow stream simply moves slower.
			thinkingSince ??= Date.now();
			getCtx()?.ui.setWorkingMessage(`Thinking… ${fmtDuration(Date.now() - thinkingSince)}`);
			messageSet = true;
		},
		onVisibleDelta() {
			endThinking();
		},
		onAssistantMessageEnd() {
			endThinking();
		},
		onToolStart(toolCallId, toolName) {
			if (!live() || !isBuiltin(toolName)) return;
			inFlight.add(toolCallId);
			startTick();
		},
		onToolEnd(toolCallId) {
			inFlight.delete(toolCallId);
			rows.delete(toolCallId);
			// Nothing animates between tools: a tick left running would spin an idle row's clock.
			if (inFlight.size === 0) stopTick();
		},
		clearTools,
	};
}

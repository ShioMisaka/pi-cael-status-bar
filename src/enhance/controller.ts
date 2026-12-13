// Stateful runtime controller for the Alt+E prompt enhancement flow, editor ownership and `/prism enhance`.

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { EnhanceConfig } from "../config.ts";
import { cleanName, statusRule } from "../text.ts";
import { frameColor } from "../theme.ts";
import { lowestThinkingLevel, type ReasoningCapable, type ThinkingLevel } from "../thinking.ts";
import type { TimerHandle, Timers } from "../timers.ts";
import { recentTurns, turnChars } from "./context.ts";
import { type EnhanceFrame, enhanceEditor, newEnhanceFrame } from "./editor.ts";
import {
	begin,
	doneLine,
	type EnhanceReply,
	finish,
	formatEnhanceStatus,
	initialState,
	outcome,
	parseEnhanceArgs,
	preflight,
	progressLine,
	sameTarget,
	splitModelRef,
} from "./flow.ts";
import { resolveSystemPrompt, systemPromptWith, userContent } from "./prompt.ts";

/** A request older than this is aborted as timed out; the flow, not the setting, owns the number. */
const ENHANCE_TIMEOUT_MS = 60_000;

/** pi's widget key for the fallback progress line under the editor: one fixed key, so every exit path clears exactly what was shown. */
const ENHANCE_WIDGET_KEY = "pi-prism-enhance";

/** The model fields the enhancement request needs; a structural subset of pi's `Model`, so tests and the wiring pass plain objects. */
export interface EnhanceModel extends ReasoningCapable {
	provider: string;
	id: string;
	name?: string;
}

/** Injectable I/O boundary for the enhancement flow: the model call and the prompt file. */
export interface EnhanceIO {
	stream(
		ctx: ExtensionContext,
		model: EnhanceModel,
		systemPrompt: string,
		userText: string,
		options: { reasoning: ThinkingLevel | undefined; signal: AbortSignal },
	): Promise<EnhanceReply>;
	readPromptFile(path: string): string | undefined;
}

interface EnhanceControllerDeps {
	timers: Timers;
	io: EnhanceIO;
	getCtx: () => ExtensionContext | undefined;
	getConfig: () => EnhanceConfig;
}

interface EnhanceController {
	/** Installs EnhanceEditor when enabled and unclaimed, or releases it when disabled; never reconstructs an already-installed instance. */
	syncEditor(ui: ExtensionContext["ui"]): void;
	/** Aborts any in-flight enhancement, clearing timers and progress; `toast` controls the cancellation notification. */
	cancel(toast: boolean): void;
	/** Runs or cancels the Alt+E prompt enhancement flow. */
	run(c: ExtensionContext): Promise<void>;
	/** Handles `/prism enhance [status]`; prints `usage` for unknown sub-arguments. */
	handleCommand(tokens: readonly string[], c: ExtensionContext, usage: string): Promise<void>;
}

export type { EnhanceController, EnhanceControllerDeps };

/**
 * The reason a failure toast names for a rejected model call: its message with control and format
 * characters stripped (cleanName's rule, so a hostile message cannot break the single-line layout),
 * capped because provider errors run to hundreds of characters and the toast must stay readable, and
 * "error" when the rejection carries no usable message at all.
 */
// pi-lens-ignore: no-unknown-parameters — a caught rejection is decoded right here (instanceof Error), never left unparsed.
function enhanceFailureReason(error: unknown): string {
	const message = error instanceof Error ? cleanName(error.message) : "";
	if (message.length === 0) return "error";
	return message.length > 120 ? `${message.slice(0, 120)}…` : message;
}

/** The model a request goes to: the configured ref resolved over the catalogue, else pi's current model. */
function enhanceModelOf(c: ExtensionContext, configuredModel: string): EnhanceModel | undefined {
	const ref = configuredModel.trim();
	const providers = c.modelRegistry.getAll().map((m) => m.provider);
	const picked = ref.length > 0 ? splitModelRef(ref, providers) : undefined;
	const found = picked !== undefined ? c.modelRegistry.find(picked.provider, picked.id) : undefined;
	// Only a configured ref that names no catalogue entry warns; an empty ref silently means "current".
	if (ref.length > 0 && found === undefined)
		c.ui.notify(`Enhance model "${ref}" not found; using the current model`, "warning");
	return found ?? c.model ?? undefined;
}

/** `<provider>/<id>` of the current model for the status line; "none" when pi has no model. */
function currentModelLabel(c: ExtensionContext): string {
	return c.model === undefined ? "none" : `${c.model.provider}/${c.model.id}`;
}

export function createEnhance(deps: EnhanceControllerDeps): EnhanceController {
	const { timers, io, getCtx, getConfig } = deps;
	// Reset in place (finish/begin mutate), never reassigned — a const keeps stale copies impossible.
	const state = initialState();
	let spin = 0;
	/** The frame the installed editor reads the progress from; it stays idle unless this extension owns the editor. */
	const frame: EnhanceFrame = newEnhanceFrame();
	/** pi's editor while enhancement is on; its repaint handle is what a progress tick calls. */
	const editor = enhanceEditor(frame);
	/** Where the active request last rendered its progress, so cleanup clears the exact surface even if editor ownership changes mid-request. */
	let progressMode: "editor" | "widget" | undefined;
	let tick: TimerHandle | undefined;
	let timeout: TimerHandle | undefined;

	const stopTick = (): void => {
		if (tick !== undefined) timers.clearInterval(tick);
		tick = undefined;
	};
	const stopTimeout = (): void => {
		if (timeout !== undefined) timers.clearTimeout(timeout);
		timeout = undefined;
	};

	const showProgress = (status: string, c: ExtensionContext): void => {
		// Check ownership dynamically on each paint: another extension may install its own editor after session_start or mid-request.
		if (c.ui.getEditorComponent() === editor.factory) {
			if (progressMode === "widget") c.ui.setWidget(ENHANCE_WIDGET_KEY, undefined);
			progressMode = "editor";
			frame.line = status;
			editor.repaint();
			return;
		}
		if (progressMode === "editor") {
			frame.line = undefined;
			editor.repaint();
		}
		progressMode = "widget";
		c.ui.setWidget(
			ENHANCE_WIDGET_KEY,
			// A component, not a string array: pi indents string widgets by one column on each side, which would leave
			// the rule short of the editor's edges.
			(_tui, theme) => ({
				render: (width: number) => [statusRule(width, status, frameColor(theme, c.thinkingLevel))],
				invalidate() {},
			}),
			{ placement: "belowEditor" },
		);
	};

	const clearProgress = (c: ExtensionContext | undefined): void => {
		if (progressMode === "editor") {
			frame.line = undefined;
			editor.repaint();
		} else if (progressMode === "widget") {
			c?.ui.setWidget(ENHANCE_WIDGET_KEY, undefined);
		}
		progressMode = undefined;
	};

	/** Resets request state, stops both timers and drops progress in one place so every exit path stays symmetric. */
	const teardown = (c: ExtensionContext | undefined): void => {
		finish(state);
		stopTick();
		stopTimeout();
		clearProgress(c);
	};

	const cancel = (toast: boolean): void => {
		if (state.status !== "enhancing") return;
		const controller = state.controller;
		// State resets before the abort: a reply the dead request still produces must find no snapshot and no controller.
		teardown(getCtx());
		controller?.abort();
		if (toast) getCtx()?.ui.notify("Prompt enhancement cancelled", "info");
	};

	const syncEditor = (ui: ExtensionContext["ui"]): void => {
		const current = ui.getEditorComponent();
		if (getConfig().enabled) {
			// Install only when pi's default editor is active: re-calling setEditorComponent with our own factory
			// would reconstruct the editor and wipe undo history and cursor position, and taking over another
			// extension's editor would break its keybindings.
			if (current === undefined) ui.setEditorComponent(editor.factory);
			return;
		}
		// Release our editor back to pi when enhancement is disabled; leave any other extension's editor alone.
		if (current === editor.factory) ui.setEditorComponent(undefined);
	};

	const run = async (c: ExtensionContext): Promise<void> => {
		const cfg = getConfig();
		// The trigger order is fixed: mode and setting are refused before a second Alt+E can cancel,
		// and preflight is what decides whether the draft is an enhancement target at all.
		if (c.mode !== "tui") {
			c.ui.notify("piPrism requires terminal mode", "info");
			return;
		}
		if (!cfg.enabled) {
			c.ui.notify("Prompt enhancement is off", "warning");
			return;
		}
		if (state.status === "enhancing") {
			cancel(true);
			return;
		}
		const pre = preflight(c.ui.getEditorText());
		if (!pre.ok) {
			c.ui.notify(pre.message, "warning");
			return;
		}
		const model = enhanceModelOf(c, cfg.model);
		if (model === undefined) {
			c.ui.notify("No model selected", "warning");
			return;
		}
		const draft = pre.draft;
		// "lowest" is per-model: a non-reasoning model gets undefined, and the I/O drops the key then.
		const reasoning = cfg.thinking === "lowest" ? lowestThinkingLevel(model) : cfg.thinking;
		const turns = cfg.context.enabled
			? recentTurns(c.sessionManager.getBranch(), {
					draft,
					maxTurns: cfg.context.turns,
					maxChars: cfg.context.maxChars,
				})
			: [];
		const systemPrompt = systemPromptWith(
			resolveSystemPrompt(
				cfg.systemPrompt,
				cfg.promptFile.length > 0 ? io.readPromptFile(cfg.promptFile) : undefined,
			),
			turns,
		);
		const userText = userContent(draft, turns);
		const turnCount = turns.length / 2;
		const startedAt = Date.now();
		// The request deliberately ignores ctx.signal: an agent Esc'd mid-run must not cancel a rewrite.
		const controller = new AbortController();
		begin(state, { sessionId: c.sessionManager.getSessionId(), draft }, controller);
		const paintProgress = (): void => {
			showProgress(progressLine(Date.now() - startedAt, spin++, "Alt+E"), c);
		};
		spin = 0;
		paintProgress();
		stopTick();
		tick = timers.setInterval(paintProgress, 200);
		stopTimeout();
		// The timeout settles the request unconditionally before aborting: a provider whose promise never resolves
		// after an abort must not leave the line frozen forever, and a late reply lands on an already-finished flow.
		timeout = timers.setTimeout(() => {
			timeout = undefined;
			if (state.controller !== controller) return;
			teardown(c);
			controller.abort();
			c.ui.notify("Prompt enhancement timed out", "warning");
		}, ENHANCE_TIMEOUT_MS);
		let reply: EnhanceReply | undefined;
		let failure: string | undefined;
		try {
			reply = await io.stream(c, model, systemPrompt, userText, { reasoning, signal: controller.signal });
		} catch (error) {
			failure = enhanceFailureReason(error);
		}
		// A cancelled, replaced or timed-out request owns nothing any more: its late reply lands nowhere, silently.
		if (state.controller !== controller) return;
		// The draft is read back from the editor, not held: whatever was typed since is not ours to overwrite.
		const target = sameTarget(state, { sessionId: c.sessionManager.getSessionId(), draft: c.ui.getEditorText() });
		const elapsed = Date.now() - startedAt;
		teardown(c);
		if (!target) {
			c.ui.notify("Prompt not applied (draft changed)", "warning");
			return;
		}
		const verdict = outcome(reply, draft, failure);
		if (verdict.type === "skip") {
			c.ui.notify(verdict.message, "warning");
			return;
		}
		c.ui.setEditorText(verdict.text);
		c.ui.notify(doneLine(elapsed, turnCount, turnChars(turns)), "info");
	};

	const handleCommand = async (tokens: readonly string[], c: ExtensionContext, usage: string): Promise<void> => {
		const action = parseEnhanceArgs(tokens);
		if (action.type === "run") {
			await run(c);
			return;
		}
		if (action.type === "status") {
			c.ui.notify(formatEnhanceStatus(getConfig(), currentModelLabel(c)), "info");
			return;
		}
		c.ui.notify(usage, "info");
	};

	return { syncEditor, cancel, run, handleCommand };
}

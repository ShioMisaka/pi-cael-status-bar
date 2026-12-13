import type {
	ExtensionAPI,
	ExtensionContext,
	ReadonlyFooterDataProvider,
	Theme,
} from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { type AttentionIO, createAttention, SYSTEM_ATTENTION_IO } from "./src/attention/index.ts";
import { PrismCard } from "./src/card.ts";
import { type Config, DEFAULTS, loadConfig } from "./src/config.ts";
import { type EnhanceFrame, enhanceEditor, newEnhanceFrame } from "./src/editor.ts";
import {
	begin,
	doneLine,
	type EnhanceIO,
	type EnhanceModel,
	type EnhanceReply,
	finish,
	formatEnhanceStatus,
	initialState as initialEnhanceState,
	outcome,
	parseEnhanceArgs,
	preflight,
	progressLine,
	recentTurns,
	resolveSystemPrompt,
	SYSTEM_ENHANCE_IO,
	sameTarget,
	splitModelRef,
	systemPromptWith,
	turnChars,
	userContent,
} from "./src/enhance/index.ts";
import { type FooterHost, footerLines } from "./src/footer.ts";
import { GIT_POLL_MS, type GitRunner, gitReader, SYSTEM_GIT } from "./src/git.ts";
import { newRun } from "./src/rows/state.ts";
import { type SessStats, sessionStats } from "./src/session.ts";
import { cleanName, statusRule } from "./src/text.ts";
import { frameColor } from "./src/theme.ts";
import { lowestThinkingLevel } from "./src/thinking.ts";
import { SYSTEM_TIMERS, type TimerHandle, type Timers } from "./src/timers.ts";
import { newToolState } from "./src/tools.ts";
import { fmtTps, Tps } from "./src/tps/index.ts";

// pi-prism-status-bar — three-row status bar with a ten-tier tps meter and cross-platform attention alerts.
// Modules live in `src/`; the default export wires them into pi. Tests import from `src/` directly.

/** Kept equal to `version` in package.json by a test. */
export const PRISM_VERSION = "0.5.0";

/** A request older than this is aborted as timed out; the flow, not the setting, owns the number. */
const ENHANCE_TIMEOUT_MS = 60_000;

/** pi's widget key for the fallback progress line under the editor: one fixed key, so every exit path clears exactly what was shown. */
const ENHANCE_WIDGET_KEY = "pi-prism-enhance";

/** Printed both by `/prism` with unknown words and by `/prism enhance` with extra ones. */
const PRISM_USAGE = "Usage: /prism [on|off|reload|attention ...|enhance [status]]";

// ── Extension entry ──────────────────────────────────────────────────────────

/** Settings warnings are merged into one notification; long lists are summarized so the toast stays readable. */
function notifyWarnings(c: ExtensionContext, warnings: readonly string[]): void {
	if (warnings.length === 0) return;
	const shown = warnings.slice(0, 3).join(" · ");
	c.ui.notify(`piPrism: ${shown}${warnings.length > 3 ? ` · (+${warnings.length - 3} more)` : ""}`, "warning");
}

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

export default function prism(
	pi: ExtensionAPI,
	timers: Timers = SYSTEM_TIMERS,
	git: GitRunner = SYSTEM_GIT,
	attentionIO: AttentionIO = SYSTEM_ATTENTION_IO,
	enhanceIO: EnhanceIO = SYSTEM_ENHANCE_IO,
): void {
	let cfg: Config = DEFAULTS;
	const run = newRun();
	const tools = newToolState();
	let tps = new Tps();
	let sess: { key: string; stats: SessStats } | undefined;
	let host: FooterHost | undefined;
	let ctx: ExtensionContext | undefined;
	let slow: TimerHandle | undefined;
	let fast: TimerHandle | undefined;
	let poll: TimerHandle | undefined;
	let spin = 0;

	const repaint = (): void => host?.tui.requestRender();
	const reader = gitReader(git, repaint);
	const stopSlow = (): void => {
		if (slow !== undefined) timers.clearInterval(slow);
		slow = undefined;
	};
	const stopFast = (): void => {
		if (fast !== undefined) timers.clearInterval(fast);
		fast = undefined;
	};
	const stopAll = (): void => {
		stopSlow();
		stopFast();
	};
	const stopPoll = (): void => {
		if (poll !== undefined) timers.clearInterval(poll);
		poll = undefined;
	};
	const startSlow = (): void => {
		stopSlow();
		if (!host) return;
		slow = timers.setInterval(repaint, 1000);
	};
	const startFast = (): void => {
		if (fast !== undefined || !host) return;
		fast = timers.setInterval(() => {
			spin++;
			repaint();
		}, 200);
	};

	const isTui = (c: ExtensionContext | undefined = ctx): boolean => c?.mode === "tui";

	const attention = createAttention({
		pi,
		timers,
		io: attentionIO,
		getCtx: () => ctx,
		getConfig: () => cfg.attention,
		setConfig: (next) => {
			cfg = { ...cfg, attention: next };
		},
	});

	/** Loads `piPrism` settings and merges any global attention edits persisted in this process. */
	const loadEffectiveConfig = (c: ExtensionContext): { cfg: Config; warnings: readonly string[] } => {
		const loaded = loadConfig((pi.getSettings() as { piPrism?: unknown }).piPrism);
		return {
			cfg: { ...loaded.cfg, attention: attention.resolveConfig(loaded.cfg.attention, c.cwd) },
			warnings: loaded.warnings,
		};
	};

	// ── Prompt enhancement (Alt+E) ──────────────────────────────────────────

	// Reset in place (finish/begin mutate), never reassigned — a const keeps stale copies impossible.
	const enh = initialEnhanceState();
	let enhSpin = 0;
	/** The frame the installed editor reads the progress from; it stays idle unless this extension owns the editor. */
	const enhFrame: EnhanceFrame = newEnhanceFrame();
	/** pi's editor while enhancement is on; its repaint handle is what a progress tick calls. */
	const enhEditor = enhanceEditor(enhFrame);
	/** Whether the editor showing the draft is the one above. With another extension's editor in place the progress is a line under the editor instead. */
	let enhOwnsEditor = false;
	let enhTick: TimerHandle | undefined;
	let enhTimeout: TimerHandle | undefined;
	const stopEnhTick = (): void => {
		if (enhTick !== undefined) timers.clearInterval(enhTick);
		enhTick = undefined;
	};
	const stopEnhTimeout = (): void => {
		if (enhTimeout !== undefined) timers.clearTimeout(enhTimeout);
		enhTimeout = undefined;
	};

	/**
	 * pi's editor is replaced only while enhancement is on, and only when no other extension has put its own in
	 * place: taking that over would break the other extension's keys, so the progress then shows under the editor.
	 */
	const installEnhanceEditor = (ui: ExtensionContext["ui"]): void => {
		const current = ui.getEditorComponent();
		enhOwnsEditor = cfg.enhance.enabled && (current === undefined || current === enhEditor.factory);
		if (enhOwnsEditor) ui.setEditorComponent(enhEditor.factory);
	};

	/** Shows the progress in the editor's frame, or as the line under the editor when another extension owns it. */
	const showEnhanceProgress = (status: string, c: ExtensionContext): void => {
		if (enhOwnsEditor) {
			enhFrame.line = status;
			enhEditor.repaint();
			return;
		}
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

	/** Drops the progress wherever it is being shown. */
	const clearEnhanceProgress = (): void => {
		if (enhOwnsEditor) {
			enhFrame.line = undefined;
			enhEditor.repaint();
			return;
		}
		ctx?.ui.setWidget(ENHANCE_WIDGET_KEY, undefined);
	};

	/**
	 * Aborts the in-flight request, stops its timers and drops the progress. `toast` separates a
	 * user-facing cancel (a second Alt+E, /prism reload) from the paths outside the flow (shutdown,
	 * session start), where a confirmation would only be noise.
	 */
	const cancelEnhance = (toast: boolean): void => {
		if (enh.status !== "enhancing") return;
		const controller = enh.controller;
		// The state resets before the abort: a reply the dead request still produces must find no
		// snapshot and no controller, or it could clear the next request's line.
		finish(enh);
		stopEnhTick();
		stopEnhTimeout();
		clearEnhanceProgress();
		controller?.abort();
		if (toast) ctx?.ui.notify("Prompt enhancement cancelled", "info");
	};

	/** The model a request goes to: the configured ref resolved over the catalogue, else pi's current model. */
	const enhanceModelOf = (c: ExtensionContext): EnhanceModel | undefined => {
		// loadConfig accepts any string, so a whitespace-only ref would split into no model and warn;
		// it is an unset ref like the empty one, meaning the current session model without a warning.
		const ref = cfg.enhance.model.trim();
		const providers = c.modelRegistry.getAll().map((m) => m.provider);
		const picked = ref.length > 0 ? splitModelRef(ref, providers) : undefined;
		const found = picked !== undefined ? c.modelRegistry.find(picked.provider, picked.id) : undefined;
		// Only a configured ref that names no catalogue entry warns; an empty ref silently means "current".
		if (ref.length > 0 && found === undefined)
			c.ui.notify(`Enhance model "${ref}" not found; using the current model`, "warning");
		return found ?? c.model ?? undefined;
	};

	/** `<provider>/<id>` of the current model for the status line; "none" when pi has no model. */
	const currentModelLabel = (c: ExtensionContext): string =>
		c.model === undefined ? "none" : `${c.model.provider}/${c.model.id}`;

	/**
	 * The Alt+E flow: rewrite the editor draft in place with a model, the request's status in the editor's top
	 * border while it runs, and a write-back that never overwrites a draft the user touched.
	 */
	const runEnhance = async (c: ExtensionContext): Promise<void> => {
		// The trigger order is fixed: mode and setting are refused before a second Alt+E can cancel,
		// and preflight is what decides whether the draft is an enhancement target at all.
		if (!isTui(c)) {
			c.ui.notify("piPrism requires terminal mode", "info");
			return;
		}
		if (!cfg.enhance.enabled) {
			c.ui.notify("Prompt enhancement is off", "warning");
			return;
		}
		if (enh.status === "enhancing") {
			cancelEnhance(true);
			return;
		}
		const pre = preflight(c.ui.getEditorText());
		if (!pre.ok) {
			c.ui.notify(pre.message, "warning");
			return;
		}
		const model = enhanceModelOf(c);
		if (model === undefined) {
			c.ui.notify("No model selected", "warning");
			return;
		}
		const draft = pre.draft;
		// "lowest" is per-model: a non-reasoning model gets undefined, and the I/O drops the key then.
		const reasoning = cfg.enhance.thinking === "lowest" ? lowestThinkingLevel(model) : cfg.enhance.thinking;
		const turns = cfg.enhance.context.enabled
			? recentTurns(c.sessionManager.getBranch(), {
					draft,
					maxTurns: cfg.enhance.context.turns,
					maxChars: cfg.enhance.context.maxChars,
				})
			: [];
		const systemPrompt = systemPromptWith(
			resolveSystemPrompt(
				cfg.enhance.systemPrompt,
				cfg.enhance.promptFile.length > 0 ? enhanceIO.readPromptFile(cfg.enhance.promptFile) : undefined,
			),
			turns,
		);
		const userText = userContent(draft, turns);
		const turnCount = turns.length / 2;
		const startedAt = Date.now();
		// The request deliberately ignores ctx.signal: an agent Esc'd mid-run must not cancel a rewrite.
		const controller = new AbortController();
		begin(enh, { sessionId: c.sessionManager.getSessionId(), draft }, controller);
		const showProgress = (): void => {
			showEnhanceProgress(progressLine(Date.now() - startedAt, enhSpin++, "Alt+E"), c);
		};
		enhSpin = 0;
		showProgress();
		stopEnhTick();
		enhTick = timers.setInterval(showProgress, 200);
		stopEnhTimeout();
		// The timeout settles the request unconditionally: a provider whose promise never resolves after
		// an abort must not leave the line frozen forever. The controller-identity guard makes any reply
		// that still arrives — and any second Alt+E pressed meanwhile — land on an already-finished flow,
		// so a late reply is ignored and the next press starts a fresh request.
		enhTimeout = timers.setTimeout(() => {
			enhTimeout = undefined;
			if (enh.controller !== controller) return;
			controller.abort();
			stopEnhTick();
			stopEnhTimeout();
			clearEnhanceProgress();
			finish(enh);
			c.ui.notify("Prompt enhancement timed out", "warning");
		}, ENHANCE_TIMEOUT_MS);
		let reply: EnhanceReply | undefined;
		let failure: string | undefined;
		try {
			reply = await enhanceIO.stream(c, model, systemPrompt, userText, { reasoning, signal: controller.signal });
		} catch (error) {
			failure = enhanceFailureReason(error);
		}
		// A cancelled, replaced or timed-out request owns nothing any more: its late reply lands nowhere,
		// silently.
		if (enh.controller !== controller) return;
		stopEnhTick();
		stopEnhTimeout();
		clearEnhanceProgress();
		// The draft is read back from the editor, not held: whatever was typed since is not ours to overwrite.
		const target = sameTarget(enh, { sessionId: c.sessionManager.getSessionId(), draft: c.ui.getEditorText() });
		const elapsed = Date.now() - startedAt;
		finish(enh);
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

	// `getEntries()` allocates a copy on every call, so the stats are cached per (session, leaf); every append moves the leaf.
	const sessionStatsCached = (): SessStats | null => {
		if (!ctx) return null;
		const m = ctx.sessionManager;
		const key = `${m.getSessionId()}:${m.getLeafId()}`;
		if (!sess || sess.key !== key)
			sess = { key, stats: sessionStats(m.getEntries(), m.getHeader()?.timestamp, Date.now()) };
		return sess.stats;
	};

	/** pi's own branch lookup says null outside a repository: nothing to read there, and the old status goes. */
	const refreshGit = (): void => {
		if (!host || !ctx) return;
		if (host.footerData.getGitBranch() === null) reader.clear();
		else reader.refresh(ctx.cwd);
	};

	const lines = (width: number): string[] =>
		ctx && host
			? footerLines(
					width,
					{ ctx, host, cfg, run, tools, tps, git: reader, spin, sess: sessionStatsCached },
					Date.now(),
				)
			: [];

	// The `theme` argument is pi's live Proxy (always the current theme); caches elsewhere key on appearance/color mode, never on identity.
	const factory = (tui: TUI, theme: Theme, footerData: ReadonlyFooterDataProvider) => {
		host = { tui, theme, footerData };
		// pi's own HEAD watcher: a branch switch is a different tree to describe.
		const unsubscribe = footerData.onBranchChange(refreshGit);
		// Idle too, the footer re-reads the tree now and then, so edits made outside pi show up without a run.
		poll = timers.setInterval(refreshGit, GIT_POLL_MS);
		refreshGit();
		return {
			render: (width: number) => lines(width),
			invalidate() {},
			dispose() {
				stopAll();
				stopPoll();
				unsubscribe();
				reader.stop();
				host = undefined;
			},
		};
	};

	const install = (): void => {
		if (ctx?.mode !== "tui") return;
		ctx.ui.setFooter(cfg.enabled ? factory : undefined);
		installEnhanceEditor(ctx.ui);
		// `setFooter` disposes the previous footer, which clears the timers; resume them when a run is in flight.
		if (run.status === "running") {
			startSlow();
			if (tps.streaming) startFast();
		}
	};

	const reset = (): void => {
		stopAll();
		cancelEnhance(false);
		attention.reset();
		Object.assign(run, newRun());
		tools.running.clear();
		tools.done.clear();
		tps = new Tps();
		sess = undefined;
		spin = 0;
	};

	pi.on("session_start", (_event, c) => {
		ctx = c;
		const loaded = loadEffectiveConfig(c);
		cfg = loaded.cfg;
		notifyWarnings(c, loaded.warnings);
		reset();
		install();
	});
	pi.on("session_shutdown", () => {
		stopAll();
		cancelEnhance(false);
		attention.reset();
	});
	pi.on("agent_start", (_event, c) => {
		ctx = c;
		attention.onAgentStart();
		Object.assign(run, newRun(), { status: "running", startMs: Date.now() });
		tools.running.clear();
		tools.done.clear();
		stopAll();
		startSlow();
		repaint();
	});
	pi.on("agent_settled", (event, c) => {
		ctx = c;
		attention.onAgentSettled(event.aborted, c);
	});
	pi.on("session_info_changed", (_event, c) => {
		ctx = c;
		attention.onSessionInfoChanged(c);
	});
	pi.on("agent_end", (event) => {
		run.endMs = Date.now();
		const last = event.messages.at(-1);
		run.status =
			last?.role === "assistant" && last.stopReason === "aborted"
				? "cancelled"
				: last?.role === "assistant" && last.stopReason === "error"
					? "failed"
					: "done";
		// A run that ended has no running tools whatever the event order; a ◐ must never grow during idle.
		tools.running.clear();
		tps.abort();
		stopAll();
		refreshGit();
		repaint();
	});
	pi.on("turn_start", () => {
		run.turns++;
		repaint();
	});
	pi.on("tool_execution_start", (event, c) => {
		ctx = c;
		tools.running.set(event.toolCallId, { name: cleanName(event.toolName), startMs: Date.now() });
		repaint();
	});
	pi.on("tool_execution_end", (event, c) => {
		ctx = c;
		tools.running.delete(event.toolCallId);
		// Tools are what change the tree: read again now rather than waiting for the poll.
		refreshGit();
		// A tool cut short by Esc is not a failure; the run status already says "cancelled".
		if (event.isError && c.signal?.aborted) {
			repaint();
			return;
		}
		const name = cleanName(event.toolName);
		const key = `${event.isError ? "✗" : "✓"}${name}`;
		const g = tools.done.get(key);
		if (g) g.n++;
		else tools.done.set(key, { name, failed: event.isError, n: 1 });
		repaint();
	});
	pi.on("message_start", (event) => {
		if (event.message.role !== "assistant" || !cfg.tps.enabled || !host) return;
		tps.start();
		spin = 0;
		startFast();
		repaint();
	});
	pi.on("message_update", (event) => {
		if (event.message.role !== "assistant" || !cfg.tps.enabled) return;
		const e = event.assistantMessageEvent;
		if (e.type === "text_delta" || e.type === "thinking_delta" || e.type === "toolcall_delta")
			tps.delta(e.delta.length, Date.now());
	});
	pi.on("message_end", (event) => {
		if (event.message.role !== "assistant") return;
		attention.onMessageEnd(event.message.role, event.message.stopReason);
		// A message cut short (Esc) or failed is not a speed sample: its tokens are a chars/4 guess, not the provider's count.
		if (event.message.stopReason === "aborted" || event.message.stopReason === "error") tps.abort();
		else tps.end(event.message.usage.output, Date.now());
		stopFast();
		repaint();
	});

	pi.registerCommand("prism", {
		description: "prism status bar: show info, or on | off | reload | attention ... | enhance [status]",
		handler: async (args, c) => {
			ctx = c;
			if (c.mode !== "tui") {
				c.ui.notify("piPrism requires terminal mode", "info");
				return;
			}
			const trimmed = args.trim();
			const tokens = trimmed ? trimmed.split(/\s+/) : [];
			const cmd = tokens[0] ?? "";
			if ((cmd === "on" || cmd === "off") && tokens.length === 1) {
				cfg = { ...cfg, enabled: cmd === "on" };
				install();
				c.ui.notify(`prism ${cmd}`, "info");
				return;
			}
			if (cmd === "reload" && tokens.length === 1) {
				// The old ctx dies with the reload, so an in-flight request is cancelled first and with the
				// toast: its reply would otherwise land nowhere and leave the progress line hanging.
				cancelEnhance(true);
				const loaded = loadEffectiveConfig(c);
				cfg = loaded.cfg;
				attention.syncConfig();
				install();
				notifyWarnings(c, loaded.warnings);
				if (loaded.warnings.length === 0) c.ui.notify("prism reloaded", "info");
				return;
			}
			if (cmd === "attention") {
				attention.handleCommand(tokens.slice(1), c);
				return;
			}
			if (cmd === "enhance") {
				const action = parseEnhanceArgs(tokens.slice(1));
				if (action.type === "run") {
					await runEnhance(c);
					return;
				}
				if (action.type === "status") {
					c.ui.notify(formatEnhanceStatus(cfg.enhance, currentModelLabel(c)), "info");
					return;
				}
				c.ui.notify(PRISM_USAGE, "info");
				return;
			}
			if (trimmed) {
				c.ui.notify(PRISM_USAGE, "info");
				return;
			}
			const s = tps.stats();
			const last = tps.spark.at(-1); // a sample in `spark` ⇔ one in `all` ⇔ `mu > 0`: one test covers both
			const nowLine =
				last !== undefined ? `last ${fmtTps(last)} · μ ${fmtTps(s.mu)} · p95 ${fmtTps(s.p95)}` : "no samples yet";
			await c.ui.custom<void>((_tui, theme, _keys, done) => new PrismCard(cfg, theme, nowLine, () => done()), {
				overlay: true,
			});
		},
	});

	// Fixed key: the flow itself decides mode, settings and state, so the binding stays predictable.
	pi.registerShortcut("alt+e", {
		description: "piPrism: enhance the prompt in the editor",
		handler: (c) => {
			ctx = c;
			return runEnhance(c);
		},
	});
}

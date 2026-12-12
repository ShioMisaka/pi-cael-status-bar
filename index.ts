import type {
	ExtensionAPI,
	ExtensionContext,
	ReadonlyFooterDataProvider,
	Theme,
} from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import {
	type AttentionIO,
	type AttentionPatch,
	baseTitle,
	beginRun,
	formatAttentionStatus,
	formatVolume,
	initialState,
	type Mark,
	noteAssistantStopReason,
	noteSubagentFinished,
	noteSubagentStarted,
	noteSubagentsDisposed,
	parseAttentionCommand,
	type SoundKind,
	SYSTEM_ATTENTION_IO,
	settle,
	titleFor,
} from "./src/attention/index.ts";
import { PrismCard } from "./src/card.ts";
import { type Config, DEFAULTS, loadConfig } from "./src/config.ts";
import { type FooterHost, footerLines } from "./src/footer.ts";
import { GIT_POLL_MS, type GitRunner, gitReader, SYSTEM_GIT } from "./src/git.ts";
import { newRun } from "./src/rows/state.ts";
import { type SessStats, sessionStats } from "./src/session.ts";
import { cleanName } from "./src/text.ts";
import { SYSTEM_TIMERS, type TimerHandle, type Timers } from "./src/timers.ts";
import { newToolState } from "./src/tools.ts";
import { fmtTps, Tps } from "./src/tps/index.ts";

// pi-prism-status-bar — three-row status bar with a ten-tier tps meter and cross-platform attention alerts.
// Modules live in `src/`; the default export wires them into pi. Tests import from `src/` directly.

/** Kept equal to `version` in package.json by a test. */
export const PRISM_VERSION = "0.5.0";

// ── Extension entry ──────────────────────────────────────────────────────────

/** Settings warnings are merged into one notification; long lists are summarized so the toast stays readable. */
function notifyWarnings(c: ExtensionContext, warnings: readonly string[]): void {
	if (warnings.length === 0) return;
	const shown = warnings.slice(0, 3).join(" · ");
	c.ui.notify(`piPrism: ${shown}${warnings.length > 3 ? ` · (+${warnings.length - 3} more)` : ""}`, "warning");
}

/** Extracts a string `id` at the untyped `pi.events` bus boundary. */
// pi-lens-ignore: no-unknown-parameters
function eventIdOf(data: unknown): string | undefined {
	const id = (data as { id?: unknown } | null | undefined)?.id;
	// pi-lens-ignore: no-runtime-typeof
	return typeof id === "string" ? id : undefined;
}

/** Prefixes workflow ids so they cannot collide with subagent ids in the running set. */
function workflowKey(id: string | undefined): string | undefined {
	return id === undefined ? undefined : `workflow:${id}`;
}

/**
 * Applies freshly persisted global `piPrism.attention` keys onto a reloaded `Config`.
 * pi's `getSettings()` snapshot does not re-read `settings.json` after extension writes; merging disk values for
 * keys not overridden by project `.pi/settings.json` keeps reloads consistent without clobbering project overrides.
 */
function applyPersistedAttention(cfg: Config, io: AttentionIO, cwd: string): Config {
	const globalAttn = io.readGlobal();
	if (!globalAttn) return cfg;
	const projectAttn = io.readProject(cwd);
	const next = { ...cfg.attention };
	if (globalAttn.enabled !== undefined && projectAttn?.enabled === undefined) next.enabled = globalAttn.enabled;
	if (globalAttn.sound !== undefined && projectAttn?.sound === undefined) next.sound = globalAttn.sound;
	if (globalAttn.volume !== undefined && projectAttn?.volume === undefined) next.volume = globalAttn.volume;
	if (globalAttn.title !== undefined && projectAttn?.title === undefined) next.title = globalAttn.title;
	return { ...cfg, attention: next };
}

export default function prism(
	pi: ExtensionAPI,
	timers: Timers = SYSTEM_TIMERS,
	git: GitRunner = SYSTEM_GIT,
	attentionIO: AttentionIO = SYSTEM_ATTENTION_IO,
): void {
	let cfg: Config = DEFAULTS;
	const run = newRun();
	const tools = newToolState();
	let tps = new Tps();
	let attn = initialState();
	let mutatedAttention = false;
	let sess: { key: string; stats: SessStats } | undefined;
	let host: FooterHost | undefined;
	let ctx: ExtensionContext | undefined;
	let slow: TimerHandle | undefined;
	let fast: TimerHandle | undefined;
	let poll: TimerHandle | undefined;
	let titleTimer: TimerHandle | undefined;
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
	const stopTitleTimer = (): void => {
		if (titleTimer !== undefined) timers.clearTimeout(titleTimer);
		titleTimer = undefined;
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

	/** Updates the tracked dot and terminal title; cancels any deferred rename re-apply timer. */
	const showMark = (mark: Mark | null): void => {
		stopTitleTimer();
		attn.mark = mark;
		if (!isTui()) return;
		ctx?.ui.setTitle(titleFor(mark, baseTitle(pi.getSessionName(), ctx.cwd)));
	};

	/** Plays `kind` when in TUI mode and attention audio is enabled with non-zero volume. */
	const playAlert = (kind: SoundKind): void => {
		if (!isTui() || !cfg.attention.enabled || !cfg.attention.sound || cfg.attention.volume <= 0) return;
		attentionIO.play(kind, cfg.attention.volume);
	};

	/** Applies a partial attention update in-memory and persists it atomically to global settings.json. */
	const applyAttentionPatch = (c: ExtensionContext, patch: AttentionPatch, summary: string): void => {
		const next = { ...cfg.attention, ...patch };
		cfg = { ...cfg, attention: next };
		if ((!next.enabled || !next.title) && attn.mark !== null) showMark(null);
		const res = attentionIO.persist(patch, c.cwd);
		if (res.ok) {
			mutatedAttention = true;
			const note = res.projectOverrides.length > 0 ? " (overridden by .pi/settings.json on reload)" : "";
			c.ui.notify(`${summary}${note}`, "info");
			return;
		}
		c.ui.notify(`${summary} (failed to save: ${res.reason}; applied for this session only)`, "warning");
	};

	const handleAttentionCommand = (tokens: readonly string[], c: ExtensionContext): void => {
		const action = parseAttentionCommand(tokens);
		switch (action.type) {
			case "status":
				c.ui.notify(formatAttentionStatus(cfg.attention, attn), "info");
				return;
			case "query_volume":
				c.ui.notify(`attention volume: ${formatVolume(cfg.attention.volume)}`, "info");
				return;
			case "patch":
				applyAttentionPatch(c, action.patch, action.summary);
				if (action.previewVolume !== undefined) attentionIO.play("done", action.previewVolume);
				return;
			case "preview":
				if (cfg.attention.volume > 0) attentionIO.play(action.kind, cfg.attention.volume);
				if (action.mark !== null) showMark(action.mark);
				return;
			case "clear":
				showMark(null);
				// Reset tracked background tasks as an escape hatch if a completion bus event was dropped.
				noteSubagentsDisposed(attn);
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
		// `setFooter` disposes the previous footer, which clears the timers; resume them when a run is in flight.
		if (run.status === "running") {
			startSlow();
			if (tps.streaming) startFast();
		}
	};

	const reset = (): void => {
		stopAll();
		if (attn.mark !== null) showMark(null);
		else stopTitleTimer();
		attn = initialState();
		Object.assign(run, newRun());
		tools.running.clear();
		tools.done.clear();
		tps = new Tps();
		sess = undefined;
		spin = 0;
	};

	pi.on("session_start", (_event, c) => {
		ctx = c;
		mutatedAttention = false;
		const loaded = loadConfig((pi.getSettings() as { piPrism?: unknown }).piPrism);
		cfg = loaded.cfg;
		notifyWarnings(c, loaded.warnings);
		reset();
		install();
	});
	pi.on("session_shutdown", () => {
		stopAll();
		if (attn.mark !== null) showMark(null);
		else stopTitleTimer();
		attn = initialState();
	});
	pi.on("agent_start", (_event, c) => {
		ctx = c;
		if (beginRun(attn)) showMark(null);
		Object.assign(run, newRun(), { status: "running", startMs: Date.now() });
		tools.running.clear();
		tools.done.clear();
		stopAll();
		startSlow();
		repaint();
	});
	pi.on("agent_settled", (event, c) => {
		ctx = c;
		if (!cfg.attention.enabled || !isTui(c)) return;
		const action = settle(attn, event.aborted);
		if (action.type !== "alert") return;
		playAlert(action.mark);
		if (cfg.attention.title) showMark(action.mark);
	});
	// pi rewrites the window title on session rename; re-apply the active dot on the next tick.
	pi.on("session_info_changed", (_event, c) => {
		ctx = c;
		const mark = attn.mark;
		if (mark === null || !cfg.attention.enabled || !cfg.attention.title || !isTui(c)) return;
		stopTitleTimer();
		titleTimer = timers.setTimeout(() => {
			titleTimer = undefined;
			if (attn.mark === mark && cfg.attention.enabled && cfg.attention.title) showMark(mark);
		}, 0);
	});

	// pi-subagents event bus: background subagents and workflows suppress alerts until they settle.
	pi.events.on("subagents:workflow_started", (data) => noteSubagentStarted(attn, workflowKey(eventIdOf(data))));
	pi.events.on("subagents:workflow_settled", (data) => noteSubagentFinished(attn, workflowKey(eventIdOf(data))));
	pi.events.on("subagents:created", (data) => noteSubagentStarted(attn, eventIdOf(data)));
	pi.events.on("subagents:completed", (data) => noteSubagentFinished(attn, eventIdOf(data)));
	pi.events.on("subagents:failed", (data) => noteSubagentFinished(attn, eventIdOf(data)));
	pi.events.on("subagents:disposed", () => noteSubagentsDisposed(attn));
	// @juicesharp/rpiv-ask-user-question emits this stable event when a questionnaire awaits user input.
	pi.events.on("rpiv:ask-user:prompt", () => playAlert("question"));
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
		noteAssistantStopReason(attn, event.message.role, event.message.stopReason);
		// A message cut short (Esc) or failed is not a speed sample: its tokens are a chars/4 guess, not the provider's count.
		if (event.message.stopReason === "aborted" || event.message.stopReason === "error") tps.abort();
		else tps.end(event.message.usage.output, Date.now());
		stopFast();
		repaint();
	});

	pi.registerCommand("prism", {
		description: "prism status bar: show info, or on | off | reload | attention ...",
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
				const loaded = loadConfig((pi.getSettings() as { piPrism?: unknown }).piPrism);
				cfg = mutatedAttention ? applyPersistedAttention(loaded.cfg, attentionIO, c.cwd) : loaded.cfg;
				if ((!cfg.attention.enabled || !cfg.attention.title) && attn.mark !== null) showMark(null);
				install();
				notifyWarnings(c, loaded.warnings);
				if (loaded.warnings.length === 0) c.ui.notify("prism reloaded", "info");
				return;
			}
			if (cmd === "attention") {
				handleAttentionCommand(tokens.slice(1), c);
				return;
			}
			if (trimmed) {
				c.ui.notify("Usage: /prism [on|off|reload|attention ...]", "info");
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
}

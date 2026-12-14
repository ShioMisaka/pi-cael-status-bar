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
import { createDisplay } from "./src/display/index.ts";
import { createEnhance, type EnhanceIO, SYSTEM_ENHANCE_IO } from "./src/enhance/index.ts";
import { type FooterHost, footerLines } from "./src/footer.ts";
import { GIT_POLL_MS, type GitRunner, gitReader, SYSTEM_GIT } from "./src/git.ts";
import { newRun } from "./src/rows/state.ts";
import { type SessStats, sessionStats, subagentTokens } from "./src/session.ts";
import { cleanName } from "./src/text.ts";
import { SYSTEM_TIMERS, type TimerHandle, type Timers } from "./src/timers.ts";
import { newToolState } from "./src/tools.ts";
import { fmtTps, Tps } from "./src/tps/index.ts";

// pi-prism-status-bar — three-row status bar with a ten-tier tps meter, cross-platform attention alerts and prompt enhancement.
// Modules live in `src/`; the default export wires them into pi. Tests import from `src/` directly.

/** Kept equal to `version` in package.json by a test. */
export const PRISM_VERSION = "0.7.0";

/** Printed both by `/prism` with unknown words and by `/prism enhance` with extra ones. */
const PRISM_USAGE = "Usage: /prism [on|off|reload|attention ...|enhance [status]]";

/** Injectable side-effect boundaries for `prism()`; production callers omit this and get the `SYSTEM_*` defaults. */
interface PrismDeps {
	timers: Timers;
	git: GitRunner;
	attentionIO: AttentionIO;
	enhanceIO: EnhanceIO;
}

export type { PrismDeps };

// ── Extension entry ──────────────────────────────────────────────────────────

/** Settings warnings are merged into one notification; long lists are summarized so the toast stays readable. */
function notifyWarnings(c: ExtensionContext, warnings: readonly string[]): void {
	if (warnings.length === 0) return;
	const shown = warnings.slice(0, 3).join(" · ");
	c.ui.notify(`piPrism: ${shown}${warnings.length > 3 ? ` · (+${warnings.length - 3} more)` : ""}`, "warning");
}

export default function prism(pi: ExtensionAPI, deps: Partial<PrismDeps> = {}): void {
	const timers = deps.timers ?? SYSTEM_TIMERS;
	const git = deps.git ?? SYSTEM_GIT;
	const attentionIO = deps.attentionIO ?? SYSTEM_ATTENTION_IO;
	const enhanceIO = deps.enhanceIO ?? SYSTEM_ENHANCE_IO;
	let cfg: Config = DEFAULTS;
	let settingsLoaded = false;
	// The settings as they are right now. pi resolves a resumed session's rows after this extension has loaded but
	// before `session_start` loads the settings here, and `pi.getSettings()` cannot be called while the extension is
	// still loading, so the tool-row resolver reads them itself the first time it is asked.
	const configNow = (): Config =>
		settingsLoaded ? cfg : loadConfig((pi.getSettings() as { piPrism?: unknown }).piPrism).cfg;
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
	// pi-subagents' live reports for this session; `reset()` starts a new session from its entries alone, `/prism reload` keeps the count running.
	let agentTokens = 0;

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
		// The footer timers double as the sampler's heartbeat: each tick feeds `beat`, so a tick that lands late marks the loop as blocked and the next message's sample can be dropped.
		tps.beginRun(Date.now());
		slow = timers.setInterval(() => {
			tps.beat(Date.now(), 1000);
			repaint();
		}, 1000);
	};
	const startFast = (): void => {
		if (fast !== undefined || !host) return;
		fast = timers.setInterval(() => {
			spin++;
			tps.beat(Date.now(), 200);
			repaint();
		}, 200);
	};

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

	const enhance = createEnhance({
		timers,
		io: enhanceIO,
		getCtx: () => ctx,
		getConfig: () => cfg.enhance,
	});

	const display = createDisplay({
		pi,
		timers,
		getCtx: () => ctx,
		getConfig: () => configNow().display,
		icons: () => configNow().icons,
	});

	/** Loads `piPrism` settings and merges any global attention edits persisted in this process. */
	const loadEffectiveConfig = (c: ExtensionContext): { cfg: Config; warnings: readonly string[] } => {
		const loaded = loadConfig((pi.getSettings() as { piPrism?: unknown }).piPrism);
		return {
			cfg: { ...loaded.cfg, attention: attention.resolveConfig(loaded.cfg.attention, c.cwd) },
			warnings: loaded.warnings,
		};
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
					{
						ctx,
						host,
						cfg,
						run,
						tools,
						tps,
						git: reader,
						spin,
						agentTokens,
						agents: attention.active(),
						sess: sessionStatsCached,
					},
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

	const installFooter = (): void => {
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
		enhance.cancel(false);
		attention.reset();
		display.reset();
		Object.assign(run, newRun());
		tools.running.clear();
		tools.done.clear();
		tps = new Tps();
		sess = undefined;
		agentTokens = 0;
		spin = 0;
	};

	pi.on("session_start", (_event, c) => {
		ctx = c;
		const loaded = loadEffectiveConfig(c);
		cfg = loaded.cfg;
		settingsLoaded = true;
		notifyWarnings(c, loaded.warnings);
		reset();
		installFooter();
		if (c.mode === "tui") enhance.syncEditor(c.ui);
	});
	pi.on("session_shutdown", () => {
		stopAll();
		enhance.cancel(false);
		attention.reset();
		display.reset();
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
		display.clearTools();
		// pi drops its working indicator here, so a `Thinking…` left over from an Esc mid-thought would linger into the next run.
		display.onAssistantMessageEnd();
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
		display.onToolStart(event.toolCallId, event.toolName);
		repaint();
	});
	pi.on("tool_execution_end", (event, c) => {
		ctx = c;
		tools.running.delete(event.toolCallId);
		display.onToolEnd(event.toolCallId);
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
		if (event.message.role !== "assistant") return;
		const e = event.assistantMessageEvent;
		// The thinking status must work with the meter off, so the display routes before the tps short-circuit below.
		if (e.type === "thinking_delta") display.onThinkingDelta();
		else if (e.type === "text_delta" || e.type === "toolcall_delta") display.onVisibleDelta();
		if (!cfg.tps.enabled) return;
		if (e.type === "text_delta" || e.type === "thinking_delta" || e.type === "toolcall_delta")
			tps.delta(e.delta.length, Date.now());
	});
	pi.on("message_end", (event) => {
		if (event.message.role !== "assistant") return;
		// A message that ends without visible output (a bare thought, an Esc, an error) would leave our status stale.
		display.onAssistantMessageEnd();
		attention.onMessageEnd(event.message.role, event.message.stopReason);
		// A message cut short (Esc) or failed is not a speed sample: its tokens are a chars/4 guess, not the provider's count.
		if (event.message.stopReason === "aborted" || event.message.stopReason === "error") tps.abort();
		else tps.end(event.message.usage.output, Date.now());
		stopFast();
		repaint();
	});

	// pi-subagents reports every agent's spend here, live and regardless of its own `reportUsage`; the footer adds what the session entries do not carry yet.
	// pi-lens-ignore: no-unknown-parameters — pi-subagents' payload is decoded on the next line by `subagentTokens`, never left unparsed.
	pi.events.on("subagents:usage", (data: unknown) => {
		const tokens = subagentTokens(data);
		if (tokens === 0) return;
		agentTokens += tokens;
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
				installFooter();
				c.ui.notify(`prism ${cmd}`, "info");
				return;
			}
			if (cmd === "reload" && tokens.length === 1) {
				// The old ctx dies with the reload, so an in-flight request is cancelled first and with the
				// toast: its reply would otherwise land nowhere and leave the progress line hanging.
				enhance.cancel(true);
				const loaded = loadEffectiveConfig(c);
				cfg = loaded.cfg;
				settingsLoaded = true;
				attention.syncConfig();
				display.syncConfig();
				installFooter();
				enhance.syncEditor(c.ui);
				notifyWarnings(c, loaded.warnings);
				if (loaded.warnings.length === 0) c.ui.notify("prism reloaded", "info");
				return;
			}
			if (cmd === "attention") {
				attention.handleCommand(tokens.slice(1), c);
				return;
			}
			if (cmd === "enhance") {
				await enhance.handleCommand(tokens.slice(1), c, PRISM_USAGE);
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
			return enhance.run(c);
		},
	});
}

// ── Status bar runtime ───────────────────────────────────────────────────────
// Owns the footer's mutable runtime state, its timers, the sampler heartbeat, session-stat caching
// and the git reader, so `index.ts` stays a composition root and disposes the footer safely.

import type { ExtensionContext, ReadonlyFooterDataProvider, Theme } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { type AgentTracker, cleanName, type TimerHandle, type Timers } from "./core/index.ts";
import { type FooterHost, footerLines } from "./footer.ts";
import { GIT_POLL_MS, type GitRunner, gitReader } from "./git.ts";
import { newRun } from "./rows/state.ts";
import { type SessStats, sessionStats, subagentTokens } from "./session.ts";
import type { StatusBarConfig } from "./status-bar/index.ts";
import { newToolState } from "./tools.ts";
import { fmtTps, Tps } from "./tps/index.ts";

/** Injectable side-effect boundaries: clocks, git child processes and the background-agent tracker. The config and context reads come in separately, so the runtime stays decoupled from where its callers keep them. */
export interface StatusbarDeps {
	timers: Timers;
	git: GitRunner;
	agents: AgentTracker;
}

export interface StatusbarController {
	installFooter(): void;
	reset(): void;
	stopTimers(): void;
	cardLine(): string;
	onAgentStart(): void;
	onAgentEnd(event: { messages: readonly { role?: string; stopReason?: string }[] }): void;
	onTurnStart(): void;
	onToolStart(event: { toolCallId: string; toolName: string }): void;
	onToolEnd(event: { toolCallId: string; toolName: string; isError: boolean }, aborted: boolean): void;
	onMessageStart(event: { message: { role?: string } }): void;
	onAssistantDelta(kind: string, chars: number): void;
	onMessageEnd(event: { message: { role?: string; stopReason?: string; usage?: { output?: number } } }): void;
	onSubagentsUsage(data: unknown): void;
}

export function createStatusbar(
	deps: StatusbarDeps & {
		getCtx: () => ExtensionContext | undefined;
		getConfig: () => StatusBarConfig;
	},
): StatusbarController {
	const { timers, git, agents, getCtx, getConfig } = deps;
	const run = newRun();
	const tools = newToolState();
	let tps = new Tps();
	let sess: { key: string; stats: SessStats } | undefined;
	let host: FooterHost | undefined;
	let slow: TimerHandle | undefined;
	let fast: TimerHandle | undefined;
	let spin = 0;
	// pi-subagents' live reports for this session; `reset()` starts a new session from its entries alone, a reload keeps the count running.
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
		// The fast timer gets its own baseline: inheriting the run's baseline would flag the idle gap before message_start as a stall.
		tps.armTimer(200, Date.now());
		fast = timers.setInterval(() => {
			spin++;
			tps.beat(Date.now(), 200);
			repaint();
		}, 200);
	};

	// `getEntries()` allocates a copy on every call, so the stats are cached per (session, leaf); every append moves the leaf.
	const sessionStatsCached = (): SessStats | null => {
		const ctx = getCtx();
		if (!ctx) return null;
		const m = ctx.sessionManager;
		const key = `${m.getSessionId()}:${m.getLeafId()}`;
		if (!sess || sess.key !== key)
			sess = { key, stats: sessionStats(m.getEntries(), m.getHeader()?.timestamp, Date.now()) };
		return sess.stats;
	};

	/** pi's own branch lookup says null outside a repository: nothing to read there, and the old status goes. */
	const refreshGit = (): void => {
		const ctx = getCtx();
		if (!host || !ctx) return;
		if (host.footerData.getGitBranch() === null) reader.clear();
		else reader.refresh(ctx.cwd);
	};

	const lines = (width: number): string[] => {
		const ctx = getCtx();
		return ctx && host
			? footerLines(
					width,
					{
						ctx,
						host,
						cfg: getConfig(),
						run,
						tools,
						tps,
						git: reader,
						spin,
						agentTokens,
						agents: agents.active(),
						sess: sessionStatsCached,
					},
					Date.now(),
				)
			: [];
	};

	// The `theme` argument is pi's live Proxy (always the current theme); caches elsewhere key on appearance/color mode, never on identity.
	const factory = (tui: TUI, theme: Theme, footerData: ReadonlyFooterDataProvider) => {
		const myHost: FooterHost = { tui, theme, footerData };
		host = myHost;
		// pi's own HEAD watcher: a branch switch is a different tree to describe.
		const unsubscribe = footerData.onBranchChange(refreshGit);
		// Idle too, the footer re-reads the tree now and then, so edits made outside pi show up without a run.
		const myPoll = timers.setInterval(refreshGit, GIT_POLL_MS);
		refreshGit();
		return {
			render: (width: number) => (host === myHost ? lines(width) : []),
			invalidate() {},
			dispose() {
				unsubscribe();
				timers.clearInterval(myPoll);
				// A stale footer's dispose must never clear a newer footer's host or stop its timers.
				if (host !== myHost) return;
				stopAll();
				reader.stop();
				host = undefined;
			},
		};
	};

	const installFooter = (): void => {
		const ctx = getCtx();
		if (ctx?.mode !== "tui") return;
		ctx.ui.setFooter(getConfig().enabled ? factory : undefined);
		// `setFooter` disposes the previous footer, which clears the timers; resume them when a run is in flight.
		if (run.status === "running") {
			startSlow();
			if (tps.streaming) startFast();
		}
	};

	const reset = (): void => {
		stopAll();
		Object.assign(run, newRun());
		tools.running.clear();
		tools.done.clear();
		tps = new Tps();
		sess = undefined;
		agentTokens = 0;
		spin = 0;
	};

	return {
		installFooter,
		reset,
		stopTimers: stopAll,
		cardLine: () => {
			const s = tps.stats();
			const last = tps.spark.at(-1); // a sample in `spark` ⇔ one in `all` ⇔ `mu > 0`: one test covers both
			return last !== undefined
				? `last ${fmtTps(last)} · μ ${fmtTps(s.mu)} · p95 ${fmtTps(s.p95)}`
				: "no samples yet";
		},
		onAgentStart: () => {
			Object.assign(run, newRun(), { status: "running", startMs: Date.now() });
			tools.running.clear();
			tools.done.clear();
			stopAll();
			startSlow();
			repaint();
		},
		onAgentEnd: (event) => {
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
		},
		onTurnStart: () => {
			run.turns++;
			repaint();
		},
		onToolStart: (event) => {
			tools.running.set(event.toolCallId, { name: cleanName(event.toolName), startMs: Date.now() });
			repaint();
		},
		onToolEnd: (event, aborted) => {
			tools.running.delete(event.toolCallId);
			// Tools are what change the tree: read again now rather than waiting for the poll.
			refreshGit();
			// A tool cut short by Esc is not a failure; the run status already says "cancelled".
			if (event.isError && aborted) {
				repaint();
				return;
			}
			const name = cleanName(event.toolName);
			const key = `${event.isError ? "✗" : "✓"}${name}`;
			const g = tools.done.get(key);
			if (g) g.n++;
			else tools.done.set(key, { name, failed: event.isError, n: 1 });
			repaint();
		},
		onMessageStart: (event) => {
			if (event.message.role !== "assistant" || !getConfig().tps.enabled || !host) return;
			tps.start();
			spin = 0;
			startFast();
			repaint();
		},
		onAssistantDelta: (kind, chars) => {
			if (!getConfig().tps.enabled) return;
			if (kind === "text_delta" || kind === "thinking_delta" || kind === "toolcall_delta")
				tps.delta(chars, Date.now());
		},
		onMessageEnd: (event) => {
			if (event.message.role !== "assistant") return;
			// A message cut short (Esc) or failed is not a speed sample: its tokens are a chars/4 guess, not the provider's count.
			if (event.message.stopReason === "aborted" || event.message.stopReason === "error") tps.abort();
			else tps.end(event.message.usage?.output, Date.now());
			stopFast();
			repaint();
		},
		onSubagentsUsage: (data) => {
			const tokens = subagentTokens(data);
			if (tokens === 0) return;
			agentTokens += tokens;
			repaint();
		},
	};
}

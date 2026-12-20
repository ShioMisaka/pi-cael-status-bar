import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { PrismCard } from "./src/card.ts";
import { type Config, DEFAULTS, loadConfig } from "./src/config.ts";
import { createAgentTracker, SYSTEM_TIMERS, type Timers } from "./src/core/index.ts";
import { type GitRunner, SYSTEM_GIT } from "./src/git.ts";
import { createStatusbar } from "./src/statusbar.ts";

// pi-cael-status-bar — three-row status bar with a ten-tier tps meter.
// Modules live in `src/`; the default export wires them into pi. Tests import from `src/` directly.
// The shared helpers (`createAgentTracker`, `SYSTEM_TIMERS`, …) come from the synced copy of Cael's core.

/** Kept equal to `version` in package.json by a test. */
export const PRISM_VERSION = "0.7.0";

/** Printed both by `/prism` with unknown words. */
const PRISM_USAGE = "Usage: /prism [on|off|reload]";

/** Injectable side-effect boundaries for `prism()`; production callers omit this and get the `SYSTEM_*` defaults. */
interface PrismDeps {
	timers: Timers;
	git: GitRunner;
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
	let cfg: Config = DEFAULTS;
	let ctx: ExtensionContext | undefined;

	const agents = createAgentTracker(pi);
	const statusbar = createStatusbar({
		timers,
		git,
		agents,
		getCtx: () => ctx,
		getConfig: () => cfg,
	});

	/** Loads `piPrism` settings. */
	const loadEffectiveConfig = (): { cfg: Config; warnings: readonly string[] } =>
		loadConfig((pi.getSettings() as { piPrism?: unknown }).piPrism);

	pi.on("session_start", (_event, c) => {
		ctx = c;
		const loaded = loadEffectiveConfig();
		cfg = loaded.cfg;
		notifyWarnings(c, loaded.warnings);
		statusbar.reset();
		statusbar.installFooter();
	});
	pi.on("session_shutdown", () => {
		statusbar.stopTimers();
	});
	pi.on("agent_start", (_event, c) => {
		ctx = c;
		statusbar.onAgentStart();
	});
	pi.on("agent_end", (event) => {
		statusbar.onAgentEnd(event);
	});
	pi.on("turn_start", () => {
		statusbar.onTurnStart();
	});
	pi.on("tool_execution_start", (event, c) => {
		ctx = c;
		statusbar.onToolStart(event);
	});
	pi.on("tool_execution_end", (event, c) => {
		ctx = c;
		statusbar.onToolEnd(event, c.signal?.aborted ?? false);
	});
	pi.on("message_start", (event) => {
		statusbar.onMessageStart(event);
	});
	pi.on("message_update", (event) => {
		if (event.message.role !== "assistant") return;
		const e = event.assistantMessageEvent;
		if (e.type === "text_delta" || e.type === "thinking_delta" || e.type === "toolcall_delta")
			statusbar.onAssistantDelta(e.type, e.delta.length);
	});
	pi.on("message_end", (event) => {
		if (event.message.role !== "assistant") return;
		statusbar.onMessageEnd(event);
	});

	// pi-subagents reports every agent's spend here, live and regardless of its own `reportUsage`; the footer adds what the session entries do not carry yet.
	// pi-lens-ignore: no-unknown-parameters — pi-subagents' payload is decoded inside `onSubagentsUsage`.
	pi.events.on("subagents:usage", (data: unknown) => {
		statusbar.onSubagentsUsage(data);
	});

	pi.registerCommand("prism", {
		description: "prism status bar: show info, or on | off | reload",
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
				statusbar.installFooter();
				c.ui.notify(`prism ${cmd}`, "info");
				return;
			}
			if (cmd === "reload" && tokens.length === 1) {
				const loaded = loadEffectiveConfig();
				cfg = loaded.cfg;
				statusbar.installFooter();
				notifyWarnings(c, loaded.warnings);
				if (loaded.warnings.length === 0) c.ui.notify("prism reloaded", "info");
				return;
			}
			if (trimmed) {
				c.ui.notify(PRISM_USAGE, "info");
				return;
			}
			await c.ui.custom<void>(
				(_tui, theme, _keys, done) => new PrismCard(cfg, theme, statusbar.cardLine(), () => done()),
				{
					overlay: true,
				},
			);
		},
	});
}

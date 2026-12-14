import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { createAgentTracker } from "./src/agents.ts";
import { type AttentionIO, createAttention, SYSTEM_ATTENTION_IO } from "./src/attention/index.ts";
import { PrismCard } from "./src/card.ts";
import { type Config, DEFAULTS, loadConfig } from "./src/config.ts";
import { createDisplay } from "./src/display/index.ts";
import { createEnhance, type EnhanceIO, SYSTEM_ENHANCE_IO } from "./src/enhance/index.ts";
import { type GitRunner, SYSTEM_GIT } from "./src/git.ts";
import { createStatusbar } from "./src/statusbar.ts";
import { SYSTEM_TIMERS, type Timers } from "./src/timers.ts";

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
	let ctx: ExtensionContext | undefined;

	const agents = createAgentTracker(pi);
	const statusbar = createStatusbar({
		timers,
		git,
		agents,
		getCtx: () => ctx,
		getConfig: () => cfg,
	});

	const attention = createAttention({
		pi,
		timers,
		io: attentionIO,
		agents,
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

	const reset = (): void => {
		statusbar.reset();
		enhance.cancel(false);
		attention.reset();
		display.reset();
	};

	pi.on("session_start", (_event, c) => {
		ctx = c;
		const loaded = loadEffectiveConfig(c);
		cfg = loaded.cfg;
		settingsLoaded = true;
		notifyWarnings(c, loaded.warnings);
		reset();
		statusbar.installFooter();
		if (c.mode === "tui") enhance.syncEditor(c.ui);
	});
	pi.on("session_shutdown", () => {
		statusbar.stopTimers();
		enhance.cancel(false);
		attention.reset();
		display.reset();
	});
	pi.on("agent_start", (_event, c) => {
		ctx = c;
		attention.onAgentStart();
		statusbar.onAgentStart();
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
		// pi drops its working indicator here, so a `Thinking…` left over from an Esc mid-thought would linger into the next run.
		display.clearTools();
		display.onAssistantMessageEnd();
		statusbar.onAgentEnd(event);
	});
	pi.on("turn_start", () => {
		statusbar.onTurnStart();
	});
	pi.on("tool_execution_start", (event, c) => {
		ctx = c;
		display.onToolStart(event.toolCallId, event.toolName);
		statusbar.onToolStart(event);
	});
	pi.on("tool_execution_end", (event, c) => {
		ctx = c;
		display.onToolEnd(event.toolCallId);
		statusbar.onToolEnd(event, c.signal?.aborted ?? false);
	});
	pi.on("message_start", (event) => {
		statusbar.onMessageStart(event);
	});
	pi.on("message_update", (event) => {
		if (event.message.role !== "assistant") return;
		const e = event.assistantMessageEvent;
		// The thinking status must work with the meter off, so the display routes before the tps short-circuit below.
		if (e.type === "thinking_delta") display.onThinkingDelta();
		else if (e.type === "text_delta" || e.type === "toolcall_delta") display.onVisibleDelta();
		if (e.type === "text_delta" || e.type === "thinking_delta" || e.type === "toolcall_delta")
			statusbar.onAssistantDelta(e.type, e.delta.length);
	});
	pi.on("message_end", (event) => {
		if (event.message.role !== "assistant") return;
		// A message that ends without visible output (a bare thought, an Esc, an error) would leave our status stale.
		display.onAssistantMessageEnd();
		attention.onMessageEnd(event.message.role, event.message.stopReason);
		statusbar.onMessageEnd(event);
	});

	// pi-subagents reports every agent's spend here, live and regardless of its own `reportUsage`; the footer adds what the session entries do not carry yet.
	// pi-lens-ignore: no-unknown-parameters — pi-subagents' payload is decoded inside `onSubagentsUsage`.
	pi.events.on("subagents:usage", (data: unknown) => {
		statusbar.onSubagentsUsage(data);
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
				statusbar.installFooter();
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
				statusbar.installFooter();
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
			await c.ui.custom<void>(
				(_tui, theme, _keys, done) => new PrismCard(cfg, theme, statusbar.cardLine(), () => done()),
				{
					overlay: true,
				},
			);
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

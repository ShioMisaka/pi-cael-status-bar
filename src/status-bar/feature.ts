import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
	type AgentTracker,
	busOf,
	CHANNELS,
	createAgentTracker,
	decodeOpen,
	decodeRegister,
	type EntryPointHost,
	type FeatureHandle,
	type FeatureSpec,
	type Level,
	notify,
	onMessage,
	PROTOCOL_VERSION,
	readScopeFiles,
	requestId,
	resolveTable,
	runFeature,
	SYSTEM_TIMERS,
	scopeLayers,
	send,
	settingsPaths,
	type Timers,
} from "../core/index.ts";
import { type GitRunner, SYSTEM_GIT } from "../git.ts";
import { PLUGIN_VERSION } from "../version.ts";
import { type CommandEnv, completions, parse, run as runCommand } from "./command.ts";
import { createStatusBar, type StatusBarController } from "./controller.ts";
import { msgStatusBar } from "./messages.ts";
import { STATUS_BAR_TABLE, type StatusBarConfig } from "./settings.ts";

/** Injectable side-effect boundaries; production callers omit this and get the `SYSTEM_*` defaults. */
export interface StatusBarDeps {
	readonly timers: Timers;
	readonly git: GitRunner;
	readonly agents: AgentTracker;
	/** How long the startup check waits for a panel's register before it speaks; tests shrink or flush it. */
	readonly noticeMs: number;
}

const COMMAND_DESCRIPTION = "Status bar: open the card, or on | off | reload | migrate";

/** How many of the table's rows take their effective value from a legacy `piPrism.*` key right now. */
function legacyLeaves(ctx: ExtensionContext): number {
	const files = readScopeFiles(settingsPaths(ctx.cwd), { trusted: ctx.isProjectTrusted() });
	const { origins } = resolveTable(STATUS_BAR_TABLE, scopeLayers(STATUS_BAR_TABLE, files).layers);
	return Object.values(origins).filter((origin) => origin.kind === "set" && origin.legacy).length;
}

/**
 * The one startup notice the plugin owns: while a legacy value is still in effect, every session start
 * points at `migrate`. A panel answering the query means Cael is present, and the panel sends its own
 * notice pointing at /cael then — so this one stays silent and the user is never told twice (decision
 * 15). The query, not a package listing, is what "Cael is present" means on the bus.
 */
function watchLegacy(
	pi: ExtensionAPI,
	host: EntryPointHost<StatusBarConfig>,
	deps: { timers: Timers; noticeMs: number; isCurrent(): boolean },
): void {
	const bus = busOf(pi);
	let panelSeen = false;
	const off = onMessage(bus, CHANNELS.register, decodeRegister, (message) => {
		if (message.id !== "panel") return;
		panelSeen = true;
		off();
	});
	send(bus, CHANNELS.query, { protocol: PROTOCOL_VERSION, requestId: requestId(), panelVersion: PLUGIN_VERSION });
	deps.timers.setTimeout(() => {
		off();
		if (!deps.isCurrent() || panelSeen || legacyLeaves(host.ctx) === 0) return;
		notify(host.ctx, "info" satisfies Level, msgStatusBar.legacyNotice);
	}, deps.noticeMs);
}

/** The status bar as one feature: the wire descriptor, `/cael:status-bar`, the pi events and the runtime. */
export function statusBarFeature(deps: Partial<StatusBarDeps> = {}): FeatureSpec<StatusBarConfig> {
	const timers = deps.timers ?? SYSTEM_TIMERS;
	const git = deps.git ?? SYSTEM_GIT;
	const noticeMs = deps.noticeMs ?? 150;
	// One tracker per load: `create` may run several times over one session (off → on through an apply),
	// and a fresh tracker per create would forget the background agents row 2 is listing.
	let agents = deps.agents;
	// The context the entry points were last registered in: the `cael:open` listener carries no context
	// of its own, so the card opens on the session that answered last. The runtime keeps its own cell
	// (the controller's), because `start` runs before any registration.
	let current: ExtensionContext | undefined;
	// Raised by every entry-point registration, so a watch armed by an earlier session_start — or by a
	// session that shut down inside its 150 ms window — stays silent.
	let generation = 0;
	/** The card's now-line, alive only while the runtime is; the card shows the bar is off otherwise. */
	const cardLineOf = (handle: FeatureHandle<StatusBarConfig>): string =>
		(handle.runtime() as StatusBarController | undefined)?.statusbar.cardLine() ?? "status bar is off";
	const envOf = (handle: FeatureHandle<StatusBarConfig>, bus: ReturnType<typeof busOf>): CommandEnv => ({
		table: STATUS_BAR_TABLE,
		handle,
		bus,
		cardLine: () => cardLineOf(handle),
	});
	return {
		descriptor: {
			id: "statusBar",
			kind: "plugin",
			title: STATUS_BAR_TABLE.title,
			version: PLUGIN_VERSION,
			source: "git:github.com/ShioMisaka/pi-cael-status-bar",
			commands: [{ name: "cael:status-bar", description: COMMAND_DESCRIPTION }],
		},
		table: STATUS_BAR_TABLE,
		factory: (pi, handle) => {
			agents ??= createAgentTracker(pi);
			const runtimeOf = (): StatusBarController | undefined => handle.runtime() as StatusBarController | undefined;
			// pi's own events carry a context, the bus does not; both dispatch through the live runtime,
			// so a feature that is off answers nothing.
			pi.on("agent_start", (_event, ctx) => {
				runtimeOf()?.noteContext(ctx);
				runtimeOf()?.statusbar.onAgentStart();
			});
			pi.on("agent_end", (event) => runtimeOf()?.statusbar.onAgentEnd(event));
			pi.on("turn_start", () => runtimeOf()?.statusbar.onTurnStart());
			pi.on("tool_execution_start", (event, ctx) => {
				runtimeOf()?.noteContext(ctx);
				runtimeOf()?.statusbar.onToolStart(event);
			});
			pi.on("tool_execution_end", (event, ctx) => {
				runtimeOf()?.noteContext(ctx);
				runtimeOf()?.statusbar.onToolEnd(event, ctx.signal?.aborted ?? false);
			});
			pi.on("message_start", (event) => runtimeOf()?.statusbar.onMessageStart(event));
			pi.on("message_update", (event) => {
				if (event.message.role !== "assistant") return;
				const e = event.assistantMessageEvent;
				if (e.type === "text_delta" || e.type === "thinking_delta" || e.type === "toolcall_delta") {
					runtimeOf()?.statusbar.onAssistantDelta(e.type, e.delta.length);
				}
			});
			pi.on("message_end", (event) => {
				if (event.message.role !== "assistant") return;
				runtimeOf()?.statusbar.onMessageEnd(event);
			});
			// pi-subagents reports every agent's spend here, live and regardless of its own `reportUsage`;
			// the footer adds what the session entries do not carry yet.
			pi.events.on("subagents:usage", (data: unknown) => runtimeOf()?.statusbar.onSubagentsUsage(data));
			// The panel opens the card through the bus after closing itself (B21): no context travels on
			// the channel, so the card opens on the session the entry points were last registered in.
			onMessage(busOf(pi), CHANNELS.open, decodeOpen, (message) => {
				if (message.target !== "statusBar" || current === undefined) return;
				void runCommand({ type: "card" }, current, envOf(handle, busOf(pi)));
			});
		},
		entryPoints: {
			// G3: the command is registered in every state, on and off alike.
			when: "always",
			register: (pi, host) => {
				current = host.ctx;
				(host.runtime() as StatusBarController | undefined)?.noteContext(host.ctx);
				const mine = ++generation;
				const env = envOf(host, busOf(pi));
				pi.registerCommand("cael:status-bar", {
					description: COMMAND_DESCRIPTION,
					handler: (args, ctx) => {
						current = ctx;
						return runCommand(parse(args), ctx, env);
					},
					getArgumentCompletions: completions,
				});
				watchLegacy(pi, host, { timers, noticeMs, isCurrent: () => mine === generation });
			},
		},
		create: (handle) =>
			createStatusBar({
				handle,
				// `factory` runs before any `create` (runFeature calls it last), so the tracker is always there.
				deps: { timers, git, agents: agents! },
			}),
	};
}

/** The entry's whole wiring: one call, from the guarded `start()`. */
export function statusBar(pi: ExtensionAPI, deps: Partial<StatusBarDeps> = {}): void {
	runFeature(pi, statusBarFeature(deps));
}

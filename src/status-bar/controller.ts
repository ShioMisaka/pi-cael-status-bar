import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { FeatureHandle, FeatureRuntime } from "../core/index.ts";
import { createStatusbar, type StatusbarController, type StatusbarDeps } from "../statusbar.ts";
import type { StatusBarConfig } from "./settings.ts";

/**
 * The footer runtime as a FeatureRuntime. Beyond the hooks it carries the footer runtime itself, so the
 * pi events (which only the feature's factory can subscribe to) and the card's tps line reach the one
 * controller that owns them.
 */
export interface StatusBarController extends FeatureRuntime<StatusBarConfig> {
	readonly statusbar: StatusbarController;
	/** Records the context the session last handed over: pi's events and the bus carry it unevenly. */
	noteContext(ctx: ExtensionContext): void;
}

/**
 * Wraps the existing footer runtime: `start` puts the bar up on a session that has it on, `update`
 * re-applies the new config to the live footer, `stop` hands the footer slot straight back to pi so
 * its own footer returns at once, and `shutdown` does the same when the session closes.
 */
export function createStatusBar(deps: {
	handle: FeatureHandle<StatusBarConfig>;
	deps: StatusbarDeps;
}): StatusBarController {
	// The context cell is the controller's own, not the feature's: `start` runs inside session_start
	// before the entry points are registered, so `getCtx` must already answer with that session when
	// the first install asks for it.
	let current: ExtensionContext | undefined;
	const statusbar = createStatusbar({ ...deps.deps, getCtx: () => current, getConfig: () => deps.handle.config() });
	const removeFooter = (ctx: ExtensionContext): void => {
		// Only a terminal owns a footer; `setFooter(undefined)` is what makes pi draw its own again.
		if (ctx.mode === "tui") ctx.ui.setFooter(undefined);
	};
	return {
		statusbar,
		noteContext: (ctx) => {
			current = ctx;
		},
		start: (ctx) => {
			current = ctx;
			// A new session starts from a clean slate: no run in flight, no tools, no stale samples.
			statusbar.reset();
			statusbar.installFooter();
		},
		update: (ctx) => {
			current = ctx;
			// The footer re-applies with the new config; running state (tps history, subagents) survives,
			// as the old `/prism reload` always did.
			statusbar.installFooter();
		},
		stop: (ctx) => {
			current = ctx;
			removeFooter(ctx);
		},
		shutdown: () => {
			if (current !== undefined) removeFooter(current);
			current = undefined;
		},
	};
}

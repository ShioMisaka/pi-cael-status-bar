import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { AutocompleteItem } from "@earendil-works/pi-tui";
import { PrismCard } from "../card.ts";
import {
	type Bus,
	CHANNELS,
	type FeatureHandle,
	type FileState,
	type Level,
	type Localized,
	legacyPatch,
	notify,
	openSettingsStore,
	readScopeFiles,
	requestId,
	resolveTable,
	type Scope,
	type SettingsStore,
	type SettingTable,
	type StoreIo,
	scopeLayers,
	send,
	settingsPaths,
} from "../core/index.ts";
import { msgStatusBar } from "./messages.ts";
import type { StatusBarConfig } from "./settings.ts";

/** What `/cael:status-bar` can be asked to do; anything unrecognized is `usage`. */
export type Parsed =
	| { type: "card" }
	| { type: "on" }
	| { type: "off" }
	| { type: "reload" }
	| { type: "migrate" }
	| { type: "usage" };

/** Trims the args and decides on the lower-cased first word; no argument at all means the card. */
export function parse(args: string): Parsed {
	const word = args.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
	switch (word) {
		case "":
			return { type: "card" };
		case "on":
			return { type: "on" };
		case "off":
			return { type: "off" };
		case "reload":
			return { type: "reload" };
		case "migrate":
			return { type: "migrate" };
		default:
			return { type: "usage" };
	}
}

/** The four subcommands, in the order the usage line names them, filtered by what has been typed so far. */
export function completions(prefix: string): AutocompleteItem[] {
	const descriptions = {
		on: "Save on and apply at once",
		off: "Save off and apply at once",
		reload: "Re-read the settings",
		migrate: "Copy piPrism values to cael.statusBar",
	} as const;
	return (["on", "off", "reload", "migrate"] as const)
		.filter((word) => word.startsWith(prefix))
		.map((word) => ({ value: word, label: word, description: descriptions[word] }));
}

/** Everything `run` needs from the feature: the live config, the bus, the card's now-line and the store's disk port. */
export interface CommandEnv {
	readonly table: SettingTable<StatusBarConfig>;
	readonly handle: FeatureHandle<StatusBarConfig>;
	readonly bus: Bus;
	readonly cardLine: () => string;
	readonly io?: Partial<StoreIo>;
}

/** The card, the one subcommand that needs a terminal: any key closes it, and no mode change persists. */
async function openCard(ctx: ExtensionContext, env: CommandEnv): Promise<void> {
	if (ctx.mode !== "tui") {
		notify(ctx, "info" satisfies Level, msgStatusBar.terminalOnly);
		return;
	}
	await ctx.ui.custom<void>(
		(_tui, theme, _keys, done) => new PrismCard(env.handle.config(), theme, env.cardLine(), done),
		{
			overlay: true,
		},
	);
}

/**
 * Writes user-scope `cael.statusBar.enabled` through the store and applies at once. The notice says the
 * value was saved — or, when a Project file keeps the effective value against what was just saved, it
 * names that file, so `on` under a project override never claims the bar came on.
 */
async function setEnabled(on: boolean, ctx: ExtensionContext, env: CommandEnv, store: SettingsStore): Promise<void> {
	const result = await store.set("user", env.table.id, { enabled: on });
	if (!result.ok) {
		notify(ctx, "warning" satisfies Level, msgStatusBar.writeFailed(result.path, result.reason));
		return;
	}
	// The apply dispatch is synchronous over the bus, so the runtime has already moved by the time send returns.
	send(env.bus, CHANNELS.apply, { requestId: requestId(), target: env.table.id, reason: "toggle" });
	// Re-resolve over the files as they are now: the effective value decides what the notice may claim.
	const files = readScopeFiles(settingsPaths(ctx.cwd), { trusted: ctx.isProjectTrusted() });
	const origin = resolveTable(env.table, scopeLayers(env.table, files).layers).origins.enabled;
	if (origin !== undefined && origin.kind === "set" && origin.scope === "project") {
		notify(ctx, "info" satisfies Level, msgStatusBar.overridden(on, files.paths.project));
	} else {
		notify(ctx, "info" satisfies Level, msgStatusBar.saved(on));
	}
}

/**
 * Copies the table's legacy values to their new keys, the user file always and the project file only
 * when the project is trusted (decision 16), and never removes the old keys — a user who rolls back
 * still finds them. One notice per file says how many keys moved there.
 */
async function migrate(ctx: ExtensionContext, env: CommandEnv, store: SettingsStore): Promise<void> {
	const trusted = ctx.isProjectTrusted();
	const files = readScopeFiles(settingsPaths(ctx.cwd), { trusted });
	const targets: readonly { scope: Scope; file: FileState }[] = [
		...(files.user.status === "ok" ? [{ scope: "user" as const, file: files.user }] : []),
		...(trusted && files.project.status === "ok" ? [{ scope: "project" as const, file: files.project }] : []),
	];
	const moved: Localized[] = [];
	let total = 0;
	for (const { scope, file } of targets) {
		const patch = legacyPatch(env.table, file);
		if (patch === undefined) continue;
		const result = await store.set(scope, env.table.id, patch);
		if (!result.ok) {
			notify(ctx, "warning" satisfies Level, msgStatusBar.writeFailed(result.path, result.reason));
			return;
		}
		total += Object.keys(patch).length;
		moved.push(msgStatusBar.migrated(Object.keys(patch).length, files.paths[scope]));
	}
	// One file-sync lets the runtime (and any panel) pick the writes up before the notices land.
	send(env.bus, CHANNELS.apply, { requestId: requestId(), reason: "file-sync" });
	if (total === 0) {
		notify(ctx, "info" satisfies Level, msgStatusBar.nothingToMigrate);
		return;
	}
	for (const text of moved) notify(ctx, "info" satisfies Level, text);
}

/** The store opens per invocation, like the panel's does: the feature host's own store lives inside runFeature and is not reachable from here. */
function storeOf(ctx: ExtensionContext, env: CommandEnv): SettingsStore {
	return openSettingsStore({
		cwd: ctx.cwd,
		trusted: ctx.isProjectTrusted(),
		paths: settingsPaths(ctx.cwd),
		io: env.io,
	});
}

/** Runs one parsed `/cael:status-bar` invocation against the live feature. */
export async function run(parsed: Parsed, ctx: ExtensionContext, env: CommandEnv): Promise<void> {
	switch (parsed.type) {
		case "usage":
			notify(ctx, "info" satisfies Level, msgStatusBar.usage);
			return;
		case "card":
			await openCard(ctx, env);
			return;
		case "reload":
			send(env.bus, CHANNELS.apply, { requestId: requestId(), reason: "file-sync" });
			notify(ctx, "info" satisfies Level, msgStatusBar.reloaded);
			return;
		case "on":
		case "off":
			await setEnabled(parsed.type === "on", ctx, env, storeOf(ctx, env));
			return;
		case "migrate":
			await migrate(ctx, env, storeOf(ctx, env));
			return;
	}
}

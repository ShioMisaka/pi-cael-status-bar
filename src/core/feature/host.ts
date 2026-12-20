import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Level, notify, notifyIssues } from "../host/index.ts";
import { msgHost } from "../i18n/index.ts";
import {
	type Bus,
	CHANNELS,
	decodeAction,
	decodeApply,
	decodeQuery,
	onMessage,
	PROTOCOL_VERSION,
	type RegisterMessage,
	send,
	serializeTable,
} from "../protocol/index.ts";
import {
	getLeaf,
	type Issue,
	mergedLayers,
	resolveTable,
	type SettingValue,
	scopeLayers,
	settingsPaths,
} from "../settings/index.ts";
import { type JsonObject, openSettingsStore, type SettingsStore } from "../store/index.ts";
import type { EntryPointHost, FeatureDeps, FeatureHandle, FeatureRuntime, FeatureSpec } from "./types.ts";

/** One host's mutable state; `runFeature` keeps exactly one, for the one entry that called it. */
interface HostState<C> {
	phase: "idle" | "on" | "off";
	runtime: FeatureRuntime<C> | undefined;
	values: C | undefined;
	leaves: Record<string, SettingValue>;
	issues: readonly Issue[];
	loaded: Record<string, SettingValue>;
	ctx: ExtensionContext | undefined;
	store: SettingsStore | undefined;
}

/**
 * Turns a `FeatureSpec` into a switchable entry: it reads the settings files at `session_start`, starts,
 * updates or stops the feature's runtime as `enabled` changes, and answers the protocol (`cael:query`,
 * `cael:apply`, `cael:action`) so the settings panel can drive it. The entry calls this once, at load.
 */
export function runFeature<C>(pi: ExtensionAPI, spec: FeatureSpec<C>, deps: FeatureDeps = {}): void {
	const table = spec.table;
	const enabledLeaf = table.settings.find((def) => def.key === "enabled");
	const reloadDefs = table.settings.filter((def) => def.requiresReload === true);
	const state: HostState<C> = {
		phase: "idle",
		runtime: undefined,
		values: undefined,
		leaves: {},
		issues: [],
		loaded: {},
		ctx: undefined,
		store: undefined,
	};

	/** A feature whose table has no `enabled` row is always on; with one, the leaf's effective value decides. */
	const enabledOf = (leaves: Record<string, SettingValue>): boolean =>
		enabledLeaf === undefined ? true : leaves[enabledLeaf.key] === true;

	/** The flat leaf values of a resolved config, keyed by leaf key — the shape `changed` and `loaded` compare. */
	const leafMapOf = (values: C): Record<string, SettingValue> => {
		const leaves: Record<string, SettingValue> = {};
		for (const def of table.settings) {
			const value = getLeaf(values, def.key);
			// nest() only ever plants setting values, but getLeaf reads `unknown`, so the guard is the proof.
			if (typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
				leaves[def.key] = value;
			}
		}
		return leaves;
	};

	/** The values of the `requiresReload` leaves only: what the panel compares against the session's baseline. */
	const reloadMapOf = (leaves: Record<string, SettingValue>): Record<string, SettingValue> => {
		const map: Record<string, SettingValue> = {};
		for (const def of reloadDefs) map[def.key] = leaves[def.key];
		return map;
	};

	const config = (): C => {
		// The last apply's values answer once a session has resolved the table; before that, pi's merged
		// settings stand in — and while the entry is still loading pi.getSettings() throws, so even that
		// falls back to the defaults instead of taking the factory down.
		if (state.values !== undefined) return state.values;
		try {
			// SAFETY: pi's Settings type carries no index signature of its own, but every settings payload is
			// JSON — the cast is the seam where pi's type meets the resolver's JsonObject.
			return resolveTable(table, mergedLayers(table, pi.getSettings() as unknown as JsonObject)).values;
		} catch {
			return resolveTable(table, []).values;
		}
	};

	const handle: FeatureHandle<C> = { config, runtime: () => state.runtime };

	/**
	 * Re-reads the two settings files and moves the runtime to the resolved `enabled`. The bus dispatch is
	 * synchronous, so the runtime hooks are invoked without awaiting: a feature that must finish something
	 * before the session continues awaits it inside its own `session_start` work, not here.
	 */
	const apply = (ctx: ExtensionContext): { changed: readonly string[]; issues: readonly Issue[] } => {
		// Both call sites guarantee the store: session_start opens it before applying, and the apply
		// handler is answered only once a session has recorded its context.
		const files = state.store!.read();
		const { layers, issues: scopeIssues } = scopeLayers(table, files);
		const resolved = resolveTable(table, layers);
		const leaves = leafMapOf(resolved.values);
		const changed = table.settings
			.filter((def) => state.values === undefined || state.leaves[def.key] !== leaves[def.key])
			.map((def) => def.key);
		const wasOn = state.phase === "on";
		const nowOn = enabledOf(leaves);
		// Publish before the dispatch: every hook's config() must already see the values it is being asked
		// about — the ack carries only key names, so this is the one moment the new values reach the runtime,
		// and on the first apply nothing has been published before.
		state.values = resolved.values;
		state.leaves = leaves;
		state.issues = [...scopeIssues, ...resolved.issues];
		try {
			if (!wasOn && nowOn) {
				state.phase = "on";
				state.runtime = spec.create(handle);
				state.runtime.start?.(ctx);
			} else if (wasOn && nowOn) {
				state.runtime?.update?.(ctx, changed);
			} else if (wasOn) {
				// Turning off stops everything visible now; only the next session_start withdraws entry points.
				const stopping = state.runtime;
				state.phase = "off";
				state.runtime = undefined;
				stopping?.stop?.(ctx);
			} else {
				state.phase = "off";
			}
		} catch (reason) {
			// Only the three dispatch branches above run a hook that can throw; the fourth runs none.
			park(ctx, !wasOn && nowOn ? "start" : wasOn && nowOn ? "update" : "stop", reason);
		}
		return { changed, issues: state.issues };
	};

	/**
	 * A hook that threw parks the feature: phase off, the dead runtime dropped, entry-point registrations
	 * left as they are — the next session_start rebuilds them. The notice is the user-facing report, so
	 * the throw itself never propagates out of the host's handlers into pi's dispatch.
	 */
	const park = (ctx: ExtensionContext, hook: "start" | "update" | "stop", reason: unknown): void => {
		state.phase = "off";
		state.runtime = undefined;
		const detail = reason instanceof Error ? reason.message : String(reason);
		const text =
			hook === "start" ? msgHost.failedToStart(table.title, detail) : msgHost.stoppedWorking(table.title, detail);
		notify(ctx, "error" satisfies Level, text);
	};

	pi.on("session_start", (_event, ctx) => {
		state.ctx = ctx;
		// Trust is consulted before any project read: the store's read refuses an untrusted project's file
		// without opening it (C5), and its writes carry the same flag.
		state.store = openSettingsStore({
			cwd: ctx.cwd,
			trusted: ctx.isProjectTrusted(),
			paths: settingsPaths(ctx.cwd),
			io: deps.io,
		});
		apply(ctx);
		// One toast at session_start for whatever the files broke; an apply's issues travel in the ack instead.
		notifyIssues(ctx, table.title, state.issues);
		// The values the runtime was loaded with are the reload baseline the panel compares against (B10),
		// recorded here only: a later apply may change a requiresReload leaf, and that difference is the
		// very signal the panel shows.
		state.loaded = reloadMapOf(state.leaves);
		if (spec.entryPoints !== undefined && (spec.entryPoints.when === "always" || state.phase === "on")) {
			const host: EntryPointHost<C> = { ...handle, ctx };
			spec.entryPoints.register(pi, host);
		}
	});

	pi.on("session_shutdown", () => {
		state.runtime?.shutdown?.();
		// Drop everything, the bus subscriptions included: pi re-runs session_start for a fresh session,
		// and after a reload pi itself has already dropped load-time bus subscriptions (M0 S2), so a stale
		// host must not keep answering for a runtime that is gone.
		state.phase = "idle";
		state.runtime = undefined;
		state.values = undefined;
		state.leaves = {};
		state.issues = [];
		state.loaded = {};
		state.ctx = undefined;
		state.store = undefined;
		for (const off of unsubscribes) off();
		unsubscribes.length = 0;
	});

	const bus: Bus = pi.events;
	const unsubscribes: Array<() => void> = [
		onMessage(bus, CHANNELS.query, decodeQuery, () => {
			const leaves = state.values !== undefined ? state.leaves : leafMapOf(config());
			const answer: RegisterMessage = {
				...spec.descriptor,
				protocol: PROTOCOL_VERSION,
				table: serializeTable(table),
				status: "ok",
				enabled: enabledOf(leaves),
				inUse: reloadMapOf(leaves),
				loaded: state.loaded,
			};
			send(bus, CHANNELS.register, answer);
		}),
		onMessage(bus, CHANNELS.apply, decodeApply, (message) => {
			// Only our own id — or a broadcast with no target at all — is ours to apply.
			if (message.target !== undefined && message.target !== spec.descriptor.id) return;
			const ctx = state.ctx;
			// Before the first session_start there is no store and no context, so there is nothing to apply yet.
			if (ctx === undefined) return;
			const { changed, issues } = apply(ctx);
			// An apply's issues are never toasted: the panel shows them inline (B17).
			send(bus, CHANNELS.applied, { id: spec.descriptor.id, requestId: message.requestId, changed, issues });
		}),
		onMessage(bus, CHANNELS.action, decodeAction, (message) => {
			const runtime = state.runtime;
			const ctx = state.ctx;
			// Another feature's action is not ours to answer, and without a runtime there is nobody to act.
			if (message.target !== spec.descriptor.id || runtime === undefined || ctx === undefined) return;
			const status = runtime.action?.(ctx, message.action, message.args ?? {});
			send(bus, CHANNELS.actionDone, {
				id: spec.descriptor.id,
				requestId: message.requestId,
				status: status ?? undefined,
			});
		}),
	];

	// The factory runs once per load, whatever the enabled state, with the handle that stays valid for the
	// entry's whole life; by now the host already answers the protocol, so an early panel query is safe.
	spec.factory?.(pi, handle);
}

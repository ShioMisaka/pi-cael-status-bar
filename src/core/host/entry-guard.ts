import {
	type ExtensionAPI,
	type ExtensionContext,
	type ExtensionFactory,
	VERSION,
} from "@earendil-works/pi-coding-agent";
import { type Localized, msgHost } from "../i18n/index.ts";
import {
	busOf,
	CHANNELS,
	decodeQuery,
	type EntryKind,
	onMessage,
	PROTOCOL_VERSION,
	type RegisterMessage,
	send,
	serializeTable,
} from "../protocol/index.ts";
import {
	getLeaf,
	mergedLayers,
	readScopeFiles,
	resolveTable,
	type SettingLayer,
	type SettingTable,
	scopeLayers,
	settingsPaths,
} from "../settings/index.ts";
import type { JsonObject } from "../store/index.ts";
import { type Level, notify } from "./notifier.ts";

/** The declaration every entry hands the guard: who it is, the table it is switched by, and what brings it up. */
export interface EntrySpec {
	readonly id: string;
	readonly kind: EntryKind;
	readonly title: Localized;
	readonly version: string;
	readonly minPi: string;
	readonly table: SettingTable;
	/**
	 * Wires the real entry. Called only on a supported pi; a rejection here becomes a notice, never a
	 * crash. The feature itself loads inside `start` through a dynamic `import()`, so a module that
	 * throws while evaluating is this guard's to catch — pi exits when an extension throws while loading.
	 */
	readonly start: (pi: ExtensionAPI) => void | Promise<void>;
}

/** Whether `running` is at least `minimum`, compared numerically per component: 1.9.9 < 1.10.0, as version order wants. */
export function supportsPi(running: string, minimum: string): boolean {
	const parts = (version: string): number[] =>
		version.split(".").map((part) => {
			const parsed = Number.parseInt(part, 10);
			return Number.isNaN(parsed) ? 0 : parsed;
		});
	const left = parts(running);
	const right = parts(minimum);
	// A missing component counts as 0, so "1.10" and "1.10.0" name the same version.
	const depth = Math.max(left.length, right.length);
	for (let index = 0; index < depth; index++) {
		const a = left[index] ?? 0;
		const b = right[index] ?? 0;
		if (a !== b) return a > b;
	}
	return true;
}

/**
 * Wraps one entry so that nothing it does at load time can kill pi: the query responder goes up first (a
 * panel that asks before the entry is up still gets an answer naming the feature and its table), then the
 * pi check — too old means one `session_start` notice and nothing else — and otherwise `spec.start(pi)`,
 * whose rejection becomes a notice at the next `session_start`. Once the entry is up the guard withdraws
 * and the feature's own host answers the protocol.
 */
export function guardedEntry(spec: EntrySpec): ExtensionFactory {
	const enabledLeaf = spec.table.settings.find((def) => def.key === "enabled");

	/** The effective `enabled` over whatever layers the caller gathered; a table without the row is always on. */
	const enabledOf = (layers: readonly SettingLayer[]): boolean => {
		if (enabledLeaf === undefined) return true;
		return getLeaf(resolveTable(spec.table, layers).values, "enabled") === true;
	};

	return async (pi: ExtensionAPI): Promise<void> => {
		const bus = busOf(pi);
		// Why the entry is down, as the query responder reports it; undefined while the entry is healthy.
		let failure: Localized | undefined;
		let up = false;
		// The last session_start context: `enabled` is a project-sensitive leaf (C5), so it resolves
		// against the session's cwd and trust, not against load-time facts that never change.
		let lastCtx: ExtensionContext | undefined;

		const effectiveEnabled = (): boolean => {
			if (enabledLeaf === undefined) return true;
			if (lastCtx !== undefined) {
				const files = readScopeFiles(settingsPaths(lastCtx.cwd), { trusted: lastCtx.isProjectTrusted() });
				return enabledOf(scopeLayers(spec.table, files).layers);
			}
			try {
				// Before the first session_start only pi's merged settings exist — and getSettings()
				// throws while the entry is still loading, so the call lives inside the try and a
				// throw leaves the defaults standing.
				// SAFETY: pi's Settings type carries no index signature of its own, but every settings
				// payload is JSON — the cast is the seam where pi's type meets the resolver's JsonObject.
				return enabledOf(mergedLayers(spec.table, pi.getSettings() as unknown as JsonObject));
			} catch {
				return enabledOf([]);
			}
		};

		const offQuery = onMessage(bus, CHANNELS.query, decodeQuery, () => {
			// The entry that is up answers for itself through its feature host; a guard answer here
			// would shadow it with a permanent "error". A query that slips in while `start` is still
			// awaiting gets the honest answer of that moment: errored, no reason yet.
			if (up) return;
			const answer: RegisterMessage = {
				protocol: PROTOCOL_VERSION,
				id: spec.id,
				kind: spec.kind,
				title: spec.title,
				version: spec.version,
				table: serializeTable(spec.table),
				status: "error",
				error: failure,
				enabled: effectiveEnabled(),
				inUse: {},
				loaded: {},
			};
			send(bus, CHANNELS.register, answer);
		});

		if (!supportsPi(VERSION, spec.minPi)) {
			const notice = msgHost.needsPi(spec.minPi, VERSION);
			failure = notice;
			// The notice needs a context to toast on, and factories of all extensions run before any
			// session_start — so the one handler this path installs carries it at session start, and
			// nothing else is registered: nothing on this pi can host the feature.
			pi.on("session_start", (_event, ctx) => {
				lastCtx = ctx;
				notify(ctx, "warning" satisfies Level, notice);
			});
			return;
		}

		try {
			await spec.start(pi);
		} catch (thrown) {
			// A rejection must never escape the factory: pi exits when an extension throws while
			// loading, and the whole point of the guard is that a broken entry stays one toast.
			const detail = thrown instanceof Error ? thrown.message : String(thrown);
			const notice = msgHost.failedToStart(spec.title, detail);
			failure = notice;
			pi.on("session_start", (_event, ctx) => {
				lastCtx = ctx;
				notify(ctx, "error" satisfies Level, notice);
			});
			return;
		}

		// The entry is up and its own host answers the protocol from here, so the guard's responder
		// withdraws — the answer a panel gets after this comes from the feature, not the guard.
		up = true;
		offQuery();
	};
}

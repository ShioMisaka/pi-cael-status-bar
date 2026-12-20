import { msgSettings, showValue } from "../i18n/index.ts";
import type { FileState, JsonObject } from "../store/index.ts";
import type { SettingTable } from "./defs.ts";
import { CAEL_ROOT, LEGACY_ROOT } from "./paths.ts";
import type { Issue } from "./resolve.ts";

/** Which settings file a value came from: the user's own, or the project's (only when the project is trusted). */
export type Scope = "user" | "project";

/** Where the user's and the project's settings files live. */
export interface SettingsPaths {
	readonly user: string;
	readonly project: string;
}

/** The two settings files with their paths; an untrusted project's file is handed over as `untrusted` (C5). */
export interface ScopeFiles {
	readonly paths: SettingsPaths;
	readonly user: FileState;
	readonly project: FileState | { readonly status: "untrusted" };
}

/** One namespace of one scope, ready for the resolver's walk: a new layer's root is `cael.<id>`'s content, while a legacy layer's root is the scope's whole `piPrism` object — the old keys sit directly under it, so a row's `legacy` paths are read relative to that root. */
export interface SettingLayer {
	readonly scope: Scope;
	readonly legacy: boolean;
	readonly root: JsonObject;
}

const isBranch = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Builds the walk order — new keys in Project, then User, then the legacy roots — and reports what it had
 * to skip: an unparsable file once per scope, a root or namespace that is not an object once per layer.
 * The new pass reads `cael.<table.id>`'s content; the legacy pass reads the scope's whole `piPrism` object,
 * because the old keys live directly under `piPrism` whatever the table is called now.
 */
/** The scopes whose file could be read, in walk order; a file that cannot be parsed is one issue per scope here. */
function readableScopes(files: ScopeFiles, issues: Issue[]): Array<{ scope: Scope; root: JsonObject }> {
	const scopes: Array<{ scope: Scope; root: JsonObject }> = [];
	for (const scope of ["project", "user"] as const) {
		const file = scope === "project" ? files.project : files.user;
		// The settings of an untrusted project are neither read nor reported (C5), and a missing file simply adds no layer.
		if (file.status === "untrusted" || file.status === "missing") continue;
		// One broken file is one issue per scope, however many namespaces would have read it.
		if (file.status === "invalid") {
			issues.push({
				key: "",
				scope,
				legacy: false,
				message: msgSettings.unparsableFile(files.paths[scope], file.error),
			});
			continue;
		}
		scopes.push({ scope, root: file.root });
	}
	return scopes;
}

export function scopeLayers(
	table: SettingTable,
	files: ScopeFiles,
): {
	readonly layers: readonly SettingLayer[];
	readonly issues: readonly Issue[];
} {
	const issues: Issue[] = [];
	const scopes = readableScopes(files, issues);
	const layers: SettingLayer[] = [];
	for (const legacy of [false, true] as const) {
		for (const { scope, root } of scopes) {
			if (legacy) {
				// The old keys sit directly under piPrism, so the whole object is the layer — there is no per-table namespace.
				const space = root[LEGACY_ROOT];
				if (space === undefined) continue;
				if (!isBranch(space)) {
					issues.push({
						key: "",
						scope,
						legacy,
						message: msgSettings.expectedObject(LEGACY_ROOT, showValue(space)),
					});
					continue;
				}
				layers.push({ scope, legacy, root: space });
				continue;
			}
			const space = root[CAEL_ROOT];
			if (space === undefined) continue;
			if (!isBranch(space)) {
				issues.push({ key: "", scope, legacy, message: msgSettings.expectedObject(CAEL_ROOT, showValue(space)) });
				continue;
			}
			const namespace = space[table.id];
			if (namespace === undefined) continue;
			if (!isBranch(namespace)) {
				issues.push({
					key: "",
					scope,
					legacy,
					message: msgSettings.expectedObject(`${CAEL_ROOT}.${table.id}`, showValue(namespace)),
				});
				continue;
			}
			layers.push({ scope, legacy, root: namespace });
		}
	}
	return { layers, issues };
}

/** pi hands extensions its merged settings; the table's `cael.<id>` and the whole `piPrism` become one User layer each, new first. */
export function mergedLayers(table: SettingTable, settings: JsonObject): readonly SettingLayer[] {
	const layers: SettingLayer[] = [];
	const cael = settings[CAEL_ROOT];
	const namespace = isBranch(cael) ? cael[table.id] : undefined;
	if (isBranch(namespace)) layers.push({ scope: "user", legacy: false, root: namespace });
	// The legacy layer carries the whole piPrism object, matching what scopeLayers hands the resolver.
	const piPrism = settings[LEGACY_ROOT];
	if (isBranch(piPrism)) layers.push({ scope: "user", legacy: true, root: piPrism });
	return layers;
}

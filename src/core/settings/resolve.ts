import type { Localized } from "../i18n/index.ts";
import type { SettingDef, SettingTable, SettingValue } from "./defs.ts";
import type { Scope, SettingLayer } from "./layers.ts";
import { getLeaf } from "./paths.ts";
import { checkValue } from "./validate.ts";

/** Where a leaf's effective value came from: nobody set it, or one layer did. */
export type Origin =
	{ readonly kind: "default" } | { readonly kind: "set"; readonly scope: Scope; readonly legacy: boolean };

/** One problem found while resolving; `key ""` speaks for a whole namespace, a leaf key for one setting. */
export interface Issue {
	readonly key: string;
	readonly scope: Scope;
	readonly legacy: boolean;
	readonly message: Localized;
}

/** The outcome of resolving one table: the effective config, per-leaf origins, the problems, and what a set changed. */
export interface Resolved<C> {
	readonly values: C;
	readonly origins: Readonly<Record<string, Origin>>;
	readonly issues: readonly Issue[];
	readonly modified: readonly string[];
}

/** scopeLayers' canonical order — new keys in Project, then User, then the legacy roots — however the caller hands them in. */
const rankOf = (layer: SettingLayer): number => (layer.legacy ? 2 : 0) + (layer.scope === "user" ? 1 : 0);

const DEFAULT_ORIGIN: Origin = { kind: "default" };

interface Outcome {
	readonly value: SettingValue;
	readonly origin: Origin;
}

/** Walks the layers for one leaf: the first layer whose value passes its check wins; a failed check is one issue and the walk goes on. */
function resolveLeaf(def: SettingDef, layers: readonly SettingLayer[], issues: Issue[]): Outcome {
	for (const layer of layers) {
		// A user-only leaf never reads the Project scope, whatever the layer holds (C5).
		if (def.userOnly && layer.scope === "project") continue;
		for (const path of [def.key, ...(def.legacy ?? [])]) {
			const raw = getLeaf(layer.root, path);
			if (raw === undefined) continue;
			const check = checkValue(def, raw);
			if (check.ok) {
				return { value: check.value, origin: { kind: "set", scope: layer.scope, legacy: layer.legacy } };
			}
			issues.push({ key: def.key, scope: layer.scope, legacy: layer.legacy, message: check.reason });
		}
	}
	return { value: def.default, origin: DEFAULT_ORIGIN };
}

/** Gathers the flat leaf values into the config shape, nested by the dots in each key. */
function nest(rows: ReadonlyArray<{ def: SettingDef; value: SettingValue }>): Record<string, unknown> {
	const values: Record<string, unknown> = {};
	for (const { def, value } of rows) {
		const parts = def.key.split(".");
		let current = values;
		for (const part of parts.slice(0, -1)) {
			const existing = current[part];
			const branch = {
				...(typeof existing === "object" && existing !== null && !Array.isArray(existing)
					? (existing as Record<string, unknown>)
					: {}),
			};
			current[part] = branch;
			current = branch;
		}
		current[parts.at(-1)!] = value;
	}
	return values;
}

export function resolveTable<C>(table: SettingTable<C>, layers: readonly SettingLayer[]): Resolved<C> {
	const order = [...layers].sort((a, b) => rankOf(a) - rankOf(b));
	const issues: Issue[] = [];
	const origins: Record<string, Origin> = {};
	const modified: string[] = [];
	const rows: Array<{ def: SettingDef; value: SettingValue }> = [];
	for (const def of table.settings) {
		const outcome = resolveLeaf(def, order, issues);
		origins[def.key] = outcome.origin;
		rows.push({ def, value: outcome.value });
	}
	// Pair constraints judge the effective numbers; a violation sends the named leaves back to their defaults.
	for (const constraint of table.constraints) {
		const [first, second] = constraint.keys;
		const a = rows.find((row) => row.def.key === first);
		const b = rows.find((row) => row.def.key === second);
		if (!a || !b || typeof a.value !== "number" || typeof b.value !== "number") continue;
		if (constraint.holds === "at-most" && a.value <= b.value) continue;
		for (const row of [a, b]) {
			row.value = row.def.default;
			origins[row.def.key] = DEFAULT_ORIGIN;
		}
		issues.push(
			{ key: first, scope: "user", legacy: false, message: constraint.message },
			{ key: second, scope: "user", legacy: false, message: constraint.message },
		);
	}
	for (const row of rows) {
		if (row.value !== row.def.default) modified.push(row.def.key);
	}
	return { values: nest(rows) as C, origins, issues, modified };
}

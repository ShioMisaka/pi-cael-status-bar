import type { Localized } from "../i18n/index.ts";

/** The wire type names of contract C-1: they travel over the protocol, drive the panel's editors and name the JSON Schema; each builder fixes its row's `type` and value type. */
export type SettingType = "boolean" | "integer" | "enum" | "string" | "text";

/** Every setting value is one JSON scalar; no arrays, no nested objects beyond a dotted key's own nesting. */
export type SettingValue = boolean | number | string;

/** The inclusive span an `int` may take; `step` is how far a panel nudge moves the value (validation ignores it). */
export interface Range {
	readonly min: number;
	readonly max: number;
	readonly step: number;
}

/**
 * One declared setting. `T` is the row's value type; `K` keeps the leaf key literal so `ConfigOf` can build the
 * config shape from it. The extras exist only on the rows that use them: `range` on `int`, `options` on `oneOf`,
 * `format` on `str`.
 */
export interface SettingDef<T extends SettingValue = SettingValue, K extends string = string> {
	readonly type: SettingType;
	readonly key: K;
	readonly default: T;
	readonly range?: Range;
	readonly options?: readonly T[];
	readonly format?: "model-ref";
	/** Leaf paths under the legacy root that used to hold this setting, e.g. `sample.ctx.turns` for `ctx.turns`. */
	readonly legacy?: readonly string[];
	/** A user-only setting never reads from or writes to the Project scope (C5). */
	readonly userOnly?: boolean;
	/** Changing it takes effect only after /reload (B10). */
	readonly requiresReload?: boolean;
	readonly label: Localized;
	readonly description: Localized;
}

/** The fields every builder accepts beyond `key` and `default`; the key is readonly so its literal survives inference. */
interface SettingCommon {
	readonly legacy?: readonly string[];
	readonly userOnly?: boolean;
	readonly requiresReload?: boolean;
	readonly label: Localized;
	readonly description: Localized;
}

export interface BoolInput<K extends string = string> extends SettingCommon {
	readonly key: K;
	readonly default: boolean;
}

export interface IntInput<K extends string = string> extends SettingCommon {
	readonly key: K;
	readonly default: number;
	readonly range: Range;
}

export interface OneOfInput<T extends string, K extends string = string> extends SettingCommon {
	readonly key: K;
	readonly default: T;
	readonly options: readonly T[];
}

export interface StrInput<K extends string = string> extends SettingCommon {
	readonly key: K;
	readonly default: string;
	readonly format?: "model-ref";
}

export interface TextInput<K extends string = string> extends SettingCommon {
	readonly key: K;
	readonly default: string;
}

export const bool = <const K extends string>(input: BoolInput<K>): SettingDef<boolean, K> => ({
	type: "boolean",
	...input,
});

export const int = <const K extends string>(input: IntInput<K>): SettingDef<number, K> => ({
	type: "integer",
	...input,
});

/** The options literal tuple fixes the value type, so `values.mode` is `"compact" | "off"`, not `string`. */
export const oneOf = <const T extends string, const K extends string>(input: OneOfInput<T, K>): SettingDef<T, K> => ({
	type: "enum",
	...input,
});

export const str = <const K extends string>(input: StrInput<K>): SettingDef<string, K> => ({
	type: "string",
	...input,
});

export const text = <const K extends string>(input: TextInput<K>): SettingDef<string, K> => ({
	type: "text",
	...input,
});

/** A rule between two leaves: `holds: "at-most"` asks the first key's number to not exceed the second's. */
export interface PairConstraint {
	readonly keys: readonly [string, string];
	readonly holds: "at-most";
	readonly message: Localized;
}

/**
 * One table of settings. The type parameter `C` is the table's config shape; it rides on the optional
 * `config` member so `SettingsOf` and `resolveTable` can infer it, and nothing reads it at runtime.
 */
export interface SettingTable<C = unknown> {
	readonly id: string;
	readonly title: Localized;
	readonly summary: Localized;
	readonly constraints: readonly PairConstraint[];
	readonly settings: readonly SettingDef[];
	/** Type-level only: carries `C` for inference; never set nor read at runtime. */
	readonly config?: C;
}

/** One leaf key, nested by its dots: `ctx.turns` becomes `{ ctx: { turns: V } }`. */
type LeafConfig<K extends string, V> = K extends `${infer Head}.${infer Rest}`
	? { readonly [H in Head]: LeafConfig<Rest, V> }
	: { readonly [L in K]: V };

/** One row's contribution to the config: its key nested, holding the row's value type. */
type RowConfig<D> = D extends SettingDef<infer V> ? LeafConfig<D["key"] & string, V> : unknown;

type UnionToIntersection<U> = (U extends unknown ? (arg: U) => void : never) extends (arg: infer I) => void ? I : never;

/** A settings tuple's config type: every row contributes its key's shape and the rows intersect into one object. */
export type ConfigOf<S extends readonly SettingDef[]> = S extends readonly unknown[]
	? UnionToIntersection<{ [I in keyof S]: RowConfig<S[I]> }[number]>
	: unknown;

/** A table's config type, read back off the table itself. */
export type SettingsOf<T extends SettingTable> = T extends SettingTable<infer C> ? C : never;

interface TableInput<S extends readonly SettingDef[]> {
	readonly id: string;
	readonly title: Localized;
	readonly summary: Localized;
	readonly constraints?: readonly PairConstraint[];
	readonly settings: S;
}

/** Declares a table once: the settings tuple is kept as-is and the config type is derived from the leaf keys. */
export const defineTable = <const S extends readonly SettingDef[]>(
	input: TableInput<S>,
): SettingTable<ConfigOf<S>> => ({
	id: input.id,
	title: input.title,
	summary: input.summary,
	constraints: input.constraints ?? [],
	settings: input.settings,
});

/** What is wrong with a table as authored — for tests: every table's test asserts this is empty. Never thrown at definition time, because a table is evaluated while pi loads an entry. */
export function tableProblems(table: SettingTable): string[] {
	const problems: string[] = [];
	const leafKeys = table.settings.map((def) => def.key);
	// A self-named pair is the whole problem — the unknown part is implied — so it skips the per-key check below.
	for (const constraint of table.constraints) {
		const [first, second] = constraint.keys;
		if (first === second) {
			problems.push(`constraint names "${first}" twice`);
			continue;
		}
		for (const key of constraint.keys) {
			if (!leafKeys.includes(key)) problems.push(`constraint names unknown key "${key}"`);
		}
	}
	// A dotted prefix silently clobbers the deeper leaf in the resolver's nest, so name both ends of the collision.
	const distinct = [...new Set(leafKeys)];
	for (const outer of distinct) {
		for (const inner of distinct) {
			if (outer !== inner && inner.startsWith(`${outer}.`))
				problems.push(`key "${outer}" is a prefix of "${inner}"`);
		}
	}
	// Map keys keep first-declaration order, so each duplicated key is named once, in the order it was declared.
	const counts = new Map<string, number>();
	for (const key of leafKeys) counts.set(key, (counts.get(key) ?? 0) + 1);
	for (const [key, count] of counts) {
		if (count > 1) problems.push(`key "${key}" is declared twice`);
	}
	return problems;
}

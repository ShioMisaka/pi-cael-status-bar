import { type Localized, msgSettings } from "../i18n/index.ts";
import type { SettingDef, SettingValue } from "./defs.ts";

/** Either the value stands as checked, or a reason in both panel languages says why it does not. */
export type Check =
	{ readonly ok: true; readonly value: SettingValue } | { readonly ok: false; readonly reason: Localized };

/** The formats a `str` row can demand, each with a panel hint and the predicate the value must satisfy. */
export const FORMATS: Record<"model-ref", { readonly hint: Localized; accepts(value: string): boolean }> = {
	"model-ref": {
		hint: { en: "provider/modelId, like openai/gpt-5", zh: "provider/modelId，例如 openai/gpt-5" },
		accepts: (value) => /^[^\s/]+\/\S+$/.test(value),
	},
};

/** Checks one raw file value against its declaration; the accepted value is what the resolver stores. */
export function checkValue(def: SettingDef, raw: unknown): Check {
	switch (def.type) {
		case "boolean":
			return typeof raw === "boolean"
				? { ok: true, value: raw }
				: { ok: false, reason: msgSettings.invalidBoolean(def.key, raw) };
		case "integer": {
			const { min, max } = def.range ?? { min: Number.NEGATIVE_INFINITY, max: Number.POSITIVE_INFINITY };
			if (typeof raw !== "number" || !Number.isInteger(raw) || raw < min || raw > max) {
				return { ok: false, reason: msgSettings.invalidInteger(def.key, min, max, raw) };
			}
			return { ok: true, value: raw };
		}
		case "enum": {
			const options = def.options ?? [];
			return (options as readonly unknown[]).includes(raw)
				? { ok: true, value: raw as SettingValue }
				: { ok: false, reason: msgSettings.invalidEnum(def.key, options as readonly string[], raw) };
		}
		case "string":
		case "text": {
			if (typeof raw !== "string") return { ok: false, reason: msgSettings.invalidString(def.key, raw) };
			// A str is trimmed so the format check sees the value a user meant; a text keeps every character.
			const value = def.type === "string" ? raw.trim() : raw;
			const format = def.format === undefined || (FORMATS[def.format]?.accepts(value) ?? true);
			return format ? { ok: true, value } : { ok: false, reason: msgSettings.invalidFormat(def.key, raw) };
		}
		default:
			// Every SettingType has an arm above, so only a row that slipped past both the compiler and the wire
			// decoder lands here; `satisfies never` fails to compile the day a type has no arm, and the row is refused.
			return { ok: false, reason: msgSettings.unsupportedType(def.key, def.type satisfies never) };
	}
}

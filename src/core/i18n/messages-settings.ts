import { type Localized, localized } from "./lang.ts";

/** Renders one raw value as JSON for a message, capped at 40 characters so one bad value cannot flood a panel line. */
export function showValue(raw: unknown): string {
	const text = JSON.stringify(raw) ?? String(raw);
	return text.length > 40 ? `${text.slice(0, 39)}…` : text;
}

const quoted = (options: readonly string[]): string => options.map((option) => `"${option}"`).join(", ");

/** Every rejection the settings reader can produce, each in both panel languages with the offending values embedded. */
export const msgSettings = {
	invalidBoolean: (path: string, got: unknown): Localized =>
		localized(
			`"${path}" must be true or false; got ${showValue(got)}.`,
			`"${path}" 必须是 true 或 false；实际是 ${showValue(got)}。`,
		),
	invalidInteger: (path: string, min: number, max: number, got: unknown): Localized =>
		localized(
			`"${path}" must be a whole number from ${min} to ${max}; got ${showValue(got)}.`,
			`"${path}" 必须是 ${min} 到 ${max} 之间的整数；实际是 ${showValue(got)}。`,
		),
	invalidEnum: (path: string, options: readonly string[], got: unknown): Localized =>
		localized(
			`"${path}" must be one of ${quoted(options)}; got ${showValue(got)}.`,
			`"${path}" 必须是 ${quoted(options)} 之一；实际是 ${showValue(got)}。`,
		),
	invalidString: (path: string, got: unknown): Localized =>
		localized(`"${path}" must be text; got ${showValue(got)}.`, `"${path}" 必须是字符串；实际是 ${showValue(got)}。`),
	invalidFormat: (path: string, got: unknown): Localized =>
		localized(
			`"${path}" must look like provider/modelId; got ${showValue(got)}.`,
			`"${path}" 必须形如 provider/modelId；实际是 ${showValue(got)}。`,
		),
	unsupportedType: (path: string, type: string): Localized =>
		localized(
			`"${path}" is declared as "${type}", which no check covers.`,
			`"${path}" 声明的类型是 "${type}"，没有任何校验覆盖它。`,
		),
	expectedObject: (path: string, got: unknown): Localized =>
		localized(
			`"${path}" must be an object; got ${showValue(got)}.`,
			`"${path}" 必须是对象；实际是 ${showValue(got)}。`,
		),
	unparsableFile: (path: string, error: string): Localized =>
		localized(`"${path}" could not be read as JSON: ${error}`, `无法把 "${path}" 读作 JSON：${error}`),
};

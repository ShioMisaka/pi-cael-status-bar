import { type Lang, localized } from "../i18n/index.ts";
import {
	defineTable,
	oneOf,
	readScopeFiles,
	resolveTable,
	type SettingDef,
	type SettingsPaths,
	scopeLayers,
	settingsPaths,
} from "../settings/index.ts";

/** The one definition of cael.panel.language; the panel's table reuses it. The key stays literal so `ConfigOf` can nest it. */
export const LANGUAGE_DEF: SettingDef<Lang, "language"> = oneOf({
	key: "language",
	default: "en",
	options: ["en", "zh"],
	userOnly: true,
	label: localized("Language", "语言"),
	description: localized("Language of notifications and the panel.", "通知和面板的语言。"),
});

/** The panel's declaration as the resolver sees it; its config type comes out as `{ language: Lang }`. */
const PANEL_TABLE = defineTable({
	id: "panel",
	title: localized("Panel", "面板"),
	summary: localized("The language Cael speaks.", "Cael 使用的语言。"),
	settings: [LANGUAGE_DEF],
});

/**
 * The panel language, read from the user file only — an untrusted project must not choose the language
 * warnings speak (C5), so the project's file is never opened here. An absent, unparsable or unknown
 * value yields the default through the resolver itself; nothing is special-cased.
 */
export function panelLanguage(paths?: SettingsPaths): Lang {
	const files = readScopeFiles(paths ?? settingsPaths(process.cwd()), { trusted: false });
	return resolveTable(PANEL_TABLE, scopeLayers(PANEL_TABLE, files).layers).values.language;
}

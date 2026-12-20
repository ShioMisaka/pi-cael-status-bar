/** The panel languages Cael speaks. */
export type Lang = "en" | "zh";

/** UI text in the panel's languages. A plugin may bring one language only; `pickText` falls back to what is there. */
export interface Localized {
	readonly en?: string;
	readonly zh?: string;
}

/** Both panel languages in one literal; the tables are written with it. */
export function localized(en: string, zh: string): Localized {
	return { en, zh };
}

/** The asked language's text, falling back to the other language when only that one is present. */
export function pickText(text: Localized, lang: Lang): string {
	return text[lang] ?? (lang === "en" ? text.zh : text.en) ?? "";
}

import { type Localized, pickText } from "../i18n/index.ts";
import type { Issue } from "../settings/index.ts";
import { panelLanguage } from "./language.ts";

/** How loud a toast is; the same names pi's own `ui.notify` takes. */
export type Level = "info" | "warning" | "error";

/**
 * The least a context must offer to carry a toast; a real `ExtensionContext` satisfies it (its `ui`
 * has 27 members, so `Pick<ExtensionContext, "ui">` would not accept a test fake).
 */
export interface NotifyPort {
	readonly ui: { notify(message: string, type?: Level): void };
}

/** Shows one toast with the `cael: ` prefix, spoken in the panel language. */
export function notify(ctx: NotifyPort, level: Level, text: Localized): void {
	ctx.ui.notify(`cael: ${pickText(text, panelLanguage())}`, level);
}

/**
 * Reports a feature's issues as one warning toast, in the shape the old repository's notifyWarnings
 * set: the first three messages joined by ` · `, then ` · (+N more)` — and silence when there are no
 * issues, so a clean run never toasts.
 */
export function notifyIssues(ctx: NotifyPort, title: Localized, issues: readonly Issue[]): void {
	if (issues.length === 0) return;
	const lang = panelLanguage();
	const pick = (message: Localized): string => pickText(message, lang);
	const shown = issues
		.slice(0, 3)
		.map((issue) => pick(issue.message))
		.join(" · ");
	const more = issues.length > 3 ? ` · (+${issues.length - 3} more)` : "";
	ctx.ui.notify(`cael: ${pick(title)}: ${shown}${more}`, "warning");
}

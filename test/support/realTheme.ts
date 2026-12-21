import { fileURLToPath } from "node:url";
import type { Theme } from "@earendil-works/pi-coding-agent";

/** pi's real `Theme`, by path: the package's `exports` map does not expose its internals. */
export async function realTheme(name: "dark" | "light", mode: "truecolor" | "256color" = "truecolor"): Promise<Theme> {
	const dir = new URL(
		"../../node_modules/@earendil-works/pi-coding-agent/dist/modes/interactive/theme/",
		import.meta.url,
	);
	const { loadThemeFromPath } = (await import(new URL("theme.js", dir).href)) as {
		loadThemeFromPath(path: string, mode?: "truecolor" | "256color"): Theme;
	};
	// By file path, not by the URL's pathname: on Windows a pathname keeps its leading slash, and the drive
	// letter ends up doubled.
	return loadThemeFromPath(fileURLToPath(new URL(`${name}.json`, dir)), mode);
}

import { guardedEntry } from "./src/core/index.ts";
import { STATUS_BAR_TABLE } from "./src/status-bar/index.ts";
import { MIN_PI_VERSION, PLUGIN_VERSION } from "./src/version.ts";

// pi-cael-status-bar — three-row status bar with a ten-tier tps meter, a plugin of Cael.
// The default export is the guard around a dynamic import: a module that throws while evaluating is
// then the guard's to catch, because pi exits when an extension throws while loading (F3). Tests
// drive `statusBar` from `src/status-bar/index.ts` directly.
export default guardedEntry({
	id: "statusBar",
	kind: "plugin",
	title: STATUS_BAR_TABLE.title,
	version: PLUGIN_VERSION,
	minPi: MIN_PI_VERSION,
	table: STATUS_BAR_TABLE,
	start: async (pi) => (await import("./src/status-bar/index.ts")).statusBar(pi),
});

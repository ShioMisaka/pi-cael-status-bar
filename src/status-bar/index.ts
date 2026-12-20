// The status bar subsystem's one facade: everything outside `src/status-bar/` imports from here only
// (`test/boundaries.test.ts` enforces the door).

export { type CommandEnv, completions, type Parsed, parse, run } from "./command.ts";
export { createStatusBar, type StatusBarController } from "./controller.ts";
export { type StatusBarDeps, statusBar, statusBarFeature } from "./feature.ts";
export { msgStatusBar } from "./messages.ts";
export { DEFAULTS, STATUS_BAR_TABLE, type StatusBarConfig } from "./settings.ts";

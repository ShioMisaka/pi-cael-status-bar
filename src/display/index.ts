// Public facade for the display subsystem — everything outside `src/display/` imports from here only.

export {
	createDisplay,
	type DisplayController,
	type DisplayControllerDeps,
} from "./controller.ts";

import type { Look } from "../../src/display/describe.ts";
import type { RenderContext, RowState } from "../../src/display/renderer.ts";
import { plainBrush } from "../../src/theme.ts";
import { T } from "./theme.ts";

/** The default look: the mock theme, a dark terminal without hyperlinks, pi's usual harness directory. */
const LOOK: Look = {
	brush: plainBrush(T),
	appearance: "dark",
	hyperlinks: false,
	cwd: "/home/me/.pi",
	home: "/home/me",
};

/** A tool render context the way pi builds one for a running call: `o` overrides, `state` is shared between the two slots. */
function renderCtx(o: Partial<RenderContext> = {}, state: RowState = {} as RowState): RenderContext {
	return {
		args: {},
		toolCallId: "c1",
		invalidate: () => {},
		lastComponent: undefined,
		state,
		cwd: "/home/me/.pi",
		executionStarted: false,
		argsComplete: true,
		isPartial: true,
		expanded: false,
		showImages: true,
		isError: false,
		durationMs: undefined,
		outputPad: 1,
		keyText: () => "",
		keyHint: (_key, description) => description,
		...o,
	};
}

export { LOOK, renderCtx };

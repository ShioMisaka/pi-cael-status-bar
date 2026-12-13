import type { Look } from "../../src/display/describe.ts";
import { plainBrush } from "../../src/theme.ts";
import { T } from "./theme.ts";

/** The default look: the mock theme, a dark terminal without hyperlinks, pi's usual harness directory. */
export const LOOK: Look = {
	brush: plainBrush(T),
	appearance: "dark",
	hyperlinks: false,
	cwd: "/home/me/.pi",
	home: "/home/me",
};

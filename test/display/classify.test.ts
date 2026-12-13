import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILT_INS, familyOf, isBuiltin, toolIcon } from "../../src/display/classify.ts";

test("classify: the eight tools pi ships with are built in, and nothing else is", () => {
	assert.equal(BUILT_INS.length, 8);
	for (const name of BUILT_INS) assert.ok(isBuiltin(name), name);
	for (const other of ["Agent", "mcp__x__y", "Read", "read ", "tool_search", "codemode", ""])
		assert.equal(isBuiltin(other), false, other);
});

test("classify: reads, writes and commands", () => {
	assert.deepEqual(
		BUILT_INS.map((t) => familyOf(t)),
		["read", "command", "command", "write", "write", "read", "read", "read"],
	);
});

test("classify: one Nerd Font glyph per tool under nerd icons, nothing under ascii", () => {
	assert.deepEqual(
		BUILT_INS.map((t) => toolIcon(t, "nerd")),
		["\u{F15C}", "\u{F120}", "\u{F054}", "\u{F044}", "\u{F0C7}", "\u{F002}", "\u{F115}", "\u{F114}"],
	);
	assert.ok(BUILT_INS.every((t) => toolIcon(t, "ascii") === ""));
});

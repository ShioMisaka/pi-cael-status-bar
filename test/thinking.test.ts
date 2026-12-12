import assert from "node:assert/strict";
import { test } from "node:test";
import { plainBrush } from "../src/theme.ts";
import { lowestThinkingLevel, type ReasoningCapable, rainbow, topThinkingLevel } from "../src/thinking.ts";
import { mockTheme, plain, T } from "./support/theme.ts";

test("topThinkingLevel: mirrors pi's getSupportedThinkingLevels", () => {
	const base: ReasoningCapable = { reasoning: true };
	assert.equal(topThinkingLevel(undefined), undefined);
	assert.equal(topThinkingLevel({ reasoning: false, thinkingLevelMap: { max: "max" } }), undefined);
	// xhigh and max need an explicit mapping; a null opts a level out without hiding the ones above it.
	assert.equal(topThinkingLevel(base), "high");
	assert.equal(topThinkingLevel({ ...base, thinkingLevelMap: { xhigh: "x", max: "m" } }), "max");
	assert.equal(topThinkingLevel({ ...base, thinkingLevelMap: { high: null } }), "medium");
	assert.equal(topThinkingLevel({ ...base, thinkingLevelMap: { high: null, max: "m" } }), "max");
	assert.equal(
		topThinkingLevel({ ...base, thinkingLevelMap: { minimal: null, low: null, medium: null, high: null } }),
		"off",
	);
});

test("lowestThinkingLevel: mirrors pi's getSupportedThinkingLevels from the bottom", () => {
	const base: ReasoningCapable = { reasoning: true };
	assert.equal(lowestThinkingLevel(undefined), undefined);
	assert.equal(lowestThinkingLevel({ reasoning: false, thinkingLevelMap: { low: "l" } }), undefined);
	// xhigh and max need an explicit mapping, so a reasoning model with no mappings starts at "off".
	assert.equal(lowestThinkingLevel(base), "off");
	assert.equal(lowestThinkingLevel({ ...base, thinkingLevelMap: { off: null } }), "minimal");
	assert.equal(lowestThinkingLevel({ ...base, thinkingLevelMap: { off: null, minimal: null } }), "low");
	assert.equal(
		lowestThinkingLevel({
			...base,
			thinkingLevelMap: { off: null, minimal: null, low: null, medium: null, high: null },
		}),
		undefined,
	);
});

test("rainbow: each character takes the nearest of seven stops, so a short label shows distinct hues", () => {
	// ( m a x ) sample stops 0, 2, 3, 5, 6 of #c084fc #f472b6 #fb923c #facc15 #4ade80 #22d3ee #60a5fa.
	const hues = (ap: "dark" | "light", mode: "truecolor" | "256color" = "truecolor"): string[] =>
		[
			...rainbow("(max)", mockTheme(ap, mode), plainBrush(mockTheme(ap, mode)).color).matchAll(
				/\x1b\[38;(?:2;(\d+;\d+;\d+)|5;(\d+))m/g,
			),
		].map((m) => m[1] ?? `5;${m[2]}`);
	assert.deepEqual(hues("dark"), ["192;132;252", "251;146;60", "250;204;21", "34;211;238", "96;165;250"]);
	assert.deepEqual(hues("light"), ["124;58;237", "234;88;12", "202;138;4", "8;145;178", "37;99;235"]);
	// Seven characters take all seven stops in order, and each closes its own colour.
	const seven = rainbow("1234567", T, plainBrush(T).color);
	assert.deepEqual(
		[...seven.matchAll(/\x1b\[38;2;(\d+;\d+;\d+)m/g)].map((m) => m[1]),
		["192;132;252", "244;114;182", "251;146;60", "250;204;21", "74;222;128", "34;211;238", "96;165;250"],
	);
	assert.equal(seven.split("\x1b[39m").length - 1, 7);
	assert.equal(rainbow("", T, plainBrush(T).color), "");
	assert.equal(
		plain(rainbow("(max)", mockTheme("dark", "256color"), plainBrush(mockTheme("dark", "256color")).color)),
		"(max)",
	);
	assert.equal(hues("dark", "256color").length, 5);
});

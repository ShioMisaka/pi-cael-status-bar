import assert from "node:assert/strict";
import { test } from "node:test";
import { bar, cleanName, fmtDuration, fmtTokens, ICONS, statusRule } from "../src/text.ts";
import { MODEL } from "./support/theme.ts";

test("fmtDuration: seconds with one decimal under 10s, then integer units", () => {
	assert.equal(fmtDuration(4200), "4.2s");
	assert.equal(fmtDuration(42_000), "42s");
	assert.equal(fmtDuration(204_000), "3m 24s");
	assert.equal(fmtDuration(2 * 3_600_000 + 32 * 60_000), "2h 32m");
	assert.equal(fmtDuration(27 * 3_600_000), "1d 3h");
	assert.equal(fmtDuration(-5), "0.0s");
	// Upper boundaries of each unit bucket.
	assert.equal(fmtDuration(59_999), "59s");
	assert.equal(fmtDuration(3_599_999), "59m 59s");
	assert.equal(fmtDuration(86_399_999), "23h 59m");
	assert.equal(fmtDuration(86_400_000), "1d 0h");
});

test("fmtTokens: matches pi's built-in formatTokens", () => {
	assert.deepEqual([999, 1234, 45_600, 3_900_000, 12_000_000].map(fmtTokens), ["999", "1.2k", "46k", "3.9M", "12M"]);
});

test("bar: rounds the filled cell count, clamps, keeps one cell for any non-zero fill, and has an ascii variant", () => {
	assert.equal(bar(0.138, 10, "nerd"), "█░░░░░░░░░");
	assert.equal(bar(0.03, 10, "nerd"), "█░░░░░░░░░");
	assert.equal(bar(0.6, 5, "ascii"), "###--");
	assert.equal(bar(1.5, 3, "nerd"), "███");
	assert.equal(bar(-1, 3, "nerd"), "░░░");
	assert.equal(bar(0, 3, "nerd"), "░░░");
	assert.equal(bar(0.95, 10, "nerd"), "██████████");
});

test("ICONS: every nerd glyph is one pinned Nerd Font v3 code point; both sets share keys", () => {
	const ranges = /^[\uE0A0-\uE0D7\uE700-\uE810\uEA60-\uEC7F\uF000-\uF2E0\u{F0001}-\u{F1AF0}\u{F400}-\u{F533}]$/u;
	for (const [use, g] of Object.entries(ICONS.nerd))
		assert.ok(ranges.test(g), `${use}: U+${g.codePointAt(0)!.toString(16).toUpperCase()} is outside Nerd Font v3`);
	assert.deepEqual(Object.keys(ICONS.nerd).sort(), Object.keys(ICONS.ascii).sort());
	// oct-cpu · md-database · md-folder · dev-git_branch · md-tools · fa-users · md-pulse · md-clock · md-sigma
	assert.deepEqual(ICONS.nerd, {
		model: "\u{F4BC}",
		ctx: "\u{F01BC}",
		dir: "\u{F024B}",
		git: "\uE725",
		tools: "\u{F1064}",
		agents: "\u{F0C0}",
		run: "\u{F0430}",
		up: "\u{F0954}",
		toolCount: "\u{F1064}",
		tok: "\u{F04A0}",
	});
	assert.deepEqual(ICONS.ascii, {
		model: "",
		ctx: "ctx",
		dir: "",
		git: "git:",
		tools: "",
		agents: "",
		run: "",
		up: "up",
		toolCount: "tools",
		tok: "tok",
	});
});

test("cleanName: strips control and format characters (bidi overrides, zero-width) and nothing else", () => {
	assert.equal(cleanName("web\u202Esearch\u200B\nok\u{F4BC} 宽度"), `websearchok${MODEL} 宽度`);
});

test("bar: a zero-width bar is empty rather than a RangeError", () => {
	assert.equal(bar(0.5, 0, "nerd"), "");
	assert.equal(bar(0.5, 1, "nerd"), "█");
});

test("statusRule: a status set into a rule from edge to edge, the way pi sets its working status into the editor's top border", () => {
	const status = "⠋ Enhancing prompt… 1.2s (Alt+E to cancel)";
	assert.equal(statusRule(100, status, String), `── ${status} ${"─".repeat(100 - status.length - 4)}`);
	// Four columns belong to the lead-in and the gap: one more than that leaves the rule a single dash.
	assert.equal(statusRule(status.length + 5, status, String), `── ${status} ─`);
});

test("statusRule: a narrow terminal cuts the message and keeps the rule; under eight columns only the rule is left", () => {
	const status = "⠋ Enhancing prompt… 1.2s (Alt+E to cancel)";
	assert.equal(statusRule(status.length + 4, status, String), `── ${status.slice(0, -1)} ─`);
	assert.equal(statusRule(12, status, String), "── ⠋ Enhan ─");
	// A wide character is never split, and never spills past the budget.
	assert.equal(statusRule(12, "⠋ 中文中文中文", String), "── ⠋ 中文 ──");
	assert.equal(statusRule(7, status, String), "───────");
	assert.equal(statusRule(0, status, String), "");
});

test("statusRule: the rule and the status take one coat of paint", () => {
	const coats: string[] = [];
	const line = `── ⠋ x ${"─".repeat(13)}`;
	assert.equal(
		statusRule(20, "⠋ x", (text) => {
			coats.push(text);
			return `[${text}]`;
		}),
		`[${line}]`,
	);
	assert.deepEqual(coats, [line]);
});

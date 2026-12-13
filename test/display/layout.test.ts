import assert from "node:assert/strict";
import { test } from "node:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";
import { durationText, frameAt, type HeaderInput, headerLine, noteLine, SPIN } from "../../src/display/layout.ts";
import { plainBrush } from "../../src/theme.ts";
import { LOOK } from "../support/display.ts";
import { FILE, paint, plain, T } from "../support/theme.ts";

const base = (o: Partial<HeaderInput>): HeaderInput => ({
	mark: "ok",
	now: 0,
	tool: "read",
	icons: "nerd",
	summary: paint("accent", "src/config.ts"),
	metrics: [],
	elapsedMs: undefined,
	durationMs: undefined,
	pad: 1,
	...o,
});
const summary = `${paint("accent", "src/config.ts")}${paint("warning", ":10-40")}`;
const head = ` ✓ ${FILE} read  src/config.ts:10-40 `; // 31 cells: the row's left part up to and including its trailing space

test("frameAt: the braille frame follows the clock, 200 ms each, wrapping at ten", () => {
	assert.equal(SPIN.length, 10);
	assert.deepEqual([0, 199, 200, 450, 1999, 2000].map(frameAt), ["⠋", "⠋", "⠙", "⠹", "⠏", "⠋"]);
});

test("durationText: whole milliseconds under a second, the footer's format from one second up, never negative or NaN", () => {
	assert.deepEqual([30, 999, 1000, 3100].map(durationText), ["30ms", "999ms", "1.0s", "3.1s"]);
	assert.equal(durationText(Number.NaN), "0ms");
	assert.equal(durationText(-5), "0ms");
});

test("headerLine: mark, icon, padded name and summary on the left; metrics and duration right-aligned", () => {
	const line = headerLine(base({ summary, metrics: [paint("dim", "212 lines")], durationMs: 30 }), LOOK, 80);
	assert.equal(plain(line), `${head}${" ".repeat(80 - 31 - 16)}212 lines · 30ms`);
	assert.ok(
		line.includes(
			` ${paint("success", "✓")} ${paint("mdLink", FILE)} ${T.bold(paint("mdLink", "read "))} ${paint("accent", "src/config.ts")}${paint("warning", ":10-40")}`,
		),
	);
	assert.ok(line.includes(`${paint("dim", "212 lines")}${paint("dim", " · ")}${paint("dim", "30ms")}`));
});

test("headerLine: a running row shows the clock's frame and its elapsed time in the duration's place", () => {
	const line = headerLine(base({ mark: "running", now: 450, elapsedMs: 3000, summary: "" }), LOOK, 40);
	assert.equal(plain(line), ` ⠹ ${FILE} read  ${" ".repeat(40 - 11 - 4)}3.0s`);
	assert.ok(line.includes(`${paint("accent", "⠹")} `));
	const quick = headerLine(base({ mark: "running", now: 450, elapsedMs: 400, summary: "" }), LOOK, 40);
	assert.equal(plain(quick), ` ⠹ ${FILE} read  ${" ".repeat(40 - 11 - 5)}400ms`);
	assert.ok(quick.includes(paint("dim", "400ms")));
	assert.equal(headerLine(base({ mark: "fail" }), LOOK, 80).includes(paint("error", "✗")), true);
});

test("headerLine: ascii icons drop the glyph and keep the family colour on the name; longer names are not padded", () => {
	const ascii = headerLine(base({ icons: "ascii" }), LOOK, 80);
	assert.ok(plain(ascii).startsWith(" ✓ read  src/config.ts"));
	assert.ok(ascii.includes(T.bold(paint("mdLink", "read "))));
	assert.ok(plain(headerLine(base({ tool: "powershell" }), LOOK, 80)).includes("powershell src"));
});

test("headerLine: narrows by dropping the duration, then the metrics, then cutting the summary — never wider than asked", () => {
	const h = base({ summary, metrics: [paint("dim", "212 lines")], durationMs: 30 });
	assert.equal(plain(headerLine(h, LOOK, 48)), `${head} 212 lines · 30ms`);
	assert.equal(plain(headerLine(h, LOOK, 41)), `${head} 212 lines`);
	assert.equal(plain(headerLine(h, LOOK, 40)), head);
	assert.equal(plain(headerLine(h, LOOK, 20)), ` ✓ ${FILE} read  src/conf…`);
	for (const width of [0, 1, 5, 12, 20, 40, 80])
		assert.ok(visibleWidth(headerLine(h, LOOK, width)) <= width, String(width));
});

test("headerLine: wide characters count as two cells", () => {
	const line = headerLine(base({ summary: paint("accent", "文档/配置.md") }), LOOK, 12);
	assert.ok(visibleWidth(line) <= 12);
	assert.ok(plain(line).endsWith("…"));
});

test("headerLine: a theme that lacks a token colours the name muted instead of failing the row", () => {
	const stingy = {
		...T,
		fg: (tok: string, s: string) => {
			// muted stays allowed: it is the token safeFg itself paints the fallback with, so a theme that
			// refused muted could not render any fallback at all and the row could not be checked.
			if (!["accent", "dim", "success", "muted"].includes(tok)) throw new Error("Unknown theme color");
			return T.fg(tok as never, s);
		},
	} as unknown as Theme;
	assert.ok(
		headerLine(base({}), { ...LOOK, brush: plainBrush(stingy) }, 80).includes(T.bold(paint("muted", "read "))),
	);
});

test("noteLine: indented under the summary and cut to the width; nothing when there is no room", () => {
	assert.equal(plain(noteLine(base({}), paint("error", "boom"), 80)), `${" ".repeat(11)}boom`);
	assert.equal(
		noteLine(base({ icons: "ascii" }), paint("error", "boom"), 80),
		`${" ".repeat(9)}${paint("error", "boom")}`,
	);
	assert.equal(plain(noteLine(base({}), paint("error", "x".repeat(100)), 20)), `${" ".repeat(11)}${"x".repeat(8)}…`);
	assert.equal(noteLine(base({}), paint("error", "boom"), 11), "");
});

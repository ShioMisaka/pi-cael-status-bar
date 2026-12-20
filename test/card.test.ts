import assert from "node:assert/strict";
import { test } from "node:test";
import { type Component, visibleWidth } from "@earendil-works/pi-tui";
import { PrismCard } from "../src/card.ts";
import { DEFAULTS } from "../src/status-bar/index.ts";
import { plain, T } from "./support/theme.ts";

test("PrismCard: fixed-width framed card with config summary, ten tier rows, stats line; any key closes", () => {
	let closed = false;
	const card = new PrismCard(DEFAULTS, T, "last 96 · μ 94 · p95 115", () => {
		closed = true;
	});
	// Compile-time contract: pi's `ctx.ui.custom` factory must return a `Component` (render + invalidate).
	const asComponent: Component = card;
	assert.equal(asComponent, card);
	const lines = card.render(80);
	assert.equal(lines.length, 23);
	assert.equal(card.width, 46);
	assert.ok(lines.every((l) => visibleWidth(l) === card.width));
	const text = lines.map(plain);
	assert.ok(text[1]!.includes("status bar"));
	assert.ok(lines[10]!.includes("\x1b[38;2;255;107;87m██\x1b[39m"), "tier swatch carries its real tier color");
	assert.ok(text[3]!.includes("enabled on") && text[3]!.includes("icons nerd · blocks"));
	assert.ok(text[4]!.includes("warn 50 · danger 80 · bar 10"));
	assert.ok(text[7]!.includes("sparkline 12 · stats both"));
	assert.ok(text[9]!.includes("Speed tiers"));
	assert.ok(text[10]!.includes("Slow") && text[10]!.includes("0–39"));
	assert.ok(text[19]!.includes("Ultra") && text[19]!.includes("≥ 2000") && text[19]!.includes("✦"));
	assert.ok(text[20]!.includes("last 96 · μ 94 · p95 115"));
	assert.ok(text[21]!.includes("any key"));
	card.handleInput("x");
	assert.ok(closed);
	assert.equal(card.focused, false);
});

test("PrismCard: a value longer than the frame is truncated with an ellipsis instead of breaking the border", () => {
	const card = new PrismCard(
		{ ...DEFAULTS, context: { ...DEFAULTS.context, barWidth: 20 } },
		T,
		"x".repeat(80),
		() => {},
	);
	const lines = card.render(80);
	assert.ok(lines.every((l) => visibleWidth(l) === card.width));
	assert.ok(plain(lines[20]!).includes("…"));
});

test("PrismCard: widths below a two-column frame emit nothing wider than asked", () => {
	const card = new PrismCard(DEFAULTS, T, "no samples yet", () => {});
	for (const width of [0, 1]) {
		const lines = card.render(width);
		assert.ok(
			lines.every((l) => visibleWidth(l) <= width),
			`${width} columns: no line overflows`,
		);
	}
});

test("PrismCard: tier swatches keep the Slow sample at 20 and follow each tier's own boundary", () => {
	const text = new PrismCard(DEFAULTS, T, "no samples yet", () => {}).render(80).map(plain);
	assert.match(text[10]!, / 20\s*│$/u);
	assert.match(text[11]!, / 40\s*│$/u);
	assert.match(text[19]!, / 2000✦\s*│$/u);
});

test("PrismCard: honours the width pi hands it — a terminal narrower than 46 columns keeps its frame", () => {
	const card = new PrismCard(DEFAULTS, T, "last 96 · μ 94 · p95 115", () => {});
	for (const width of [2, 12, 30, 46, 80]) {
		const lines = card.render(width);
		const expected = Math.min(46, width);
		assert.ok(
			lines.every((l) => visibleWidth(l) === expected),
			`${width} columns: every line is ${expected} wide`,
		);
		const text = lines.map(plain);
		assert.ok(
			text.every((l) => /[│╮╯]$/u.test(l)),
			`${width} columns: the right border survives`,
		);
	}
	assert.ok(
		card.render(30).map(plain)[4]!.includes("…"),
		"a value that no longer fits is ellipsised inside the frame",
	);
});

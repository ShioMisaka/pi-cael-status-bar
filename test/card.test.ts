import assert from "node:assert/strict";
import { test } from "node:test";
import { type Component, visibleWidth } from "@earendil-works/pi-tui";
import { PrismCard } from "../src/card.ts";
import { DEFAULTS } from "../src/config.ts";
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
	assert.equal(lines.length, 24);
	assert.equal(card.width, 46);
	assert.ok(lines.every((l) => visibleWidth(l) === card.width));
	const text = lines.map(plain);
	assert.ok(text[1]!.includes("prism"));
	assert.ok(lines[11]!.includes("\x1b[38;2;255;107;87m██\x1b[39m"), "tier swatch carries its real tier color");
	assert.ok(text[3]!.includes("enabled on") && text[3]!.includes("icons nerd · blocks"));
	assert.ok(text[4]!.includes("warn 50 · danger 80 · bar 10"));
	assert.ok(text[7]!.includes("sparkline 12 · stats both"));
	assert.ok(text[8]!.includes("attn") && text[8]!.includes("on · sound 100% · title on"));
	assert.ok(text[10]!.includes("Speed tiers"));
	assert.ok(text[11]!.includes("Slow") && text[11]!.includes("0–39"));
	assert.ok(text[20]!.includes("Ultra") && text[20]!.includes("≥ 2000") && text[20]!.includes("✦"));
	assert.ok(text[21]!.includes("last 96 · μ 94 · p95 115"));
	assert.ok(text[22]!.includes("any key"));
	card.handleInput("x");
	assert.ok(closed);
	assert.equal(card.focused, false);
});

test("PrismCard: attention row reflects off, sound off and muted states", () => {
	const rowOf = (attention: typeof DEFAULTS.attention) =>
		plain(new PrismCard({ ...DEFAULTS, attention }, T, "no samples yet", () => {}).render(80)[8]!);
	assert.ok(rowOf({ enabled: false, sound: true, volume: 100, title: true }).includes("attn    off"));
	assert.ok(rowOf({ enabled: true, sound: false, volume: 80, title: true }).includes("on · sound off · title on"));
	assert.ok(rowOf({ enabled: true, sound: true, volume: 0, title: false }).includes("on · sound muted · title off"));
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
	assert.ok(plain(lines[21]!).includes("…"));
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

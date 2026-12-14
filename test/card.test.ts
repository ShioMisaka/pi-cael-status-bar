import assert from "node:assert/strict";
import { test } from "node:test";
import { type Component, visibleWidth } from "@earendil-works/pi-tui";
import { PrismCard } from "../src/card.ts";
import { DEFAULTS, loadConfig } from "../src/config.ts";
import { paint, plain, T } from "./support/theme.ts";

test("PrismCard: fixed-width framed card with config summary, ten tier rows, stats line; any key closes", () => {
	let closed = false;
	const card = new PrismCard(DEFAULTS, T, "last 96 · μ 94 · p95 115", () => {
		closed = true;
	});
	// Compile-time contract: pi's `ctx.ui.custom` factory must return a `Component` (render + invalidate).
	const asComponent: Component = card;
	assert.equal(asComponent, card);
	const lines = card.render(80);
	assert.equal(lines.length, 26);
	assert.equal(card.width, 46);
	assert.ok(lines.every((l) => visibleWidth(l) === card.width));
	const text = lines.map(plain);
	assert.ok(text[1]!.includes("prism"));
	assert.ok(lines[13]!.includes("\x1b[38;2;255;107;87m██\x1b[39m"), "tier swatch carries its real tier color");
	assert.ok(text[3]!.includes("enabled on") && text[3]!.includes("icons nerd · blocks"));
	assert.ok(text[4]!.includes("warn 50 · danger 80 · bar 10"));
	assert.ok(text[7]!.includes("sparkline 12 · stats both"));
	assert.ok(text[8]!.includes("attn") && text[8]!.includes("on · sound 100% · title on"));
	assert.ok(text[9]!.includes("enhance on · current · lowest · ctx 3/8000"));
	assert.ok(text[10]!.includes("tools compact · thinking on"));
	assert.ok(text[12]!.includes("Speed tiers"));
	assert.ok(text[13]!.includes("Slow") && text[13]!.includes("0–39"));
	assert.ok(text[22]!.includes("Ultra") && text[22]!.includes("≥ 2000") && text[22]!.includes("✦"));
	assert.ok(text[23]!.includes("last 96 · μ 94 · p95 115"));
	assert.ok(text[24]!.includes("any key"));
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

test("PrismCard: enhance row reflects off, a configured model and context off", () => {
	const rowOf = (enhance: typeof DEFAULTS.enhance) =>
		plain(new PrismCard({ ...DEFAULTS, enhance }, T, "no samples yet", () => {}).render(80)[9]!);
	assert.ok(rowOf({ ...DEFAULTS.enhance, enabled: false }).includes("enhance off"));
	// Whitespace-only enhance.model loaded through loadConfig normalizes to unset and renders as "current".
	assert.ok(
		plain(
			new PrismCard(loadConfig({ enhance: { model: "   " } }).cfg, T, "no samples yet", () => {}).render(80)[9]!,
		).includes("on · current · lowest"),
	);
	// `zai/glm-4.6` makes the value exactly 35 columns — all the room the frame leaves a row — so the string survives untruncated.
	assert.ok(
		rowOf({
			...DEFAULTS.enhance,
			model: "zai/glm-4.6",
			context: { ...DEFAULTS.enhance.context, enabled: false },
		}).includes("on · zai/glm-4.6 · lowest · ctx off"),
	);
	// A longer model ref is truncated with an ellipsis instead of breaking the 46-column frame.
	const lines = new PrismCard(
		{
			...DEFAULTS,
			enhance: {
				...DEFAULTS.enhance,
				model: "zai/glm-5.3-air",
				context: { ...DEFAULTS.enhance.context, enabled: false },
			},
		},
		T,
		"no samples yet",
		() => {},
	).render(80);
	assert.ok(plain(lines[9]!).includes("…"));
	assert.ok(lines.every((l) => visibleWidth(l) === 46));
});

test("PrismCard: display row reflects off settings", () => {
	const cfg = loadConfig({ display: { tools: "off", thinking: false } }).cfg;
	const lines = new PrismCard(cfg, T, "no samples yet", () => {}).render(80);
	assert.ok(plain(lines[10]!).includes("tools off · thinking off"));
	// The `tools ` prefix pins the position, distinct from the thinking `off` the same row also paints in the error colour.
	assert.ok(lines[10]!.includes(`tools ${paint("error", "off")}`));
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
	assert.ok(plain(lines[23]!).includes("…"));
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
	assert.match(text[13]!, / 20\s*│$/u);
	assert.match(text[14]!, / 40\s*│$/u);
	assert.match(text[22]!, / 2000✦\s*│$/u);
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

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { backgroundAnsi, parseColor, visibleWidth } from "@earendil-works/pi-tui";
import { tonal } from "../../src/core/index.ts";
import { TIERS, type TpsMeterOptions, type TpsView, tpsMeter } from "../../src/tps/index.ts";
import { cellsOf } from "../support/cells.ts";
import { realTheme } from "../support/realTheme.ts";
import { ARROW, ARROW_L, mockTheme, plain, T } from "../support/theme.ts";

const VIEW: TpsView = { streaming: false, live: null, spark: [40, 42, 45], mu: 94, p95: 115 };
const FULL: TpsMeterOptions = { bars: 5, stats: ["mu", "p95"], head: true, block: false, numWidth: 3 };
const text = (v: TpsView, o: TpsMeterOptions, theme: Theme = T, spin = 0): string =>
	plain(tpsMeter(v, o, theme, spin)!.text);

test("tpsMeter: the three densities", () => {
	assert.equal(text(VIEW, FULL), "⣿ ··▁▄█  45 tps · μ  94 · p95 115");
	assert.equal(text(VIEW, { ...FULL, stats: [] }), "⣿ ··▁▄█  45 tps");
	assert.equal(text(VIEW, { ...FULL, bars: 0, stats: [] }), "⣿  45 tps");
});

test("tpsMeter: streaming — the spinner by `spin`, the live bar and the live number; `--` before the first delta", () => {
	const s = { ...VIEW, streaming: true, live: 60 };
	assert.equal(text(s, FULL, T, 3), "⠸ ·▁▄██  60 tps · μ  94 · p95 115");
	assert.equal(text({ ...s, live: null }, FULL, T, 9), "⠏ ·▁▄█▁  -- tps · μ  94 · p95 115");
});

test("tpsMeter: no samples yet — stats are dim dashes, never a red 0.0; hidden when idle", () => {
	const first = { streaming: true, live: null, spark: [], mu: 0, p95: 0 };
	assert.equal(text(first, FULL), "⠋ ····▁  -- tps · μ  -- · p95  --");
	// The padding belongs to the number piece (spec §7.2): `--`.padStart(3) is painted dim as a whole.
	assert.ok(tpsMeter(first, FULL, T)!.text.includes("\x1b[38;5;8m --\x1b[39m"));
	assert.equal(tpsMeter({ ...first, streaming: false }, FULL, T), undefined);
});

test("tpsMeter: options — stats order and subset, head off, numWidth 0 and 4", () => {
	assert.equal(text(VIEW, { ...FULL, stats: ["p95", "mu"] }), "⣿ ··▁▄█  45 tps · p95 115 · μ  94");
	assert.equal(text(VIEW, { ...FULL, stats: ["p95"] }), "⣿ ··▁▄█  45 tps · p95 115");
	assert.equal(text(VIEW, { ...FULL, head: false }), "··▁▄█  45 tps · μ  94 · p95 115");
	assert.equal(text(VIEW, { ...FULL, numWidth: 0 }), "⣿ ··▁▄█ 45 tps · μ 94 · p95 115");
	assert.equal(text(VIEW, { ...FULL, numWidth: 4 }), "⣿ ··▁▄█   45 tps · μ   94 · p95  115");
	assert.equal(
		text(VIEW, { ...FULL, bars: 2 }),
		"⣿ ▁█  45 tps · μ  94 · p95 115",
		"bars under the history show the newest ones",
	);
	assert.equal(
		text(VIEW, { ...FULL, bars: 7 }),
		"⣿ ····▁▄█  45 tps · μ  94 · p95 115",
		"bars beyond the history are dim dots, not an error",
	);
});

test("tpsMeter: the subagent shape — no head, no block, bare numbers", () => {
	assert.equal(
		text({ ...VIEW, spark: [40, 42, 45, 61] }, { bars: 4, stats: [], head: false, block: false, numWidth: 0 }),
		"▁▂▃█ 61 tps",
	);
});

test("tpsMeter block: a left cap, padding, one flat tier tint, every cell covered — and no closing cap", () => {
	const r = tpsMeter(VIEW, { ...FULL, block: true }, T)!;
	assert.ok(r.bg, "the block names its background");
	const k = backgroundAnsi(r.bg!, "truecolor").slice("\x1b[48;".length, -1);
	assert.equal(plain(r.text), `${ARROW_L} ⣿ ··▁▄█  45 tps · μ  94 · p95 115 `);
	assert.equal(r.w, visibleWidth(r.text));
	const cells = cellsOf(r.text);
	// Opens with a cap in the block's colour on the terminal; ends on its padding, so it sits flush against the right edge.
	assert.deepEqual([cells[0]!.ch, cells[0]!.fg, cells[0]!.bg], [ARROW_L, k, null]);
	assert.deepEqual([cells.at(-1)!.ch, cells.at(-1)!.bg], [" ", k]);
	assert.ok(!cells.some((c) => c.ch === ARROW), "no closing cap");
	assert.ok(
		cells.slice(1).every((c) => c.bg === k),
		"text, dots, spaces and padding all sit on the block",
	);
	assert.ok(!r.text.includes("\x1b[0m"));
	// 45 tps is Moderate: the tint is Moderate's hue through the row-1 recipe.
	assert.deepEqual(r.bg, tonal(parseColor(TIERS[1]!.dark), T.colors.toolPendingBg, 0.035));
	const light = tpsMeter(VIEW, { ...FULL, block: true }, mockTheme("light"))!;
	assert.deepEqual(light.bg, tonal(parseColor(TIERS[1]!.light), mockTheme("light").colors.toolPendingBg, -0.035));
	assert.ok(tpsMeter(VIEW, { ...FULL, block: true }, mockTheme("dark", "256color"))!.text.includes("\x1b[48;5;"));
});

test("tpsMeter block: the tint follows the last completed sample and never the live bar; accent until the first sample lands", () => {
	const idle = tpsMeter(VIEW, { ...FULL, block: true }, T)!.bg;
	const streaming = tpsMeter({ ...VIEW, streaming: true, live: 400 }, { ...FULL, block: true }, T)!.bg;
	assert.deepEqual(streaming, idle, "a Rapid live rate does not repaint a Moderate block");
	const accent = tonal(T.colors.accent!, T.colors.toolPendingBg!, 0.035);
	assert.deepEqual(
		tpsMeter({ streaming: true, live: 400, spark: [], mu: 0, p95: 0 }, { ...FULL, block: true }, T)!.bg,
		accent,
	);
	assert.deepEqual(
		tpsMeter({ ...VIEW, spark: [40, 42, 120] }, { ...FULL, block: true }, T)!.bg,
		tonal(parseColor(TIERS[2]!.dark), T.colors.toolPendingBg, 0.035),
		"120 tps is Smooth",
	);
});

test("tpsMeter block: a theme without the surface colour renders plain even when asked for a block", () => {
	const r = tpsMeter(VIEW, { ...FULL, block: true }, { ...T, colors: {} } as Theme)!;
	assert.equal(r.bg, undefined);
	assert.equal(plain(r.text), "⣿ ··▁▄█  45 tps · μ  94 · p95 115");
});

test("tpsMeter block: under pi's real dark theme every cell of the block carries the background", async () => {
	const r = tpsMeter(VIEW, { ...FULL, block: true }, await realTheme("dark"))!;
	const cells = cellsOf(r.text);
	assert.equal(cells[0]!.ch, ARROW_L);
	assert.equal(cells.at(-1)!.ch, " ");
	assert.ok(cells.slice(1).every((c) => c.bg !== null));
	assert.ok(!r.text.includes("\x1b[0m"));
});

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Theme } from "@earendil-works/pi-coding-agent";
import { backgroundAnsi, rgbColor, visibleWidth } from "@earendil-works/pi-tui";
import { type Config, DEFAULTS } from "../../src/config.ts";
import type { GitStatus } from "../../src/git.ts";
import { gitStatusText, row1 } from "../../src/rows/row1.ts";
import { fit, renderRows, type Seg } from "../../src/segments.ts";
import { plainBrush } from "../../src/theme.ts";
import { rainbow, type ThinkingLevel } from "../../src/thinking.ts";
import type { TpsView } from "../../src/tps/index.ts";
import { blocksOf, cellsOf, coveredCells } from "../support/cells.ts";
import { PLAIN, row1In, row1Row, row1Segs, row1Text, w1 } from "../support/fixtures.ts";
import { ARROW, ARROW_L, CTX, DIR, GIT, MODEL, mockTheme, paint, plain, T } from "../support/theme.ts";

test("row1: full render, unknown context, home dir, detached HEAD, no thinking, ascii", () => {
	const r = row1Segs();
	assert.equal(row1Text(), `${MODEL}  GLM-5.4(high) ${CTX} █░░░░░░░░░ 13.8% ${DIR} .pi ${GIT} main`);
	assert.equal(
		row1Text({ ...row1In, pct: null }),
		`${MODEL}  GLM-5.4(high) ${CTX} ────────── ? ${DIR} .pi ${GIT} main`,
	);
	assert.equal(
		row1Text({ ...row1In, pct: 91.2, cwd: "/home/me", branch: "detached" }),
		`${MODEL}  GLM-5.4(high) ${CTX} █████████░ 91.2% ${DIR} ~ ⚠ detached`,
	);
	assert.equal(
		row1Text({ ...row1In, thinking: undefined, branch: null }),
		`${MODEL}  GLM-5.4 ${CTX} █░░░░░░░░░ 13.8% ${DIR} .pi`,
	);
	assert.equal(row1Text(row1In, { ...PLAIN, icons: "ascii" }), "GLM-5.4(high) ctx #--------- 13.8% .pi git: main");
	// The branch carries its icon and nothing else: no leading-space hack.
	assert.equal(plain(r[3]!.text), `${GIT} main`);
	assert.equal(r[3]!.w, 6);
	assert.equal(row1Row().tail, undefined);
	// A filesystem root has no basename; show the root path instead of an empty directory segment.
	assert.equal(
		row1Text({ ...row1In, cwd: "/" }),
		`${MODEL}  GLM-5.4(high) ${CTX} █░░░░░░░░░ 13.8% ${DIR} / ${GIT} main`,
	);
});

test("row1: context colors follow thresholds; a non-top thinking level uses the theme's own colorizer", () => {
	const warn = fit(row1Segs({ ...row1In, pct: 60 }), 999, " ");
	assert.ok(warn.includes(`${paint("warning", "██████░░░░ ")}${paint("warning", "60.0%")}`));
	assert.ok(row1Segs({ ...row1In, pct: 85 })[1]!.text.includes(paint("error", "█████████░ ")));
	assert.ok(row1Segs()[0]!.text.includes(paint("thinkingHigh", "(high)")));
	// Even the level named `max` stays in theme colors when it is not this model's top level.
	assert.ok(row1Segs({ ...row1In, thinking: "max" })[0]!.text.includes(paint("thinkingMax", "(max)")));
});

test("row1: the top thinking level is a bold rainbow", () => {
	const text = row1Segs({ ...row1In, thinking: "max", top: true })[0]!.text;
	assert.ok(text.includes(`\x1b[1m${rainbow("(max)", T, plainBrush(T).color)}\x1b[22m`));
	assert.equal(plain(text), `${MODEL}  GLM-5.4(max)`);
});

test("row1: each segment names the theme colour it is drawn in — the block's tint, except the identity block's fixed slate", () => {
	const tints = (pct: number | null, branch = "main" as string | null) =>
		row1Segs({ ...row1In, pct, branch }).map((s) => s.tint);
	assert.deepEqual(tints(13.8), ["text", "accent", "mdLink", "bashMode"]);
	assert.deepEqual(tints(60), ["text", "warning", "mdLink", "bashMode"]);
	assert.deepEqual(tints(95), ["text", "error", "mdLink", "bashMode"]);
	assert.deepEqual(tints(null, "detached"), ["text", "dim", "mdLink", "warning"]);
});

test("row1: degrades branch → directory → 5-cell bar → percent only → model", () => {
	const r = row1Segs();
	const [model, ctx, dir, branch] = [...r] as [Seg, Seg, Seg, Seg];
	const mid = ctx.fallback!()!;
	const min = mid.fallback!()!;
	const at = (width: number) => plain(fit(r, width, " "));
	assert.equal(
		at(w1(model, ctx, dir, branch)),
		`${MODEL}  GLM-5.4(high) ${CTX} █░░░░░░░░░ 13.8% ${DIR} .pi ${GIT} main`,
	);
	assert.equal(at(w1(model, ctx, dir, branch) - 1), `${MODEL}  GLM-5.4(high) ${CTX} █░░░░░░░░░ 13.8% ${DIR} .pi`);
	assert.equal(at(w1(model, ctx, dir) - 1), `${MODEL}  GLM-5.4(high) ${CTX} █░░░░░░░░░ 13.8%`);
	assert.equal(at(w1(model, mid)), `${MODEL}  GLM-5.4(high) ${CTX} █░░░░ 14%`);
	assert.equal(at(w1(model, min)), `${MODEL}  GLM-5.4(high) ${CTX} 14%`);
	assert.equal(at(w1(model)), `${MODEL}  GLM-5.4(high)`);
	assert.ok(at(w1(model) - 1).endsWith("…"));
});

test("row1: thresholds are inclusive at warn and danger; the icon shares the bar's color (dim when unknown)", () => {
	const ctxText = (pct: number | null) => row1Segs({ ...row1In, pct })[1]!.text;
	assert.ok(ctxText(50).startsWith(paint("warning", `${CTX} `)));
	assert.ok(ctxText(49.9).startsWith(paint("accent", `${CTX} `)));
	assert.ok(ctxText(80).startsWith(paint("error", `${CTX} `)));
	assert.ok(ctxText(79.9).startsWith(paint("warning", `${CTX} `)));
	assert.ok(ctxText(null).startsWith(paint("dim", `${CTX} `)));
});

test("row1: the working-tree status follows the branch as `(+8 -8·?1)`; zero and unknown counts are left out, a clean tree shows nothing", () => {
	const DIRTY: GitStatus = { added: 8, deleted: 8, untracked: 1 };
	const head = `${MODEL}  GLM-5.4(high) ${CTX} █░░░░░░░░░ 13.8% ${DIR} .pi `;
	const withStatus = (status: GitStatus | null | undefined) => row1Text({ ...row1In, status });
	assert.equal(withStatus(DIRTY), `${head}${GIT} main (+8 -8·?1)`);
	assert.equal(withStatus({ added: 8, deleted: 0, untracked: 0 }), `${head}${GIT} main (+8)`);
	assert.equal(withStatus({ added: 0, deleted: 3, untracked: 0 }), `${head}${GIT} main (-3)`);
	assert.equal(withStatus({ added: 0, deleted: 0, untracked: 2 }), `${head}${GIT} main (?2)`);
	assert.equal(withStatus({ added: 8, deleted: 0, untracked: 2 }), `${head}${GIT} main (+8·?2)`);
	// An unborn HEAD has no line counts (git cannot diff against it): only the untracked count remains.
	assert.equal(withStatus({ added: null, deleted: null, untracked: 1 }), `${head}${GIT} main (?1)`);
	assert.equal(withStatus({ added: 0, deleted: 0, untracked: 0 }), row1Text());
	// A half git could not read is unknown (null) and left out like a zero, never shown as `?0`.
	assert.equal(withStatus({ added: 3, deleted: 1, untracked: null }), `${head}${GIT} main (+3 -1)`);
	assert.equal(withStatus({ added: null, deleted: null, untracked: null }), row1Text());
	assert.equal(withStatus(null), row1Text());
	assert.equal(withStatus(undefined), row1Text());
	assert.equal(
		row1Text({ ...row1In, cwd: "/home/me", branch: "detached", status: DIRTY }),
		`${MODEL}  GLM-5.4(high) ${CTX} █░░░░░░░░░ 13.8% ${DIR} ~ ⚠ detached (+8 -8·?1)`,
	);
	assert.equal(
		row1Text({ ...row1In, status: DIRTY }, { ...PLAIN, icons: "ascii" }),
		"GLM-5.4(high) ctx #--------- 13.8% .pi git: main (+8 -8·?1)",
	);
	// One segment: the branch and its status share a block, so the branch block still degrades as a whole.
	assert.deepEqual(
		row1Segs({ ...row1In, status: DIRTY }).map((s) => s.tint),
		["text", "accent", "mdLink", "bashMode"],
	);
});

test("row1: additions are success-green, deletions error-red, untracked warning-yellow, the punctuation dim", () => {
	const text = row1Segs({ ...row1In, status: { added: 8, deleted: 8, untracked: 1 } })[3]!.text;
	assert.ok(
		text.endsWith(
			`${paint("dim", " (")}${paint("success", "+8")}${paint("dim", " ")}${paint("error", "-8")}${paint("dim", "·")}${paint("warning", "?1")}${paint("dim", ")")}`,
		),
	);
	assert.equal(gitStatusText({ added: 0, deleted: 0, untracked: 0 }, plainBrush(T)), "");
	assert.equal(gitStatusText({ added: null, deleted: null, untracked: null }, plainBrush(T)), "");
});

test("row1: the status is the first thing to go when the row narrows — the branch name survives one step longer", () => {
	const r = row1Segs({ ...row1In, status: { added: 8, deleted: 8, untracked: 1 } });
	const [model, ctx, dir, branch] = [...r] as [Seg, Seg, Seg, Seg];
	const short = branch.fallback!()!;
	assert.equal(plain(short.text), `${GIT} main`);
	const at = (width: number) => plain(fit(r, width, " "));
	const head = `${MODEL}  GLM-5.4(high) ${CTX} █░░░░░░░░░ 13.8% ${DIR} .pi `;
	assert.equal(at(w1(model, ctx, dir, branch)), `${head}${GIT} main (+8 -8·?1)`);
	assert.equal(at(w1(model, ctx, dir, branch) - 1), `${head}${GIT} main`);
	assert.equal(at(w1(model, ctx, dir, short)), `${head}${GIT} main`);
	assert.equal(at(w1(model, ctx, dir, short) - 1), head.trimEnd());
	// Without a status there is nothing to fall back to.
	assert.equal(row1Segs()[3]!.fallback, undefined);
});

test("row1 blocks: text, icon and padding alike sit on the block's background; separators take their neighbours' colours", () => {
	const r = row1Row(row1In, DEFAULTS, T);
	assert.equal(typeof r.sep, "function");
	const line = fit(r.segs, 200, r.sep, r.tail);
	const cells = coveredCells(line, "dark");
	const blocks = blocksOf(cells);
	assert.deepEqual(
		blocks.map((b) => b.text),
		[` ${MODEL}  GLM-5.4(high) `, ` ${CTX} █░░░░░░░░░ 13.8% `, ` ${DIR} .pi `, ` ${GIT} main `],
	);
	// Each block has its own colour, and the identity block is the one fixed colour — the slate #283447 — on which the icon and the name keep their theme colours.
	assert.equal(new Set(blocks.map((b) => b.bg)).size, 4);
	assert.equal(blocks[0]!.bg, "2;40;52;71");
	assert.deepEqual(
		cells.slice(0, 2).map((c) => [c.ch, c.fg]),
		[
			[" ", null],
			[MODEL, "5;8"],
		],
	);
	// A separator is drawn in the colour of the block it leaves, on the one it enters; the last returns to the terminal.
	const seps = cells.filter((c) => c.ch === ARROW);
	assert.deepEqual(
		seps.map((c) => [c.fg, c.bg]),
		[
			[blocks[0]!.bg, blocks[1]!.bg],
			[blocks[1]!.bg, blocks[2]!.bg],
			[blocks[2]!.bg, blocks[3]!.bg],
			[blocks[3]!.bg, null],
		],
	);
	// A cell of padding on each side of every block, plus the closing separator.
	assert.equal(visibleWidth(line), w1(...row1Segs()) + 2 * 4 + 1);
	assert.ok(!line.includes("\x1b[0m"), "no piece issues a full reset");
	// The level colour, the rainbow and the unknown-context form are pieces like any other.
	for (const d of [
		{ ...row1In, thinking: "max" as ThinkingLevel, top: true },
		{ ...row1In, pct: null },
		{ ...row1In, branch: "detached" },
	]) {
		const v = row1Row(d, DEFAULTS, T);
		assert.equal(blocksOf(coveredCells(fit(v.segs, 200, v.sep, v.tail), "variant")).length, 4);
	}
});

test("row1 blocks: the identity block's slate follows the appearance and the colour mode; the tints still follow the theme", () => {
	const modelBg = (ap: "dark" | "light", mode: "truecolor" | "256color"): string =>
		blocksOf(coveredCells(renderRows([row1(row1In, DEFAULTS, mockTheme(ap, mode))], 200)[0]!, `${ap}/${mode}`))[0]!
			.bg;
	const key = (r: number, g: number, b: number, mode: "truecolor" | "256color"): string =>
		backgroundAnsi(rgbColor(r, g, b), mode).slice("\x1b[48;".length, -1);
	assert.equal(modelBg("dark", "truecolor"), key(0x28, 0x34, 0x47, "truecolor"));
	assert.equal(modelBg("light", "truecolor"), key(0xd0, 0xd8, 0xe5, "truecolor"));
	assert.equal(modelBg("dark", "256color"), key(0x28, 0x34, 0x47, "256color"));
	// The slate is the same whatever the theme paints its surface; a tinted block is not.
	const other = { ...T, colors: { ...T.colors, toolPendingBg: rgbColor(70, 30, 90) } } as Theme;
	const bgs = (theme: Theme): string[] =>
		blocksOf(coveredCells(renderRows([row1(row1In, DEFAULTS, theme)], 200)[0]!, "")).map((b) => b.bg);
	assert.deepEqual(bgs(other).slice(0, 1), bgs(T).slice(0, 1));
	assert.notDeepEqual(bgs(other).slice(1), bgs(T).slice(1));
});

test("row1 blocks: a shortened segment keeps its block, and the row still sheds segments in order", () => {
	const r = row1Row(row1In, DEFAULTS, T);
	const at = (width: number) => fit(r.segs, width, r.sep, r.tail);
	// Full row: 57 columns. The branch (60) goes first, then the directory (70), then the context bar shortens.
	assert.equal(visibleWidth(at(57)), 57);
	assert.equal(
		plain(at(57)),
		` ${MODEL}  GLM-5.4(high) ${ARROW} ${CTX} █░░░░░░░░░ 13.8% ${ARROW} ${DIR} .pi ${ARROW} ${GIT} main ${ARROW}`,
	);
	assert.equal(
		plain(at(56)),
		` ${MODEL}  GLM-5.4(high) ${ARROW} ${CTX} █░░░░░░░░░ 13.8% ${ARROW} ${DIR} .pi ${ARROW}`,
	);
	assert.equal(plain(at(47)), ` ${MODEL}  GLM-5.4(high) ${ARROW} ${CTX} █░░░░░░░░░ 13.8% ${ARROW}`);
	assert.equal(plain(at(33)), ` ${MODEL}  GLM-5.4(high) ${ARROW} ${CTX} █░░░░ 14% ${ARROW}`);
	assert.equal(plain(at(32)), ` ${MODEL}  GLM-5.4(high) ${ARROW} ${CTX} 14% ${ARROW}`);
	// Whatever is left of the row is still solid blocks.
	for (const [width, count] of [
		[57, 4],
		[56, 3],
		[47, 2],
		[33, 2],
		[32, 2],
	] as const) {
		assert.equal(blocksOf(coveredCells(at(width), `${width} columns`)).length, count);
	}
	// Only the sticky model block is left: truncated, and never wider than asked.
	const tiny = at(9);
	assert.ok(visibleWidth(tiny) <= 9 && plain(tiny).endsWith("…"));
});

test("row1 blocks: the status sits on the branch block like the rest of it, counts in their own colours, punctuation dim", () => {
	const r = row1Row({ ...row1In, status: { added: 8, deleted: 8, untracked: 1 } }, DEFAULTS, T);
	const cells = coveredCells(fit(r.segs, 200, r.sep, r.tail), "status");
	const blocks = blocksOf(cells);
	assert.equal(blocks.at(-1)!.text, ` ${GIT} main (+8 -8·?1) `);
	// Within the branch block only: the model's own `GLM-5.4` has a hyphen too.
	assert.deepEqual(
		cells.filter((c) => "+-?".includes(c.ch) && c.bg === blocks.at(-1)!.bg).map((c) => [c.ch, c.fg, c.bg]),
		[
			["+", "5;2", blocks.at(-1)!.bg],
			["-", "5;1", blocks.at(-1)!.bg],
			["?", "5;3", blocks.at(-1)!.bg],
		],
	);
	// A detached HEAD's warning block carries its status the same way.
	const d = row1Row({ ...row1In, branch: "detached", status: { added: 1, deleted: 0, untracked: 0 } }, DEFAULTS, T);
	assert.equal(blocksOf(coveredCells(fit(d.segs, 200, d.sep, d.tail), "detached")).at(-1)!.text, " ⚠ detached (+1) ");
});

test("row1 blocks: themes without the surface colour and `ascii` icons render plain text", () => {
	const bare = { ...T, colors: {} } as Theme;
	const r = row1(row1In, DEFAULTS, bare);
	assert.equal(r.tail, undefined);
	assert.equal(fit(r.segs, 200, r.sep, r.tail), fit(row1Segs(), 200, " "));
	const ascii = row1(row1In, { ...DEFAULTS, icons: "ascii" }, T);
	assert.equal(ascii.tail, undefined);
	assert.ok(!fit(ascii.segs, 200, ascii.sep, ascii.tail).includes("\x1b[48;"));
});

const tps1: TpsView = { streaming: false, live: null, spark: [40, 42, 45], mu: 94, p95: 115 };
const TPS = `${ARROW_L} ⣿ ·········▁▄█  45 tps · μ  94 · p95 115 `; // 43
const TPS_C = `${ARROW_L} ⣿ ·········▁▄█  45 tps `; // 25
const TPS_M = `${ARROW_L} ⣿  45 tps `; // 12
const pad = (n: number): string => " ".repeat(n);

test("row1: no tps view → no right group; the row renders exactly as today — no gap, no fill, the cap closes the left group", () => {
	const r = row1Row(row1In, DEFAULTS, T);
	assert.deepEqual(r.right, []);
	const line = renderRows([r], 120)[0]!;
	assert.equal(visibleWidth(line), 57);
	assert.equal(line, `${fit(r.segs, 120, r.sep, r.tail)}\x1b[0m`);
	// Idle with no history is the same thing.
	assert.deepEqual(row1Row(row1In, DEFAULTS, T, { streaming: false, live: null, spark: [], mu: 0, p95: 0 }).right, []);
});

test("row1 blocks: the tps block sits flush right — the left group keeps its closing cap, the gap is bare, the block opens with its cap and ends on its padding", () => {
	const r = row1Row(row1In, DEFAULTS, T, tps1);
	assert.equal(r.right.length, 1);
	assert.equal(plain(r.right[0]!.text), TPS);
	assert.ok(r.right[0]!.bg);
	const line = renderRows([r], 120)[0]!;
	const cells = cellsOf(line);
	assert.equal(cells.length, 120);
	const left = cells.slice(0, 57);
	const gap = cells.slice(57, 120 - 43);
	const block = cells.slice(120 - 43);
	// Left group as today: solid to its padding, then the cap back to the terminal.
	assert.ok(left.slice(0, -1).every((c) => c.bg !== null));
	assert.deepEqual([left.at(-1)!.ch, left.at(-1)!.bg], [ARROW, null]);
	// The gap is the terminal's own background, no colour open.
	assert.ok(gap.every((c) => c.ch === " " && c.fg === null && c.bg === null));
	// The block: its left cap in the block's colour on the terminal, then every cell to the right edge on one background — no closing cap, so the block ends flush.
	const bg = block[1]!.bg;
	assert.ok(bg !== null && block.slice(1).every((c) => c.bg === bg));
	assert.deepEqual([block[0]!.ch, block[0]!.fg, block[0]!.bg], [ARROW_L, bg, null]);
	assert.deepEqual([block.at(-1)!.ch, block.at(-1)!.bg], [" ", bg]);
	// No piece issues a full reset: the only `0m` is the row's own, at the end.
	assert.equal(line.split("\x1b[0m").length, 2);
	assert.ok(line.endsWith("\x1b[0m"));
});

test("row1 plain: the tps meter is right-aligned text — no caps, no background; under a theme without the surface colour both sides go plain", () => {
	const r = row1Row(row1In, PLAIN, T, tps1);
	assert.equal(r.right[0]!.bg, undefined);
	const text = "⣿ ·········▁▄█  45 tps · μ  94 · p95 115"; // 40
	assert.equal(plain(renderRows([r], 100)[0]!), `${row1Text()}${pad(100 - w1(...row1Segs()) - 40)}${text}`);
	assert.equal(visibleWidth(renderRows([r], 100)[0]!), 100);
	const bare = { ...T, colors: {} } as Theme;
	const b = row1Row(row1In, DEFAULTS, bare, tps1);
	assert.equal(b.tail, undefined);
	assert.equal(plain(renderRows([b], 100)[0]!), `${row1Text()}${pad(100 - w1(...row1Segs()) - 40)}${text}`);
});

test("row1 blocks: narrow widths — the block shortens first, then the left group sheds, and the minimal block outlives the context bar", () => {
	const r = row1Row(row1In, DEFAULTS, T, tps1);
	const at = (width: number): string => plain(renderRows([r], width)[0]!);
	const L4 = ` ${MODEL}  GLM-5.4(high) ${ARROW} ${CTX} █░░░░░░░░░ 13.8% ${ARROW} ${DIR} .pi ${ARROW} ${GIT} main ${ARROW}`;
	const L3 = ` ${MODEL}  GLM-5.4(high) ${ARROW} ${CTX} █░░░░░░░░░ 13.8% ${ARROW} ${DIR} .pi ${ARROW}`;
	const L2 = ` ${MODEL}  GLM-5.4(high) ${ARROW} ${CTX} █░░░░░░░░░ 13.8% ${ARROW}`;
	const LM = ` ${MODEL}  GLM-5.4(high) ${ARROW} ${CTX} █░░░░ 14% ${ARROW}`;
	const LN = ` ${MODEL}  GLM-5.4(high) ${ARROW} ${CTX} 14% ${ARROW}`;
	const L1 = ` ${MODEL}  GLM-5.4(high) ${ARROW}`;
	assert.equal(at(101), `${L4} ${TPS}`);
	assert.equal(at(100), `${L4}${pad(18)}${TPS_C}`);
	assert.equal(at(83), `${L4} ${TPS_C}`);
	assert.equal(at(82), `${L4}${pad(13)}${TPS_M}`);
	assert.equal(at(70), `${L4} ${TPS_M}`);
	assert.equal(at(69), `${L3}${pad(9)}${TPS_M}`);
	assert.equal(at(61), `${L3} ${TPS_M}`);
	assert.equal(at(60), `${L2}${pad(8)}${TPS_M}`);
	assert.equal(at(53), `${L2} ${TPS_M}`);
	assert.equal(at(52), `${LM}${pad(7)}${TPS_M}`); // the full context bar yields, the block stays
	assert.equal(at(46), `${LM} ${TPS_M}`);
	assert.equal(at(45), `${LN}${pad(6)}${TPS_M}`);
	assert.equal(at(40), `${LN} ${TPS_M}`);
	assert.equal(at(39), `${L1}${pad(8)}${TPS_M}`);
	assert.equal(at(32), `${L1} ${TPS_M}`);
	assert.equal(at(31), L1); // the block is the last to go; what remains is today's row
	assert.equal(at(18), ` ${MODEL}  GLM-5.4(high) `);
	// At every width that still shows the block, it is whole: its left cap, one background to the right edge, no closing cap.
	for (const width of [101, 100, 83, 82, 70, 69, 61, 60, 53, 52, 46, 45, 40, 39, 32]) {
		const cells = cellsOf(renderRows([r], width)[0]!);
		const w = cells.at(-12)!.ch === ARROW_L ? 12 : cells.at(-25)!.ch === ARROW_L ? 25 : 43;
		const block = cells.slice(-w);
		assert.equal(block[0]!.ch, ARROW_L, `${width}: left cap`);
		assert.deepEqual([block.at(-1)!.ch, block.at(-1)!.bg], [" ", block[1]!.bg], `${width}: ends on its padding`);
		assert.ok(
			block.slice(1).every((c) => c.bg !== null),
			`${width}: solid`,
		);
	}
});

test("row1 blocks: streaming changes only the spinner and the last cell — the block keeps its width, the left group and the gap do not move", () => {
	const at = (tps: TpsView, spin: number): string => renderRows([row1Row(row1In, DEFAULTS, T, tps, spin)], 120)[0]!;
	const idle = at(tps1, 0);
	assert.equal(
		plain(at({ ...tps1, streaming: true, live: 60 }, 3)).slice(-43),
		`${ARROW_L} ⠸ ········▁▄██  60 tps · μ  94 · p95 115 `,
	);
	assert.equal(
		plain(at({ ...tps1, streaming: true, live: null }, 3)).slice(-43),
		`${ARROW_L} ⠸ ········▁▄█▁  -- tps · μ  94 · p95 115 `,
	);
	assert.equal(
		plain(at({ streaming: true, live: null, spark: [], mu: 0, p95: 0 }, 9)).slice(-43),
		`${ARROW_L} ⠏ ···········▁  -- tps · μ  -- · p95  -- `,
	);
	for (const v of [
		{ ...tps1, streaming: true, live: 60 },
		{ streaming: true, live: null, spark: [], mu: 0, p95: 0 },
	]) {
		const line = at(v, 3);
		assert.equal(visibleWidth(line), 120);
		assert.equal(plain(line).slice(0, -43), plain(idle).slice(0, -43)); // the left group and the gap
	}
});

test("row1: config maps to the meter's options as it did on row 3", () => {
	const right = (cfg: Config, theme: Theme = T): string => plain(row1Row(row1In, cfg, theme, tps1).right[0]!.text);
	assert.equal(
		right({ ...DEFAULTS, tps: { enabled: true, sparkline: 12, stats: "mu" } }),
		`${ARROW_L} ⣿ ·········▁▄█  45 tps · μ  94 `,
	);
	assert.equal(right({ ...DEFAULTS, tps: { enabled: true, sparkline: 12, stats: "none" } }), TPS_C);
	assert.equal(
		right({ ...DEFAULTS, tps: { enabled: true, sparkline: 0, stats: "both" } }),
		`${ARROW_L} ⣿  45 tps · μ  94 · p95 115 `,
	);
	assert.equal(right({ ...DEFAULTS, icons: "ascii" }), "⣿ ·········▁▄█  45 tps · μ  94 · p95 115");
	assert.equal(row1Row(row1In, { ...DEFAULTS, icons: "ascii" }, T, tps1).right[0]!.bg, undefined);
});

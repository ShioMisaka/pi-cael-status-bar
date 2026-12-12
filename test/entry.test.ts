import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type TestContext, test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { PRISM_VERSION } from "../index.ts";
import { PrismCard } from "../src/card.ts";
import { GIT_POLL_MS } from "../src/git.ts";
import { blocksOf, cellsOf, coveredCells } from "./support/cells.ts";
import { harness, LEAD, rowStarting, rowWith } from "./support/harness.ts";
import { ARROW, ARROW_L, CTX, DIR, GIT, MODEL, plain, RUN, TOOLS } from "./support/theme.ts";

/** One assistant message starts streaming now; `chars` of text arrive 1 s later. */
const stream = (h: ReturnType<typeof harness>, t: TestContext, chars = 400): void => {
	h.fire("message_start", { message: { role: "assistant" } });
	t.mock.timers.tick(1000);
	h.fire("message_update", {
		message: { role: "assistant" },
		assistantMessageEvent: { type: "text_delta", delta: "x".repeat(chars) },
	});
};
const endMessage = (h: ReturnType<typeof harness>, output: number, stopReason = "stop"): void =>
	h.fire("message_end", { message: { role: "assistant", usage: { output }, stopReason } });

/** Row 1 in the harness before the tps block: the model, context and directory blocks — no branch, `no-model`. */
const ROW1 = ` ${MODEL}  no-model ${ARROW} ${CTX} █░░░░░░░░░ 10.0% ${ARROW} ${DIR} .pi ${ARROW}`;
/** The harness renders at 300 columns: the tps block is flush right, the gap fills the rest of row 1. */
const withTps = (block: string): string =>
	`${ROW1}${" ".repeat(300 - visibleWidth(ROW1) - visibleWidth(block))}${block}`;

test("version: PRISM_VERSION is the package version", () => {
	const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
	assert.equal(PRISM_VERSION, pkg.version);
});

// ── Extension entry: the event → state → render contract ─────────────────────

test("wiring: under blocks every row starts one cell in — row 1 on its block's padding, rows 2 and 3 on a bare space under it; plain rows start at the edge", () => {
	const h = harness();
	h.fire("session_start");
	h.fire("agent_start");
	h.fire("tool_execution_start", { toolCallId: "t1", toolName: "bash" });
	const rows = h.rows();
	assert.equal(rows.length, 3);
	// The three icons share a column: row 1's first cell carries the block's background, the others are bare.
	assert.deepEqual(
		rows.map((r) =>
			cellsOf(r)
				.slice(0, 2)
				.map((c) => [c.ch, c.bg]),
		),
		[
			[
				[" ", "2;40;52;71"],
				[MODEL, "2;40;52;71"],
			],
			[
				[" ", null],
				[TOOLS, null],
			],
			[
				[" ", null],
				[RUN, null],
			],
		],
	);
	const p = harness(() => ({ piPrism: { style: "plain" } }));
	p.fire("session_start");
	p.fire("agent_start");
	p.fire("tool_execution_start", { toolCallId: "t1", toolName: "bash" });
	assert.deepEqual(
		p.rows().map((r) => [...plain(r)][0]),
		[MODEL, TOOLS, RUN],
	);
});

test("wiring: session_start loads settings, reports their warnings once and installs the footer (tui and enabled only)", () => {
	const h = harness(() => ({ piPrism: { context: { warn: 999 }, style: "plain" } }));
	h.ctx.mode = "json";
	h.fire("session_start");
	assert.equal(h.footer(), undefined);
	assert.equal(h.toasts.length, 1);
	assert.ok(h.toasts[0]![0]!.includes("piPrism.context.warn") && h.toasts[0]![1] === "warning");
	h.ctx.mode = "tui";
	h.fire("session_start");
	assert.ok(h.footer());
	// Idle with an empty session: the identity row and row 3's lone icon, plain because the settings say so.
	assert.equal(h.rows().length, 2);
	assert.ok(!h.rows()[0]!.includes("\x1b[48;"));
	// `ascii` icons bring no powerline glyphs, so blocks stay off whatever `style` says.
	const ascii = harness(() => ({ piPrism: { icons: "ascii" } }));
	ascii.fire("session_start");
	assert.ok(!ascii.rows()[0]!.includes("\x1b[48;") && !plain(ascii.rows()[0]!).includes(ARROW));
	const off = harness(() => ({ piPrism: { enabled: false } }));
	off.fire("session_start");
	assert.equal(off.footer(), undefined);
});

test("wiring: row 1 follows ctx — model name, top-level rainbow, no level for a model without reasoning — and blocks by default", () => {
	const h = harness();
	h.fire("session_start");
	h.ctx.model = { id: "zai/glm-5.4", name: "GLM\u200B-5.4", reasoning: true, thinkingLevelMap: { max: "max" } };
	h.ctx.thinkingLevel = "max";
	let row = h.rows()[0]!;
	assert.ok(row.includes("\x1b[48;"), "blocks are the default style");
	// The first rainbow colour, painted on the block rather than on the terminal.
	assert.ok(row.includes("\x1b[38;2;192;132;252m\x1b[48;2;"), "the top level is the rainbow");
	assert.ok(plain(row).includes(`${MODEL}  GLM-5.4(max)`));
	assert.equal(blocksOf(coveredCells(row, "entry")).length, 3);
	// Below the top level: the theme's colour, no rainbow.
	h.ctx.thinkingLevel = "high";
	row = h.rows()[0]!;
	assert.ok(!row.includes("\x1b[38;2;192;132;252m"));
	assert.ok(plain(row).includes(`${MODEL}  GLM-5.4(high)`));
	blocksOf(coveredCells(row, "entry: theme-coloured level"));
	// A model without reasoning reports `off`; the suffix is noise there and is dropped.
	h.ctx.model = { id: "no/reasoning", name: "Plain", reasoning: false };
	h.ctx.thinkingLevel = "off";
	assert.ok(plain(h.rows()[0]!).includes(`${MODEL}  Plain ${ARROW}`));
});

test("wiring: a throwing host read degrades to one line instead of failing the render", (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const h = harness();
	h.fire("session_start");
	h.ctx.getContextUsage = () => {
		throw new Error("boom\n\u202E");
	};
	// The message is flattened to one clean line, narrows with the terminal, and closes like any other row.
	assert.deepEqual(h.rows().map(plain), ["prism: render failed (boom)"]);
	const narrow = h.footer()!.render(12);
	assert.deepEqual(narrow.map(plain), ["prism: rend…"]);
	assert.ok(narrow[0]!.endsWith("\x1b[0m"));
	assert.deepEqual(h.footer()!.render(0), []);
});

test("wiring: a run drives rows, timers and status end to end", (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const h = harness();
	h.fire("session_start");
	h.fire("agent_start");
	// The footer's own 5 s poll sits under the run's timers.
	assert.deepEqual(
		[...h.intervals.values()].map((i) => i.ms),
		[GIT_POLL_MS, 1000],
	);
	t.mock.timers.tick(3000);
	h.fire("turn_start");
	h.fire("turn_start");
	h.fire("tool_execution_start", { toolCallId: "t1", toolName: "bash" });
	assert.equal(rowWith(h.rows(), /bash/), `${LEAD}${TOOLS}  ◐ bash 0.0s`);
	assert.equal(rowWith(h.rows(), /turns/), `${LEAD}${RUN}  ◐ 3.0s · turns 2`);
	// Streaming: a 200 ms spinner timer joins the 1 s one and asks for repaints.
	h.fire("message_start", { message: { role: "assistant" } });
	assert.deepEqual(
		[...h.intervals.values()].map((i) => i.ms),
		[GIT_POLL_MS, 1000, 200],
	);
	t.mock.timers.tick(1000);
	h.fire("message_update", {
		message: { role: "assistant" },
		assistantMessageEvent: { type: "text_delta", delta: "x".repeat(400) },
	});
	t.mock.timers.tick(1000);
	const before = h.renders.n;
	h.tick(200);
	assert.equal(h.renders.n, before + 1);
	const row = rowWith(h.rows(), /tps/);
	assert.match(row, new RegExp(`^${ROW1} +${ARROW_L} . ···········▄ 100 tps · μ  -- · p95  -- $`));
	assert.equal(visibleWidth(row), 300);
	// Message end records the sample (400 chars ≈ 100 tokens in 2 s) and stops the spinner timer.
	t.mock.timers.tick(1000);
	h.fire("message_end", { message: { role: "assistant", usage: { output: 100 } } });
	assert.deepEqual(
		[...h.intervals.values()].map((i) => i.ms),
		[GIT_POLL_MS, 1000],
	);
	assert.equal(rowWith(h.rows(), /μ/), withTps(`${ARROW_L} ⣿ ···········▄  50 tps · μ  50 · p95  50 `));
	assert.equal(rowStarting(h.rows(), `${LEAD}${RUN}`), `${LEAD}${RUN}  ◐ 6.0s · turns 2`);
	t.mock.timers.tick(2000);
	h.fire("tool_execution_end", { toolCallId: "t1", toolName: "bash", result: "", isError: false });
	assert.equal(rowWith(h.rows(), /bash/), `${LEAD}${TOOLS}  ✓ bash ×1`);
	h.fire("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] });
	assert.equal(h.intervals.size, 1, "the run's timers are gone; the footer's poll stays");
	assert.equal(rowStarting(h.rows(), `${LEAD}${RUN}`), `${LEAD}${RUN}  ✓ 8.0s · turns 2`);
	assert.equal(rowWith(h.rows(), /μ/), withTps(`${ARROW_L} ⣿ ···········▄  50 tps · μ  50 · p95  50 `));
	// The next run starts clean (tools and turns reset; session-wide tps statistics stay); an aborted one ends as ✗.
	h.fire("agent_start");
	assert.equal(
		h.rows().some((r) => plain(r).includes("bash")),
		false,
	);
	h.fire("agent_end", { messages: [{ role: "assistant", stopReason: "aborted" }] });
	assert.equal(rowStarting(h.rows(), `${LEAD}${RUN}`), `${LEAD}${RUN}  ✗ 0.0s`);
	assert.equal(rowWith(h.rows(), /μ/), withTps(`${ARROW_L} ⣿ ···········▄  50 tps · μ  50 · p95  50 `));
});

test("wiring: timers resume after a mid-run /prism off then on", async () => {
	const h = harness();
	h.fire("session_start");
	h.fire("agent_start");
	h.fire("message_start", { message: { role: "assistant" } });
	await h.prism()("off", h.ctx);
	assert.equal(h.intervals.size, 0);
	assert.equal(h.footer(), undefined);
	await h.prism()("on", h.ctx);
	assert.deepEqual(
		[...h.intervals.values()].map((i) => i.ms),
		[GIT_POLL_MS, 1000, 200],
	);
	assert.ok(h.footer());
});

test("wiring: /prism reload re-reads settings; unknown arguments print usage; non-tui modes refuse", async () => {
	let settings: unknown = { piPrism: { style: "plain" } };
	const h = harness(() => settings);
	h.fire("session_start");
	assert.ok(!h.rows()[0]!.includes("\x1b[48;"));
	settings = { piPrism: { style: "blocks", tps: { sparkline: 8 } } };
	await h.prism()("reload", h.ctx);
	assert.ok(h.rows()[0]!.includes("\x1b[48;"));
	assert.deepEqual(h.toasts.at(-1), ["prism reloaded", "info"]);
	settings = { piPrism: { enabled: false, tps: { stats: "avg" } } };
	await h.prism()("reload", h.ctx);
	assert.equal(h.footer(), undefined);
	assert.ok(h.toasts.at(-1)![0]!.includes("piPrism.tps.stats"));
	await h.prism()("on", h.ctx);
	assert.ok(h.footer());
	await h.prism()("bogus", h.ctx);
	assert.deepEqual(h.toasts.at(-1), ["Usage: /prism [on|off|reload|attention ...|enhance [status]]", "info"]);
	h.ctx.mode = "rpc";
	await h.prism()("", h.ctx);
	assert.deepEqual(h.toasts.at(-1), ["piPrism requires terminal mode", "info"]);
});

test("wiring: tps disabled → no spinner timer and no tps segment, while the rest of the run still shows", (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const h = harness(() => ({ piPrism: { tps: { enabled: false } } }));
	h.fire("session_start");
	h.fire("agent_start");
	h.fire("message_start", { message: { role: "assistant" } });
	t.mock.timers.tick(5000);
	h.fire("message_update", {
		message: { role: "assistant" },
		assistantMessageEvent: { type: "text_delta", delta: "x".repeat(400) },
	});
	h.fire("message_end", { message: { role: "assistant", usage: { output: 100 } } });
	assert.deepEqual(
		[...h.intervals.values()].map((i) => i.ms),
		[GIT_POLL_MS, 1000],
	);
	assert.deepEqual(h.rows().map(plain), [
		// No meter → row 1 is exactly what it was before the move: no gap, no fill.
		` ${MODEL}  no-model ${ARROW} ${CTX} █░░░░░░░░░ 10.0% ${ARROW} ${DIR} .pi ${ARROW}`,
		`${LEAD}${RUN}  ◐ 5.0s`,
	]);
});

test("wiring: the working-tree status is read in the background once the footer is up, and again after tools, run ends, branch changes and the poll", async () => {
	const h = harness(undefined, { branch: "main" });
	h.reply(async (args) => (args[0] === "diff" ? "3\t1\ta.txt\n" : "b.txt\nsub/\n"));
	h.fire("session_start");
	const reads = () => h.gitCalls.filter(([a]) => a[0] === "ls-files").length;
	assert.deepEqual(
		h.gitCalls.map(([args, cwd]) => [args.join(" "), cwd]),
		[
			["diff --numstat HEAD", "/home/me/.pi"],
			["ls-files --others --exclude-standard --directory --no-empty-directory -- :/", "/home/me/.pi"],
		],
	);
	// The read never blocks a render: until it lands the row shows the bare branch, then repaints once.
	assert.ok(plain(h.rows()[0]!).endsWith(`${GIT} main ${ARROW}`));
	const before = h.renders.n;
	await h.settle();
	assert.equal(h.renders.n, before + 1);
	assert.ok(plain(h.rows()[0]!).endsWith(`${GIT} main (+3 -1·?2) ${ARROW}`));
	// A finished tool, a finished run and the poll each read again.
	h.fire("tool_execution_end", { toolCallId: "t1", toolName: "edit", result: "", isError: false });
	await h.settle();
	h.fire("agent_end", { messages: [{ role: "assistant", stopReason: "stop" }] });
	await h.settle();
	h.tick(GIT_POLL_MS);
	await h.settle();
	assert.equal(reads(), 4);
	// A branch switch (pi's own HEAD watcher) reads again and the row follows; a clean tree shows nothing.
	h.reply(async () => "");
	h.setBranch("feature");
	h.branchChange();
	await h.settle();
	assert.ok(plain(h.rows()[0]!).endsWith(`${GIT} feature ${ARROW}`));
	// Outside a repository nothing is read, and the old status does not linger.
	h.setBranch(null);
	h.branchChange();
	h.tick(GIT_POLL_MS);
	await h.settle();
	assert.equal(reads(), 5);
	assert.ok(plain(h.rows()[0]!).endsWith(`${DIR} .pi ${ARROW}`));
	// Off: the poll stops and pi's branch watcher is let go.
	await h.prism()("off", h.ctx);
	assert.equal(h.branchCbs.size, 0);
	assert.equal(h.intervals.size, 0);
});

test("wiring: reads asked for while one is in flight coalesce into one follow-up; one that lands after the footer is gone is dropped", async () => {
	const h = harness(undefined, { branch: "main" });
	let pending = new Promise<string | null>(() => {});
	let release!: (out: string | null) => void;
	const hold = () => {
		pending = new Promise<string | null>((r) => {
			release = r;
		});
	};
	hold();
	h.reply(() => pending);
	h.fire("session_start");
	const reads = () => h.gitCalls.filter(([a]) => a[0] === "ls-files").length;
	assert.equal(reads(), 1);
	// Both calls of a read share the scripted promise: the diff sees +2 -0, ls-files sees one entry.
	h.fire("tool_execution_end", { toolCallId: "t1", toolName: "edit", result: "", isError: false });
	h.tick(GIT_POLL_MS);
	release("2\t0\ta.txt\n");
	await h.settle();
	assert.equal(reads(), 2, "two requests during one read → one follow-up");
	await h.settle();
	assert.equal(reads(), 2);
	assert.ok(plain(h.rows()[0]!).endsWith(`${GIT} main (+2·?1) ${ARROW}`));
	// A read in flight when the footer is disposed lands nowhere: no repaint, no throw, no follow-up.
	hold();
	h.tick(GIT_POLL_MS);
	assert.equal(reads(), 3);
	await h.prism()("off", h.ctx);
	const before = h.renders.n;
	release("");
	await h.settle();
	assert.equal(h.renders.n, before);
	assert.equal(reads(), 3);
});

test("wiring: a read in flight across /prism off → on lands nowhere; the new footer's own read still shows", async () => {
	const h = harness(undefined, { branch: "main" });
	let held: Promise<string | null> | undefined;
	let release!: (out: string | null) => void;
	h.reply((args) => held ?? Promise.resolve(args[0] === "diff" ? "1\t0\tnew.txt\n" : ""));
	held = new Promise<string | null>((r) => {
		release = r;
	});
	h.fire("session_start");
	const reads = () => h.gitCalls.filter(([a]) => a[0] === "ls-files").length;
	assert.equal(reads(), 1);
	await h.prism()("off", h.ctx);
	await h.prism()("on", h.ctx);
	assert.equal(reads(), 1, "the new footer's request waits behind the read still in flight");
	held = undefined;
	release("9\t9\told.txt\n");
	await h.settle();
	assert.equal(reads(), 2, "the stale read lands nowhere and one follow-up runs for the new footer");
	await h.settle();
	assert.ok(plain(h.rows()[0]!).endsWith(`${GIT} main (+1) ${ARROW}`));
});

test("wiring: /prism reload mid-stream keeps the spinner timer, and the sampler keeps its history", async (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const h = harness();
	h.fire("session_start");
	h.fire("agent_start");
	stream(h, t);
	await h.prism()("reload", h.ctx);
	assert.deepEqual(
		[...h.intervals.values()].map((i) => i.ms),
		[GIT_POLL_MS, 1000, 200],
		"the spinner keeps turning through the reload",
	);
	t.mock.timers.tick(1000);
	endMessage(h, 100);
	assert.equal(rowWith(h.rows(), /μ/), withTps(`${ARROW_L} ⣿ ···········▄ 100 tps · μ 100 · p95 100 `));
	await h.prism()("reload", h.ctx);
	assert.equal(rowWith(h.rows(), /μ/), withTps(`${ARROW_L} ⣿ ···········▄ 100 tps · μ 100 · p95 100 `));
});

test("wiring: a message that ends aborted or in error is not sampled; its spinner stops either way", (t: TestContext) => {
	for (const stopReason of ["aborted", "error"]) {
		t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
		const h = harness();
		h.fire("session_start");
		h.fire("agent_start");
		stream(h, t);
		t.mock.timers.tick(1000);
		endMessage(h, 0, stopReason);
		assert.deepEqual(
			[...h.intervals.values()].map((i) => i.ms),
			[GIT_POLL_MS, 1000],
			stopReason,
		);
		assert.equal(rowStarting(h.rows(), `${LEAD}${RUN}`), `${LEAD}${RUN}  ◐ 2.0s`, stopReason);
		t.mock.timers.reset();
	}
});

test("wiring: a run that ended leaves no running tool — row 2 never shows a ◐ growing during idle", (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const h = harness();
	h.fire("session_start");
	h.fire("agent_start");
	h.fire("tool_execution_start", { toolCallId: "t1", toolName: "bash" });
	h.fire("agent_end", { messages: [{ role: "assistant", stopReason: "aborted" }] });
	t.mock.timers.tick(60_000);
	assert.equal(
		h.rows().some((r) => plain(r).includes("bash")),
		false,
	);
});

test("wiring: a tool cut short by Esc (isError under an aborted signal) is not a failure; the same error otherwise is", () => {
	const h = harness();
	h.fire("session_start");
	h.fire("agent_start");
	h.ctx.signal = { aborted: true };
	h.fire("tool_execution_start", { toolCallId: "t1", toolName: "bash" });
	h.fire("tool_execution_end", { toolCallId: "t1", toolName: "bash", result: "", isError: true });
	h.fire("agent_end", { messages: [{ role: "assistant", stopReason: "aborted" }] });
	assert.equal(
		h.rows().some((r) => plain(r).includes("bash")),
		false,
	);
	h.ctx.signal = { aborted: false };
	h.fire("agent_start");
	h.fire("tool_execution_start", { toolCallId: "t2", toolName: "bash" });
	h.fire("tool_execution_end", { toolCallId: "t2", toolName: "bash", result: "", isError: true });
	assert.equal(rowWith(h.rows(), /bash/), `${LEAD}${TOOLS}  ✗ bash ×1`);
});

test("wiring: session_shutdown stops the run's timers; the footer's own poll goes with the footer", () => {
	const h = harness();
	h.fire("session_start");
	h.fire("agent_start");
	h.fire("message_start", { message: { role: "assistant" } });
	h.fire("session_shutdown", { reason: "reload" });
	assert.deepEqual(
		[...h.intervals.values()].map((i) => i.ms),
		[GIT_POLL_MS],
	);
});

test("wiring: bare /prism opens the info card as an overlay, with the speed line measured when it opens", async (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
	const h = harness();
	h.fire("session_start");
	await h.prism()("", h.ctx);
	assert.equal(h.customCalls.length, 1);
	assert.deepEqual(h.customCalls[0]!.options, { overlay: true });
	const card = h.customCalls[0]!.component;
	assert.ok(card instanceof PrismCard, "the factory yields the card");
	assert.ok(card.render(80).map(plain)[21]!.startsWith("│ now     no samples yet"));
	// One sample (400 chars ≈ 100 tokens in 1 s) before the card opens: the line quotes it.
	h.fire("agent_start");
	stream(h, t);
	t.mock.timers.tick(1000);
	endMessage(h, 100);
	await h.prism()("", h.ctx);
	const second = h.customCalls[1]!.component as PrismCard;
	assert.ok(second.render(80).map(plain)[21]!.startsWith("│ now     last 100 · μ 100 · p95 100"));
});

// ── Attention wiring & /prism attention commands ────────────────────────────

const settleWith = (h: ReturnType<typeof harness>, stopReason: string, aborted = false): void => {
	h.fire("message_end", { message: { role: "assistant", usage: { output: 10 }, stopReason } });
	h.fire("agent_settled", { aborted });
};

test("wiring: attention plays done/error sound and sets 🟢/🔴 tab title on settle, clears on agent_start and shutdown, skips aborted and non-tui", () => {
	const h = harness();
	h.fire("session_start");
	h.setSessionName("refactor");
	settleWith(h, "stop");
	assert.deepEqual(h.sounds, [{ kind: "done", volume: 100 }]);
	assert.deepEqual(h.titles, ["🟢 π - refactor - .pi"]);

	h.fire("agent_start");
	assert.equal(h.titles.at(-1), "π - refactor - .pi");

	settleWith(h, "error");
	assert.deepEqual(h.sounds.at(-1), { kind: "error", volume: 100 });
	assert.equal(h.titles.at(-1), "🔴 π - refactor - .pi");

	// Esc abort suppresses sound and title dot.
	h.fire("agent_start");
	settleWith(h, "aborted", true);
	assert.equal(h.sounds.length, 2);
	assert.equal(h.titles.at(-1), "π - refactor - .pi");

	// session_shutdown clears an active dot.
	settleWith(h, "stop");
	assert.equal(h.titles.at(-1), "🟢 π - refactor - .pi");
	h.fire("session_shutdown", { reason: "quit" });
	assert.equal(h.titles.at(-1), "π - refactor - .pi");

	// Non-tui mode stays silent and untouched.
	h.ctx.mode = "print";
	settleWith(h, "stop");
	assert.equal(h.sounds.length, 3);
	assert.equal(h.titles.at(-1), "π - refactor - .pi");
});

test("wiring: attention suppresses during active subagents and workflows and resumes after completion, failure, settled or disposed", () => {
	const h = harness();
	h.fire("session_start");

	h.emit("subagents:created", { id: "a" });
	settleWith(h, "stop");
	assert.equal(h.sounds.length, 0);
	h.emit("subagents:completed", { id: "a" });
	h.fire("agent_start");
	settleWith(h, "stop");

	h.emit("subagents:created", { id: "b" });
	settleWith(h, "stop");
	h.emit("subagents:failed", { id: "b" });
	h.fire("agent_start");
	settleWith(h, "stop");

	h.emit("subagents:workflow_started", { id: "wf1" });
	settleWith(h, "stop");
	h.emit("subagents:workflow_settled", { id: "wf1" });
	h.fire("agent_start");
	settleWith(h, "stop");

	h.emit("subagents:created", { id: "c" });
	settleWith(h, "stop");
	h.emit("subagents:disposed", {});
	h.fire("agent_start");
	settleWith(h, "stop");

	assert.deepEqual(
		h.sounds.map((s) => s.kind),
		["done", "done", "done", "done"],
	);
});

test("wiring: attention plays question sound on rpiv:ask-user:prompt when enabled, sound on, volume > 0 and tui", () => {
	const h = harness(() => ({ piPrism: { attention: { volume: 60 } } }));
	h.fire("session_start");
	h.emit("rpiv:ask-user:prompt", { toolCallId: "q1", questions: [] });
	assert.deepEqual(h.sounds, [{ kind: "question", volume: 60 }]);
	assert.deepEqual(h.titles, [], "question prompt does not alter tab title");

	// Non-tui skips question sound.
	h.ctx.mode = "print";
	h.emit("rpiv:ask-user:prompt", { toolCallId: "q2", questions: [] });
	assert.equal(h.sounds.length, 1);

	// Disabled sound skips question sound.
	const muted = harness(() => ({ piPrism: { attention: { sound: false } } }));
	muted.fire("session_start");
	muted.emit("rpiv:ask-user:prompt", { toolCallId: "q3", questions: [] });
	assert.deepEqual(muted.sounds, []);
});

test("wiring: session_info_changed restores active dot after rename, and cancels stale timer if cleared first", () => {
	const h = harness();
	h.fire("session_start");
	h.setSessionName("old");
	settleWith(h, "stop");
	h.setSessionName("new");
	h.fire("session_info_changed", { name: "new" });
	assert.equal(h.timeouts.size, 1);
	h.flushTimeouts();
	assert.equal(h.titles.at(-1), "🟢 π - new - .pi");

	// If a new run starts before the deferred timer fires, the stale timer is cancelled and does not re-apply the dot.
	h.setSessionName("renamed-again");
	h.fire("session_info_changed", { name: "renamed-again" });
	assert.equal(h.timeouts.size, 1);
	h.fire("agent_start");
	assert.equal(h.timeouts.size, 0);
	assert.equal(h.titles.at(-1), "π - renamed-again - .pi");
	h.flushTimeouts();
	assert.equal(h.titles.at(-1), "π - renamed-again - .pi");
});

test("wiring: piPrism.attention config works independently of piPrism.enabled", () => {
	// Footer off, attention on: alerts still run.
	const footerOff = harness(() => ({ piPrism: { enabled: false, attention: { volume: 55 } } }));
	footerOff.fire("session_start");
	assert.equal(footerOff.footer(), undefined);
	settleWith(footerOff, "stop");
	assert.deepEqual(footerOff.sounds, [{ kind: "done", volume: 55 }]);
	assert.deepEqual(footerOff.titles, ["🟢 π - .pi"]);

	// Attention off, footer on: footer runs, alerts suppressed.
	const attnOff = harness(() => ({ piPrism: { attention: { enabled: false } } }));
	attnOff.fire("session_start");
	assert.ok(attnOff.footer());
	settleWith(attnOff, "stop");
	attnOff.emit("rpiv:ask-user:prompt", {});
	assert.deepEqual(attnOff.sounds, []);
	assert.deepEqual(attnOff.titles, []);

	// Sound off, title on; and sound on, title off.
	const titleOnly = harness(() => ({ piPrism: { attention: { sound: false, title: true } } }));
	titleOnly.fire("session_start");
	settleWith(titleOnly, "stop");
	assert.deepEqual(titleOnly.sounds, []);
	assert.deepEqual(titleOnly.titles, ["🟢 π - .pi"]);

	const soundOnly = harness(() => ({ piPrism: { attention: { sound: true, title: false, volume: 70 } } }));
	soundOnly.fire("session_start");
	settleWith(soundOnly, "stop");
	assert.deepEqual(soundOnly.sounds, [{ kind: "done", volume: 70 }]);
	assert.deepEqual(soundOnly.titles, []);
});

test("wiring: /prism attention mutators persist, preview volume > 0, clear active dots on off, and survive /prism reload while honoring project overrides", async () => {
	const h = harness(() => ({ piPrism: { attention: { volume: 100 } } }));
	h.fire("session_start");
	settleWith(h, "stop");
	assert.equal(h.titles.at(-1), "🟢 π - .pi");

	// volume 40%: persists and plays done preview at 40.
	await h.prism()("attention volume 40%", h.ctx);
	assert.deepEqual(h.persisted.at(-1), { volume: 40 });
	assert.deepEqual(h.sounds.at(-1), { kind: "done", volume: 40 });
	assert.match(h.toasts.at(-1)![0], /40%/);

	// volume 0: persists, no preview sound, query prints muted.
	const beforeZero = h.sounds.length;
	await h.prism()("attention volume 0", h.ctx);
	assert.deepEqual(h.persisted.at(-1), { volume: 0 });
	assert.equal(h.sounds.length, beforeZero);
	await h.prism()("attention volume", h.ctx);
	assert.match(h.toasts.at(-1)![0], /0% \(muted\)/);

	// sound off / on and title off / on.
	await h.prism()("attention sound off", h.ctx);
	assert.deepEqual(h.persisted.at(-1), { sound: false });
	await h.prism()("attention title off", h.ctx);
	assert.deepEqual(h.persisted.at(-1), { title: false });
	assert.equal(h.titles.at(-1), "π - .pi", "turning title off clears active dot");

	await h.prism()("attention title on", h.ctx);
	await h.prism()("attention sound on", h.ctx);
	await h.prism()("attention volume 55", h.ctx);
	// /prism reload keeps persisted global edits even if pi.getSettings() is still stale.
	await h.prism()("reload", h.ctx);
	await h.prism()("attention volume", h.ctx);
	assert.match(h.toasts.at(-1)![0], /55%/);

	// Project override wins on reload and triggers a hint when persisting.
	h.setProjectAttention({ volume: 25 });
	await h.prism()("attention volume 80", h.ctx);
	assert.match(h.toasts.at(-1)![0], /overridden by \.pi\/settings\.json/);
	await h.prism()("reload", h.ctx);
	await h.prism()("attention volume", h.ctx);
	assert.match(h.toasts.at(-1)![0], /100%/, "reload does not let global overwrite a project-overridden key");

	// attention off clears an active dot and stops alerts.
	settleWith(h, "stop");
	assert.equal(h.titles.at(-1), "🟢 π - .pi");
	await h.prism()("attention off", h.ctx);
	assert.equal(h.titles.at(-1), "π - .pi");
	const soundsWhenOff = h.sounds.length;
	settleWith(h, "stop");
	assert.equal(h.sounds.length, soundsWhenOff);
	// Explicit `/prism attention volume <n>` still auditions the chosen loudness even while muted/off.
	await h.prism()("attention volume 35", h.ctx);
	assert.deepEqual(h.sounds.at(-1), { kind: "done", volume: 35 });
	await h.prism()("attention on", h.ctx);
	assert.deepEqual(h.persisted.at(-1), { enabled: true });
});

test("wiring: /prism attention persist failure warns and still applies for the current session", async () => {
	const h = harness();
	h.fire("session_start");
	h.setPersistResult({ ok: false, reason: "settings.json contains invalid JSON" });
	await h.prism()("attention volume 30", h.ctx);
	assert.equal(h.toasts.at(-1)![1], "warning");
	assert.match(h.toasts.at(-1)![0], /applied for this session only/);
	assert.deepEqual(h.sounds.at(-1), { kind: "done", volume: 30 });
	settleWith(h, "stop");
	assert.deepEqual(h.sounds.at(-1), { kind: "done", volume: 30 });
});

test("wiring: /prism attention previews (done/error/question), clear resets stale subagents, status and invalid usage", async () => {
	const h = harness();
	h.fire("session_start");

	await h.prism()("attention done", h.ctx);
	assert.deepEqual(h.sounds.at(-1), { kind: "done", volume: 100 });
	assert.equal(h.titles.at(-1), "🟢 π - .pi");

	await h.prism()("attention error", h.ctx);
	assert.deepEqual(h.sounds.at(-1), { kind: "error", volume: 100 });
	assert.equal(h.titles.at(-1), "🔴 π - .pi");

	await h.prism()("attention question", h.ctx);
	assert.deepEqual(h.sounds.at(-1), { kind: "question", volume: 100 });
	assert.equal(h.titles.at(-1), "🔴 π - .pi", "question preview leaves title dot alone");

	h.emit("subagents:created", { id: "stale" });
	await h.prism()("attention status", h.ctx);
	assert.match(h.toasts.at(-1)![0], /mark: error · subagents: 1/);
	await h.prism()("attention", h.ctx);
	assert.match(h.toasts.at(-1)![0], /attention: on/);

	await h.prism()("attention clear", h.ctx);
	assert.equal(h.titles.at(-1), "π - .pi");
	settleWith(h, "stop");
	assert.deepEqual(h.sounds.at(-1), { kind: "done", volume: 100 });

	for (const bad of [
		"attention bogus",
		"attention sound maybe",
		"attention title yes",
		"attention volume 101",
		"attention done extra",
	]) {
		await h.prism()(bad, h.ctx);
		assert.match(h.toasts.at(-1)![0], /Usage:|integer 0–100/);
	}
});

test("wiring: /prism reload keeps active subagent count and clears active dot when reloaded config disables attention or title", async () => {
	let current: Record<string, unknown> = { piPrism: { attention: { enabled: true, title: true } } };
	const h = harness(() => current);
	h.fire("session_start");
	settleWith(h, "stop");
	assert.equal(h.titles.at(-1), "🟢 π - .pi");

	h.emit("subagents:created", { id: "keep-me" });
	current = { piPrism: { attention: { enabled: true, title: false } } };
	await h.prism()("reload", h.ctx);
	assert.equal(h.titles.at(-1), "π - .pi", "reload clears dot when title is disabled");
	const before = h.sounds.length;
	settleWith(h, "stop");
	assert.equal(h.sounds.length, before, "reload kept running subagent count");
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { Tps, tokEst } from "../../src/tps/measure.ts";

test("tokEst: ceil(chars / 4)", () => {
	assert.deepEqual([0, 1, 4, 5, 8].map(tokEst), [0, 1, 1, 2, 2]);
});

test("Tps.live: null before the first delta and for the first 300ms, then chars/4 per second", () => {
	const t = new Tps(12);
	assert.equal(t.live(1000), null);
	t.start();
	assert.equal(t.live(1000), null);
	t.delta(400, 1000);
	assert.equal(t.live(1200), null);
	assert.equal(t.live(2000), 100);
	t.delta(400, 2100);
	assert.equal(t.live(3000), 100);
	assert.equal(t.live(5000), 50);
	t.abort();
	t.delta(400, 6000);
	assert.equal(t.live(7000), null);
});

test("Tps.end: real output wins, char estimate is the fallback, tiny/empty streams are skipped, buffers update", () => {
	const t = new Tps(3);
	t.start();
	t.delta(400, 1000);
	assert.equal(t.end(120, 2000), 120);
	t.start();
	t.delta(400, 3000);
	assert.equal(t.end(undefined, 4000), 100);
	t.start();
	assert.equal(t.end(undefined, 5000), undefined);
	t.start();
	t.delta(400, 6000);
	assert.equal(t.end(10, 6050), undefined);
	t.start();
	t.delta(0, 7000);
	assert.equal(t.end(0, 8000), undefined);
	assert.deepEqual(t.spark, [120, 100]);
	assert.equal(t.all.length, 2);
	assert.equal(t.live(9000), null);
});

test("Tps: buffers are capped", () => {
	const t = new Tps(5, 500);
	for (let i = 0; i < 600; i++) {
		t.start();
		t.delta(400, i * 10_000);
		t.end(100, i * 10_000 + 1000);
	}
	assert.equal(t.all.length, 500);
	assert.equal(t.spark.length, 5);
	// Caps keep the NEWEST values: one distinctive final sample lands at the end of every buffer.
	t.start();
	t.delta(400, 6_000_000);
	t.end(200, 6_001_000);
	assert.deepEqual(t.spark, [100, 100, 100, 100, 200]);
	assert.equal(t.all.at(-1), 200);
});

test("Tps.stats: all-time mean and p95 by sorted index; empty → zeros", () => {
	const t = new Tps(5);
	for (const v of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) t.all.push(v);
	assert.deepEqual(t.stats(), { mu: 5.5, p95: 10 });
	assert.deepEqual(new Tps(5).stats(), { mu: 0, p95: 0 });
});

test("Tps.stats: order statistics are cached between renders and refresh on the next recorded sample", () => {
	const t = new Tps(5);
	t.start();
	t.delta(400, 1000);
	t.end(100, 2000);
	assert.deepEqual(t.stats(), { mu: 100, p95: 100 });
	// A write that bypasses `end()` is invisible until the next sample re-dates the cache — even at the buffer cap.
	t.all.push(300);
	assert.equal(t.stats().mu, 100);
	t.start();
	t.delta(400, 3000);
	t.end(300, 4000);
	assert.deepEqual(t.stats(), { mu: 700 / 3, p95: 300 });
	t.reset();
	assert.deepEqual(t.stats(), { mu: 0, p95: 0 });
});

test("Tps.reset clears everything", () => {
	const t = new Tps(5);
	t.start();
	t.delta(400, 1000);
	t.end(100, 2000);
	t.reset();
	assert.deepEqual([t.all.length, t.spark.length, t.streaming, t.live(3000)], [0, 0, false, null]);
});

test("Tps.view: a per-render snapshot — live while streaming, the history by reference, stats from all samples", () => {
	const t = new Tps();
	assert.equal(t.historyLen, 24);
	assert.equal(new Tps(2).historyLen, 2);
	t.start();
	t.delta(400, 1000);
	assert.deepEqual(t.view(2000), { streaming: true, live: 100, spark: [], mu: 0, p95: 0 });
	t.end(100, 2000);
	const v = t.view(3000);
	assert.deepEqual(v, { streaming: false, live: null, spark: [100], mu: 100, p95: 100 });
	assert.equal(v.spark, t.spark, "the view hands out the sampler's own buffer, not a copy");
});

test("Tps.beat: the first beat only sets the baseline; a tick later than its period plus 500ms marks a stall, whenever it happens", () => {
	const t = new Tps(5);
	t.beat(1000, 1000);
	t.beat(2600, 1000); // 1600 ms after the baseline for a 1 s timer: a stall, though nothing streams yet
	t.start(2700); // the message begins inside the resume window
	t.delta(400, 2900);
	assert.equal(t.live(4000), null, "a suspect message reads --");
	assert.equal(t.end(100, 5000), undefined, "and is not a sample");
	assert.deepEqual([t.all.length, t.spark.length], [0, 0]);
});

test("Tps.beat: exactly period plus 500ms is on time, and a stall older than the resume window does not taint the next message", () => {
	const t = new Tps(5);
	t.beat(0, 200);
	t.start(0);
	t.beat(700, 200); // gap 700 = 200 + 500: on time
	t.delta(400, 750);
	assert.equal(t.live(1750), 100);
	assert.equal(t.end(100, 1750), 100);
	t.start(2600);
	t.delta(400, 2700);
	assert.equal(t.end(100, 3700), 100);
	t.beat(6000, 1000); // gap 5300 for a 1 s timer: a stall at 6000
	t.start(7500); // a message that begins 1.5 s later is not tainted
	t.delta(400, 7600);
	assert.equal(t.end(100, 8600), 100);
	assert.deepEqual(t.spark, [100, 100, 100]);
});

test("Tps.beat: a stall after the first delta is no reason to doubt the message — blocked time is streaming time", () => {
	const t = new Tps(5);
	t.beat(0, 1000);
	t.start(100);
	t.delta(400, 200);
	t.beat(5000, 1000); // the loop was blocked for 4.8 s mid-message
	t.delta(400, 5100);
	assert.equal(t.live(5200), 40);
	assert.equal(t.end(200, 5200), 40);
});

test("Tps.beat: each timer keeps its own baseline, so a late slow tick cannot mask a fast timer's stall", () => {
	const t = new Tps(5);
	t.beginRun(1000);
	t.beat(1200, 1000); // slow timer on time
	t.armTimer(200, 1800); // fast timer reports its own baseline
	// The loop is blocked for 800 ms: the slow tick lands first and looks on time for its 1 s period,
	// while the fast timer's 800 ms gap still proves the block.
	t.beat(2600, 1000);
	t.beat(2600, 200);
	t.start(2700);
	t.delta(400, 2900);
	assert.equal(t.live(3000), null, "a suspect message reads --");
	assert.equal(t.end(100, 4000), undefined, "and is not recorded");
});

test("Tps.armTimer: a newly started timer begins from its own start time instead of inheriting the run baseline", () => {
	const t = new Tps(5);
	t.beginRun(1000);
	t.armTimer(200, 5000); // the fast timer starts long after the run baseline
	t.beat(5200, 200); // its first tick is on time from that baseline, not a 4.2 s stall
	t.start(5300);
	t.delta(400, 5500);
	assert.equal(t.live(5900), 250);
	assert.equal(t.end(100, 6500), 100);
});

test("Tps.beginRun re-baselines the heartbeat, so the first tick of a run after a long idle is not a stall", () => {
	const t = new Tps(5);
	t.beat(1000, 1000);
	t.beginRun(600_000); // idle for ten minutes, then a run starts
	t.start(600_050);
	t.beat(601_000, 1000);
	t.delta(400, 601_200);
	assert.equal(t.end(100, 602_200), 100);
});

test("Tps.reset forgets the heartbeat baseline and any stall", () => {
	const t = new Tps(5);
	t.beat(0, 1000);
	t.beat(5000, 1000);
	t.reset();
	t.beat(9000, 1000); // the first beat after a reset only sets the baseline
	t.start(9100);
	t.delta(400, 9200);
	assert.equal(t.end(100, 10200), 100);
});

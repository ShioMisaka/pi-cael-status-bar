// ── TPS sampler ──────────────────────────────────────────────────────────────

/** Everything a display needs from the sampler for one render. */
export interface TpsView {
	/** A message is streaming (spinner shown; `--` until the first delta arrives). */
	streaming: boolean;
	live: number | null;
	spark: readonly number[];
	mu: number;
	p95: number;
}

export function tokEst(chars: number): number {
	return Math.ceil(chars / 4);
}

export interface TpsStats {
	mu: number;
	p95: number;
}

/** A heartbeat tick this much past its period is a blocked loop, not timer jitter. */
const STALL_GRACE_MS = 500;
/** A message whose first delta lands this soon after a stall had that stall inside its own measuring window. */
const RESUME_WINDOW_MS = 1000;

/**
 * Measures generation speed per assistant message, from the first delta (TTFT excluded).
 * `all` feeds the session mean and p95, `spark` the sparkline.
 */
export class Tps {
	readonly all: number[] = [];
	readonly spark: number[] = [];
	streaming = false;
	private firstMs = 0;
	private chars = 0;
	/** Samples ever recorded. `all` stops growing at `allLen`, so its length cannot date the p95 cache. */
	private recorded = 0;
	private sorted: number[] = [];
	private sortedAt = -1;
	/** Per-period baselines: a late 1 s tick must not reset the 200 ms timer's gap and hide a blocked loop. */
	private heartbeat: { baseline: number; periods: Map<number, number> } | undefined;
	/** When the loop last resumed from a stall; `0` once no pending stall can taint a first delta. */
	private stalledAt = 0;
	/** The running message's first delta landed right after a stall, so everything measured from it describes the block, not the model. */
	private suspect = false;

	// Explicit fields, not parameter properties: `erasableSyntaxOnly` (and Node's type stripping) reject them.
	readonly historyLen: number;
	readonly allLen: number;

	constructor(historyLen = 24, allLen = 500) {
		this.historyLen = historyLen;
		this.allLen = allLen;
	}

	reset(): void {
		this.all.length = 0;
		this.spark.length = 0;
		this.streaming = false;
		this.firstMs = 0;
		this.chars = 0;
		this.recorded = 0;
		this.sorted = [];
		this.sortedAt = -1;
		// A reset also forgets the heartbeat, so the first beat afterwards only sets a fresh baseline instead of reading a stale gap as a stall.
		this.heartbeat = undefined;
		this.stalledAt = 0;
		this.suspect = false;
	}

	/** The first footer tick of a run re-baselines the heartbeat, so the gap across a long idle between runs is not read as a stall. */
	beginRun(now: number): void {
		this.heartbeat = { baseline: now, periods: new Map() };
	}

	/** A timer that starts mid-run begins from its own start time, so an idle run baseline cannot look like a stall. */
	armTimer(periodMs: number, now: number): void {
		if (this.heartbeat === undefined) this.heartbeat = { baseline: now, periods: new Map() };
		this.heartbeat.periods.set(periodMs, now);
	}

	/** One heartbeat from a footer timer: a tick late by more than its period plus the grace marks the loop as blocked, whether or not a message is streaming. */
	beat(now: number, periodMs: number): void {
		const hb = this.heartbeat;
		// A first beat has no predecessor to measure a gap against, so it only sets the baseline.
		if (hb === undefined) {
			this.heartbeat = { baseline: now, periods: new Map([[periodMs, now]]) };
			return;
		}
		// A timer whose first tick lands after the run baseline is measured against that baseline; after that,
		// only its own period's previous tick counts, so a slower timer firing first cannot mask its lateness.
		const previous = hb.periods.get(periodMs) ?? hb.baseline;
		hb.periods.set(periodMs, now);
		// The stall is recorded even while idle, because the message it will taint has not started yet.
		if (now - previous > periodMs + STALL_GRACE_MS) this.stalledAt = now;
	}

	start(now = Date.now()): void {
		this.streaming = true;
		this.firstMs = 0;
		this.chars = 0;
		// A fresh message starts innocent; only a stall still inside its resume window can make it suspect.
		this.suspect = false;
		// A stall that ended well before this message began says nothing about it, so it stops tainting anything.
		if (this.stalledAt !== 0 && now - this.stalledAt >= RESUME_WINDOW_MS) this.stalledAt = 0;
	}

	/** Streaming stopped without a completed message (Esc / error): nothing is recorded for it. */
	abort(): void {
		this.streaming = false;
	}

	delta(chars: number, now: number): void {
		if (!this.streaming) return;
		if (this.firstMs === 0) {
			this.firstMs = now;
			// The first delta's own arrival was pushed back by the block, so nothing measured from it describes the model.
			if (this.stalledAt !== 0 && now - this.stalledAt < RESUME_WINDOW_MS) this.suspect = true;
		}
		this.chars += chars;
	}

	/** Current speed while streaming; `null` until the first delta plus 300ms, or when not streaming. */
	live(now: number): number | null {
		if (!this.streaming || this.suspect || this.firstMs === 0 || now - this.firstMs < 300) return null;
		return tokEst(this.chars) / ((now - this.firstMs) / 1000);
	}

	/** Records one sample and returns it; `undefined` when nothing is streaming (so a repeated or post-abort `end()` never double-records) or the message is not measurable. */
	end(output: number | undefined, now: number): number | undefined {
		if (!this.streaming) return undefined;
		this.streaming = false;
		// A suspect message's whole measuring window is blocked time, so recording it would poison the history it feeds.
		if (this.suspect) return undefined;
		if (this.firstMs === 0) return undefined;
		const tokens = output !== undefined && output > 0 ? output : tokEst(this.chars);
		const elapsed = (now - this.firstMs) / 1000;
		if (elapsed < 0.1 || tokens === 0) return undefined;
		const v = tokens / elapsed;
		this.all.push(v);
		if (this.all.length > this.allLen) this.all.shift();
		this.spark.push(v);
		if (this.spark.length > this.historyLen) this.spark.shift();
		this.recorded++;
		return v;
	}

	/** Everything a display needs for one render: the live rate while streaming, the history, the session statistics. */
	view(now: number): TpsView {
		const s = this.stats();
		return { streaming: this.streaming, live: this.live(now), spark: this.spark, mu: s.mu, p95: s.p95 };
	}

	/** `mu` and `p95` (nearest-rank) over all samples; zeros when empty. */
	stats(): TpsStats {
		// The footer renders every frame; the order statistics only change when a sample is recorded.
		if (this.sortedAt !== this.recorded) {
			this.sorted = [...this.all].sort((a, b) => a - b);
			this.sortedAt = this.recorded;
		}
		const mu = this.sorted.length === 0 ? 0 : this.sorted.reduce((a, b) => a + b, 0) / this.sorted.length;
		const p95 = this.sorted.length === 0 ? 0 : this.sorted[Math.ceil(this.sorted.length * 0.95) - 1]!;
		return { mu, p95 };
	}
}

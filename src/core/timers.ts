// ── Timers ───────────────────────────────────────────────────────────────────

/** Opaque timer handle returned by `Timers` (Node `Timeout` in production, a plain token in tests). */
export type TimerHandle = object | number;

/** Timer functions; substitutable so tests can drive periodic ticks and deferred title updates deterministically. */
export interface Timers {
	setInterval(fn: () => void, ms: number): TimerHandle;
	clearInterval(handle: TimerHandle): void;
	setTimeout(fn: () => void, ms: number): TimerHandle;
	clearTimeout(handle: TimerHandle): void;
}

export const SYSTEM_TIMERS: Timers = {
	setInterval: (fn, ms) => {
		const handle = setInterval(fn, ms);
		handle.unref();
		return handle;
	},
	clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
	setTimeout: (fn, ms) => {
		const handle = setTimeout(fn, ms);
		handle.unref();
		return handle;
	},
	clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

import { mkdirSync, rmdirSync, statSync } from "node:fs";

/**
 * pi's lock parameters (S1, read from `dist/core/settings-manager.js`): pi takes
 * `lockfile.lockSync(path, { realpath: false })` — a lock directory `<file>.lock` created with mkdir,
 * stale after 10 s, refreshed every 5 s — and on `ELOCKED` retries 10 times, 20 ms apart, then gives up.
 */
export interface LockPolicy {
	readonly staleMs: number;
	readonly retryMs: number;
	readonly retries: number;
}

/** pi's timings, with only the patience grown: a person is waiting on this write, not another machine. */
export const PI_LOCK: LockPolicy = { staleMs: 10_000, retryMs: 20, retries: 100 };

/** The disk effects of the lock, injected so tests can compress the waiting and stand in for the directory. */
export interface LockIo {
	mkdir(path: string): void;
	rmdir(path: string): void;
	stat(path: string): { readonly mtimeMs: number } | undefined;
	sleep(ms: number): Promise<void>;
}

/** The system bindings of the lock port; the store reuses them so both ports cannot drift apart. */
export const SYSTEM_LOCK_IO: LockIo = {
	mkdir: (path) => mkdirSync(path),
	rmdir: (path) => rmdirSync(path),
	stat: (path) => {
		try {
			return statSync(path);
		} catch (error) {
			// The holder released the directory in this instant; the acquire loop retries without a sleep.
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
			throw error;
		}
	},
	sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const isEnoent = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === "ENOENT";

/** Thrown once the retry budget is spent on a lock that never clears; the store maps it to `lock-busy`. */
export class LockBusyError extends Error {
	readonly path: string;

	constructor(path: string) {
		super(`the lock directory ${path} stayed held past the retry budget`);
		this.name = "LockBusyError";
		this.path = path;
	}
}

/**
 * Acquires `<file>.lock` with mkdir (waiting asynchronously while it exists), runs the synchronous critical
 * section, and releases. The critical section is synchronous, so the lock is never held long enough to need
 * the 5 s mtime refresh pi performs, and because the store locks before it reads while pi reads a missing
 * file without a lock, the two writers can only ever interleave at whole critical sections.
 */
export async function withFileLock<T>(
	file: string,
	critical: () => T,
	options?: { readonly policy?: Partial<LockPolicy>; readonly io?: Partial<LockIo> },
): Promise<T> {
	const policy = { ...PI_LOCK, ...options?.policy };
	const io = { ...SYSTEM_LOCK_IO, ...options?.io };
	const lockDir = `${file}.lock`;
	// The release runs on both exits of the critical section: a stuck lock would deadlock every later
	// write, including this store's own retry. Only a lock someone else already reaped may be ignored;
	// any other release failure is real and replaces the critical section's outcome.
	const release = () => {
		try {
			io.rmdir(lockDir);
		} catch (releaseError) {
			if (!isEnoent(releaseError)) throw releaseError;
		}
	};
	// `retries` counts mkdir attempts, so pi's 10 become a person-scale patience of about two seconds here.
	let attempts = 0;
	while (true) {
		try {
			io.mkdir(lockDir);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
			const held = io.stat(lockDir);
			// The holder released it between mkdir and stat: retry at once, without spending a sleep.
			if (held === undefined) continue;
			// A lock older than the stale window was abandoned by a dead holder: clear it and take over,
			// ignoring the release race where another waiter reaped it first.
			if (Date.now() - held.mtimeMs > policy.staleMs) {
				try {
					io.rmdir(lockDir);
				} catch (releaseError) {
					if (!isEnoent(releaseError)) throw releaseError;
				}
				continue;
			}
			if (++attempts >= policy.retries) throw new LockBusyError(lockDir);
			await io.sleep(policy.retryMs);
			continue;
		}
		let result: T;
		try {
			result = critical();
		} catch (criticalError) {
			release();
			throw criticalError;
		}
		release();
		return result;
	}
}

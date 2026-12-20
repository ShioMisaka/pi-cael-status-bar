import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
	CAEL_ROOT,
	deleteLeaf,
	readScopeFiles,
	type Scope,
	type ScopeFiles,
	type SettingsPaths,
	type SettingValue,
	setLeaf,
} from "../settings/index.ts";
import { formatJson, type JsonObject, readJsonFile } from "./json-file.ts";
import { LockBusyError, type LockIo, type LockPolicy, SYSTEM_LOCK_IO, withFileLock } from "./lock.ts";

/**
 * Why a write did not happen. `untrusted` refused before the lock was even taken; `invalid-json`,
 * `not-an-object` and `namespace-not-an-object` refused after reading inside the lock; `lock-busy` spent
 * the retry budget waiting; `verify-mismatch` wrote but the file did not keep the written root; `io-error`
 * is any other disk failure.
 */
export type WriteFailure =
	| "untrusted"
	| "invalid-json"
	| "not-an-object"
	| "namespace-not-an-object"
	| "lock-busy"
	| "verify-mismatch"
	| "io-error";

/** A write either landed and was verified, or reports the file it refused to touch and why. */
export type WriteResult =
	| { readonly ok: true }
	| { readonly ok: false; readonly reason: WriteFailure; readonly path: string; readonly detail?: string };

/** The file effects of a write plus the lock's effects, as one port so a test can stand in for the whole disk. */
export interface StoreIo extends Partial<LockIo> {
	readFile(path: string): string;
	writeFile(path: string, data: string): void;
	rename(from: string, to: string): void;
}

export interface StoreOptions {
	readonly cwd: string;
	readonly trusted: boolean;
	readonly paths: SettingsPaths;
	readonly io?: Partial<StoreIo>;
	readonly lock?: Partial<LockPolicy>;
}

export interface SettingsStore {
	readonly paths: SettingsPaths;
	read(): ScopeFiles;
	set(scope: Scope, namespace: string, patch: Readonly<Record<string, SettingValue>>): Promise<WriteResult>;
	clear(scope: Scope, namespace: string, keys: readonly string[]): Promise<WriteResult>;
}

/** The system bindings of the store's port, on top of the lock's: the three file effects of the write. */
const SYSTEM_IO: StoreIo = {
	...SYSTEM_LOCK_IO,
	readFile: (path) => readFileSync(path, "utf-8"),
	writeFile: (path, data) => writeFileSync(path, data, "utf-8"),
	rename: (from, to) => renameSync(from, to),
};

/** One planned leaf of a write: a set carries its new value, a clear removes the leaf instead. */
interface LeafChange {
	/** The leaf key relative to the namespace; dots nest, so `context.turns` lands at `cael.<ns>.context.turns`. */
	readonly key: string;
	readonly value: unknown;
	readonly remove: boolean;
}

const isBranch = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** Compares two JSON values by content: the verify step must accept any root that comes back as plain data. */
function jsonEquals(left: unknown, right: unknown): boolean {
	if (left === right) return true;
	if (typeof left !== "object" || typeof right !== "object" || left === null || right === null) return false;
	if (Array.isArray(left) !== Array.isArray(right)) return false;
	const leftRecord = left as Record<string, unknown>;
	const rightRecord = right as Record<string, unknown>;
	const leftKeys = Object.keys(leftRecord);
	if (leftKeys.length !== Object.keys(rightRecord).length) return false;
	return leftKeys.every((key) => key in rightRecord && jsonEquals(leftRecord[key], rightRecord[key]));
}

// The tmp sibling is named with the pid and a per-process counter, so concurrent writers never collide.
let tmpCounter = 0;

/**
 * The nine rules of C4, in order, inside the caller's lock: read; refuse a broken file; start from {} when
 * the file is missing; walk cael and the namespace, refusing present-but-not-object spaces; refuse a leaf
 * whose parent is not an object; apply the leaves; return ok without writing when nothing changed; write
 * a `<file>.<pid>.<n>.tmp` sibling and rename it over the file; read the result back and compare it.
 */
function writeLeaves(file: string, io: StoreIo, namespace: string, changes: readonly LeafChange[]): WriteResult {
	// The read happens inside the caller's lock, so pi's concurrent write cannot slip between read and write.
	const state = readJsonFile(file, io);
	// A broken file is never repaired by a write: the refusal names the file and the parser's own error.
	if (state.status === "invalid") {
		return {
			ok: false,
			// A non-object root keeps its own reason; only a parse failure is `invalid-json`.
			reason: state.reason === "not-an-object" ? "not-an-object" : "invalid-json",
			path: file,
			detail: state.error,
		};
	}
	// A missing file is the normal first run: the change starts from an empty root and creates the file.
	const root: JsonObject = state.status === "ok" ? state.root : {};

	// The walk creates absent spaces by applying the leaves below, but a present value that is not an
	// object would be destroyed by that apply, so it refuses the write instead.
	const cael = root[CAEL_ROOT];
	if (cael !== undefined && !isBranch(cael)) return { ok: false, reason: "namespace-not-an-object", path: file };
	const space = isBranch(cael) ? cael[namespace] : undefined;
	if (space !== undefined && !isBranch(space)) return { ok: false, reason: "namespace-not-an-object", path: file };

	// A leaf whose parent chain runs into a present-but-not-object value cannot be written without
	// destroying that value, so the same refusal covers every intermediate below the namespace.
	for (const change of changes) {
		let parent: unknown = space;
		for (const part of change.key.split(".").slice(0, -1)) {
			if (parent !== undefined && !isBranch(parent)) {
				return { ok: false, reason: "namespace-not-an-object", path: file };
			}
			parent = isBranch(parent) ? parent[part] : undefined;
		}
		if (parent !== undefined && !isBranch(parent)) {
			return { ok: false, reason: "namespace-not-an-object", path: file };
		}
	}

	// The leaves are applied to pure clones, so a refusal above has already left the file alone.
	let next: JsonObject = root;
	for (const change of changes) {
		const path = `${CAEL_ROOT}.${namespace}.${change.key}`;
		next = change.remove ? deleteLeaf(next, path).root : setLeaf(next, path, change.value);
	}
	// Nothing to change writes nothing at all: an equal value or an absent leaf to clear lands here.
	if (jsonEquals(next, root)) return { ok: true };

	// The tmp sibling lives next to the file, so the rename over it is atomic within one directory.
	const tmp = `${file}.${process.pid}.${tmpCounter++}.tmp`;
	try {
		io.writeFile(tmp, formatJson(next));
		io.rename(tmp, file);
	} catch (error) {
		// A failed rename must not leave .tmp litter next to the settings file; the sweep is best effort.
		try {
			unlinkSync(tmp);
		} catch {
			// Nothing to sweep: the tmp was never created or is already gone.
		}
		throw error;
	}

	// The verify closes the loop: whatever came back from the disk must be the root that was written.
	const back = readJsonFile(file, io);
	if (back.status !== "ok" || !jsonEquals(back.root, next)) {
		// The intended leaves in the detail show exactly which values did not survive the round trip;
		// a clear marks its leaf null, because removal cannot be shown by a value.
		const intended = Object.fromEntries(
			changes.map((change) => [`${CAEL_ROOT}.${namespace}.${change.key}`, change.remove ? null : change.value]),
		);
		return { ok: false, reason: "verify-mismatch", path: file, detail: JSON.stringify(intended) };
	}
	return { ok: true };
}

/**
 * Opens the one safe writer for the two settings files. Every write takes pi's lock before it reads,
 * applies its leaves through pure clones, replaces the file atomically and verifies what landed, so a
 * write next to a running pi never loses a key — its own or pi's.
 */
export function openSettingsStore(options: StoreOptions): SettingsStore {
	const { paths, trusted } = options;
	const io: StoreIo = { ...SYSTEM_IO, ...options.io };
	const read = (): ScopeFiles => readScopeFiles(paths, { trusted, io: { readFile: io.readFile } });

	// Both writes share one path: the lock wraps the whole read-apply-write-verify critical section, and
	// every failure either comes back as a WriteResult from the walk or is mapped to one here.
	const write = async (scope: Scope, namespace: string, changes: readonly LeafChange[]): Promise<WriteResult> => {
		// Trust is checked before the lock is even taken: an untrusted project must not touch its file.
		if (scope === "project" && !trusted) return { ok: false, reason: "untrusted", path: paths.project };
		const file = paths[scope];
		try {
			// pi creates a settings file's directory before its own first save, and a missing file is the
			// supported first-run state here too, so the directory is prepared before the lock is taken —
			// inside the mapped failure path, because a directory that cannot be created (a regular file
			// in the way, an unwritable parent) is the same class of disk failure as a refused lock. The
			// lock directory itself is then created with a plain mkdir, exactly as pi's protocol does.
			mkdirSync(dirname(file), { recursive: true });
			return await withFileLock(file, () => writeLeaves(file, io, namespace, changes), {
				policy: options.lock,
				io,
			});
		} catch (error) {
			if (error instanceof LockBusyError) return { ok: false, reason: "lock-busy", path: file, detail: error.path };
			return {
				ok: false,
				reason: "io-error",
				path: file,
				detail: error instanceof Error ? error.message : String(error),
			};
		}
	};

	return {
		paths,
		read,
		set: (scope, namespace, patch) =>
			write(
				scope,
				namespace,
				Object.entries(patch).map(([key, value]) => ({ key, value, remove: false })),
			),
		clear: (scope, namespace, keys) =>
			write(
				scope,
				namespace,
				keys.map((key) => ({ key, value: undefined, remove: true })),
			),
	};
}

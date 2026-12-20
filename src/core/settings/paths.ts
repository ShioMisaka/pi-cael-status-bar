import type { JsonObject } from "../store/index.ts";

/** The root namespace Cael's own settings live under: `cael.<table>.<key>`. */
export const CAEL_ROOT = "cael";

/** The root the pre-Cael settings live under; a new key always wins over its legacy key. */
export const LEGACY_ROOT = "piPrism";

const isBranch = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads a dotted leaf path; `undefined` once the walk passes a key its object does not own or a value that is not an object. */
// pi-lens-ignore: no-unknown-returns — the leaf is raw file data; the caller's checkValue is the parse.
export function getLeaf(root: unknown, path: string): unknown {
	// Own keys only: the tree is JSON data, so nothing inherited was ever set, and a walk can never reach through a prototype.
	return path
		.split(".")
		.reduce((node, key) => (isBranch(node) && Object.hasOwn(node, key) ? node[key] : undefined), root);
}

/**
 * The object under a key its parent owns, `undefined` for anything else: a missing key, an inherited one or a
 * value that is no object. Reading own keys only keeps a walk from reaching through a prototype.
 */
const ownBranch = (node: unknown, key: string): Record<string, unknown> | undefined =>
	isBranch(node) && Object.hasOwn(node, key) && isBranch(node[key]) ? node[key] : undefined;

/**
 * A new object with one entry set: an existing key keeps its place, a new one is appended. A computed key in a
 * literal defines an own property, so a `__proto__` segment stays plain data instead of becoming the prototype.
 */
const withEntry = (object: JsonObject, key: string, value: unknown): JsonObject => ({ ...object, [key]: value });

/** Writes a leaf into a new root: every object along the path is cloned, existing keys keep their place, new ones are appended. */
export function setLeaf(root: JsonObject, path: string, value: unknown): JsonObject {
	const dot = path.indexOf(".");
	// The last segment is the leaf; each earlier one names a branch that is either cloned or created empty.
	if (dot === -1) return withEntry(root, path, value);
	const head = path.slice(0, dot);
	const child = root[head];
	return withEntry(root, head, setLeaf(isBranch(child) ? child : {}, path.slice(dot + 1), value));
}

/** Removes a leaf from a new root and reports whether it existed; intermediates left empty are pruned, the root itself never is. */
export function deleteLeaf(
	root: JsonObject,
	path: string,
): {
	readonly root: JsonObject;
	readonly removed: boolean;
} {
	const parts = path.split(".");
	const clone: Record<string, unknown> = { ...root };
	const chain: Array<{ parent: Record<string, unknown>; key: string; node: Record<string, unknown> }> = [];
	let current = clone;
	for (let i = 0; i < parts.length - 1; i++) {
		const key = parts[i]!;
		const existing = ownBranch(current, key);
		if (existing === undefined) return { root: clone, removed: false };
		const branch = { ...existing };
		current[key] = branch;
		chain.push({ parent: current, key, node: branch });
		current = branch;
	}
	const leaf = parts.at(-1)!;
	if (!Object.hasOwn(current, leaf)) return { root: clone, removed: false };
	delete current[leaf];
	// Ancestor by ancestor: the first one still holding keys stops the pruning, and the root is never pruned.
	for (let i = chain.length - 1; i >= 0; i--) {
		const step = chain[i]!;
		if (Object.keys(step.node).length > 0) break;
		delete step.parent[step.key];
	}
	return { root: clone, removed: true };
}

/** The full settings path of one leaf: `cael.<tableId>.<key>`. */
export function fullKey(tableId: string, key: string): string {
	return `${CAEL_ROOT}.${tableId}.${key}`;
}

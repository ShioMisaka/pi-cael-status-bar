// Atomic persistence for `piPrism.attention` inside pi's global settings.json.
// Never overwrites corrupted JSON or non-object namespaces, preserves all unrelated keys,
// and resolves paths via pi's `getAgentDir()` so nothing is hard-coded or written inside the package directory.

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";

export interface AttentionPatch {
	enabled?: boolean;
	sound?: boolean;
	volume?: number;
	title?: boolean;
}

export type PersistResult =
	| { ok: true; projectOverrides: readonly (keyof AttentionPatch)[] }
	| { ok: false; reason: string };

const ATTENTION_PATCH_KEYS = [
	"enabled",
	"sound",
	"volume",
	"title",
] as const satisfies readonly (keyof AttentionPatch)[];

export { ATTENTION_PATCH_KEYS };

/** Path to pi's global `settings.json`, respecting `--agent-dir` / `PI_CODING_AGENT_DIR`. */
export function defaultSettingsPath(): string {
	return join(getAgentDir(), "settings.json");
}

/** Path to a project's local `.pi/settings.json`. */
export function projectSettingsPath(cwd: string): string {
	return join(cwd, CONFIG_DIR_NAME, "settings.json");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stripBom(text: string): string {
	return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function parseSettingsObject(
	filePath: string,
): { ok: true; root: Record<string, unknown> } | { ok: false; reason: string } {
	if (!existsSync(filePath)) return { ok: true, root: {} };
	let rawText: string;
	try {
		rawText = readFileSync(filePath, "utf8");
	} catch (err) {
		return { ok: false, reason: err instanceof Error ? err.message : "read failed" };
	}
	if (rawText.trim() === "") return { ok: true, root: {} };
	let parsed: unknown;
	try {
		parsed = JSON.parse(stripBom(rawText));
	} catch {
		return { ok: false, reason: "settings.json contains invalid JSON" };
	}
	if (!isPlainObject(parsed)) return { ok: false, reason: "settings.json root is not an object" };
	return { ok: true, root: parsed };
}

/** Reads valid `piPrism.attention` fields from a settings file; returns undefined when missing, invalid, or empty. */
export function readAttentionFromFile(filePath: string): AttentionPatch | undefined {
	if (!existsSync(filePath)) return undefined;
	const parsed = parseSettingsObject(filePath);
	if (!parsed.ok) return undefined;
	const piPrism = parsed.root.piPrism;
	if (!isPlainObject(piPrism)) return undefined;
	const attn = piPrism.attention;
	if (!isPlainObject(attn)) return undefined;
	const out: AttentionPatch = {};
	if (typeof attn.enabled === "boolean") out.enabled = attn.enabled;
	if (typeof attn.sound === "boolean") out.sound = attn.sound;
	if (typeof attn.volume === "number" && Number.isInteger(attn.volume) && attn.volume >= 0 && attn.volume <= 100)
		out.volume = attn.volume;
	if (typeof attn.title === "boolean") out.title = attn.title;
	return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Atomically merges `patch` into `piPrism.attention` in `filePath`, preserving all other keys.
 * Refuses to overwrite if the file is not valid JSON or if root / `piPrism` / `piPrism.attention` is not an object.
 * When `projectFile` is given, reports any patched keys currently overridden in that project settings file.
 */
export function writeAttentionPatch(filePath: string, patch: AttentionPatch, projectFile?: string): PersistResult {
	const loaded = parseSettingsObject(filePath);
	if (!loaded.ok) return loaded;

	const root = loaded.root;
	const existingPrism = root.piPrism;
	if (existingPrism !== undefined && !isPlainObject(existingPrism)) {
		return { ok: false, reason: "settings.json piPrism is not an object" };
	}
	const prismObj: Record<string, unknown> = existingPrism ? { ...existingPrism } : {};
	const existingAttn = prismObj.attention;
	if (existingAttn !== undefined && !isPlainObject(existingAttn)) {
		return { ok: false, reason: "settings.json piPrism.attention is not an object" };
	}
	const attnObj: Record<string, unknown> = existingAttn ? { ...existingAttn } : {};
	for (const key of ATTENTION_PATCH_KEYS) {
		if (patch[key] !== undefined) attnObj[key] = patch[key];
	}
	prismObj.attention = attnObj;
	const nextRoot = { ...root, piPrism: prismObj };

	const dir = dirname(filePath);
	const tmp = join(dir, `.settings.json.tmp.${process.pid}.${Date.now()}`);
	// pi's SettingsManager uses proper-lockfile; keeping zero runtime dependencies means concurrent writes
	// follow last-writer-wins while atomic rename avoids torn files and preserves the existing mode.
	let existingMode: number | undefined;
	try {
		if (existsSync(filePath)) existingMode = statSync(filePath).mode & 0o777;
	} catch {
		existingMode = undefined;
	}
	try {
		mkdirSync(dir, { recursive: true });
		writeFileSync(tmp, `${JSON.stringify(nextRoot, null, 2)}\n`, "utf8");
		if (existingMode !== undefined) chmodSync(tmp, existingMode);
		renameSync(tmp, filePath);
	} catch (err) {
		try {
			rmSync(tmp, { force: true });
		} catch {
			// Best-effort cleanup of temp file.
		}
		return { ok: false, reason: err instanceof Error ? err.message : "write failed" };
	}

	const projectOverrides: (keyof AttentionPatch)[] = [];
	if (projectFile) {
		const proj = readAttentionFromFile(projectFile);
		if (proj) {
			for (const key of ATTENTION_PATCH_KEYS) {
				if (patch[key] !== undefined && proj[key] !== undefined) projectOverrides.push(key);
			}
		}
	}
	return { ok: true, projectOverrides };
}

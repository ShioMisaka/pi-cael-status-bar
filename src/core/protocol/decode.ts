import type { Localized } from "../i18n/index.ts";
import type { Issue } from "../settings/index.ts";
import type {
	ActionDoneMessage,
	ActionMessage,
	AppliedMessage,
	ApplyMessage,
	OpenMessage,
	QueryMessage,
	RegisterMessage,
	SerializedTable,
} from "./contract.ts";

/** The wire type names of contract C-1; a def outside this list would decode and still crash the first resolve. */
const SETTING_TYPES = ["boolean", "integer", "enum", "string", "text"];

/**
 * The predicates above proved the message's shape field by field; this cast is the boundary where that proof
 * becomes the type, because a `Record<string, unknown>` verified by hand is otherwise unnameable to TypeScript.
 */
function asMessage<M>(data: Record<string, unknown>): M {
	// SAFETY: the decoders' predicate chain above has verified every field of `data` against the message's
	// shape, so the record holds exactly what `M` names; TypeScript cannot follow that proof across `isRecord`.
	return data as unknown as M;
}

/**
 * The bus carries whatever a peer emits, so every message is decoded from `unknown` before use. A decoder
 * returns the typed message or null — never throws — because one plugin's malformed emit must drop on the
 * floor, not take the panel down with it. Unknown fields pass through untouched; only a malformed known
 * field rejects.
 */

function isRecord(data: unknown): data is Record<string, unknown> {
	return typeof data === "object" && data !== null && !Array.isArray(data);
}

/** A Localized needs at least one language as a string; a present but non-string language is malformed. */
function isLocalizedString(data: unknown): data is Localized {
	if (!isRecord(data)) return false;
	if (data.en !== undefined && typeof data.en !== "string") return false;
	if (data.zh !== undefined && typeof data.zh !== "string") return false;
	return typeof data.en === "string" || typeof data.zh === "string";
}

function isStringArray(data: unknown): data is string[] {
	return Array.isArray(data) && data.every((entry) => typeof entry === "string");
}

function isValue(data: unknown): data is boolean | number | string {
	return typeof data === "boolean" || typeof data === "number" || typeof data === "string";
}

function isValueMap(data: unknown): data is Record<string, boolean | number | string> {
	return isRecord(data) && Object.values(data).every(isValue);
}

function isIssue(data: unknown): data is Issue {
	return (
		isRecord(data) &&
		typeof data.key === "string" &&
		(data.scope === "user" || data.scope === "project") &&
		typeof data.legacy === "boolean" &&
		isLocalizedString(data.message)
	);
}

export function isSerializedTable(data: unknown): data is SerializedTable {
	if (!isRecord(data)) return false;
	if (typeof data.id !== "string") return false;
	if (!isLocalizedString(data.title) || !isLocalizedString(data.summary)) return false;
	if (!Array.isArray(data.settings) || data.settings.length === 0) return false;
	for (const def of data.settings) {
		if (!isRecord(def)) return false;
		if (typeof def.key !== "string") return false;
		// The row type must be one the resolver's checkValue implements; a row the engine cannot validate
		// would decode fine and still crash the first resolve that meets a set value for it.
		if (typeof def.type !== "string" || !SETTING_TYPES.includes(def.type)) return false;
		if (!isValue(def.default)) return false;
		if (!isLocalizedString(def.label) || !isLocalizedString(def.description)) return false;
		if (def.range !== undefined) {
			if (!isRecord(def.range)) return false;
			for (const edge of [def.range.min, def.range.max, def.range.step]) {
				if (typeof edge !== "number" || !Number.isFinite(edge)) return false;
			}
		}
		if (def.options !== undefined && !(Array.isArray(def.options) && def.options.every(isValue))) return false;
		if (def.format !== undefined && def.format !== "model-ref") return false;
		if (def.requiresReload !== undefined && typeof def.requiresReload !== "boolean") return false;
		if (def.userOnly !== undefined && typeof def.userOnly !== "boolean") return false;
		if (def.legacy !== undefined && !isStringArray(def.legacy)) return false;
	}
	// A constraint kind the engine does not implement must be refused, not tolerated: resolveTable honors
	// only "at-most" and treats any other holds as always violated, resetting both leaves and pushing two
	// bogus issues on every resolve. The keys must be exactly the pair the rule judges.
	if (data.constraints !== undefined) {
		if (!Array.isArray(data.constraints)) return false;
		for (const constraint of data.constraints) {
			if (!isRecord(constraint)) return false;
			if (!isStringArray(constraint.keys) || constraint.keys.length !== 2) return false;
			if (constraint.holds !== "at-most") return false;
			if (!isLocalizedString(constraint.message)) return false;
		}
	}
	return true;
}

export function decodeQuery(data: unknown): QueryMessage | null {
	if (!isRecord(data)) return null;
	if (typeof data.protocol !== "number") return null;
	if (typeof data.requestId !== "string" || typeof data.panelVersion !== "string") return null;
	return asMessage<QueryMessage>(data);
}

export function decodeRegister(data: unknown): RegisterMessage | null {
	if (!isRecord(data)) return null;
	if (typeof data.protocol !== "number" || typeof data.id !== "string") return null;
	if (data.kind !== "component" && data.kind !== "plugin") return null;
	if (!isLocalizedString(data.title) || typeof data.version !== "string") return null;
	if (data.source !== undefined && typeof data.source !== "string") return null;
	if (data.commands !== undefined) {
		if (!Array.isArray(data.commands)) return null;
		for (const command of data.commands) {
			if (!isRecord(command) || typeof command.name !== "string" || typeof command.description !== "string") {
				return null;
			}
		}
	}
	if (data.actions !== undefined) {
		if (!Array.isArray(data.actions)) return null;
		for (const action of data.actions) {
			if (!isRecord(action) || typeof action.id !== "string" || !isLocalizedString(action.label)) return null;
		}
	}
	if (data.status !== "ok" && data.status !== "error") return null;
	if (data.error !== undefined && !isLocalizedString(data.error)) return null;
	if (typeof data.enabled !== "boolean") return null;
	if (!isValueMap(data.inUse) || !isValueMap(data.loaded)) return null;
	// Which status carries a table is the contract: an ok entry answers with a readable one — without or
	// malformed it is dropped, so the panel never reads settings off an entry that cannot resolve them —
	// while an errored entry has no table to give and is listed as errored, not lost.
	if (data.status === "ok") {
		if (data.table === undefined || !isSerializedTable(data.table)) return null;
	} else if (data.table !== undefined && !isSerializedTable(data.table)) {
		return null;
	}
	return asMessage<RegisterMessage>(data);
}

export function decodeApply(data: unknown): ApplyMessage | null {
	if (!isRecord(data)) return null;
	if (typeof data.requestId !== "string") return null;
	if (data.target !== undefined && typeof data.target !== "string") return null;
	// A reason outside the union has no apply behavior; the panel would silently misapply it.
	if (data.reason !== "edit" && data.reason !== "reset" && data.reason !== "toggle" && data.reason !== "file-sync") {
		return null;
	}
	return asMessage<ApplyMessage>(data);
}

export function decodeApplied(data: unknown): AppliedMessage | null {
	if (!isRecord(data)) return null;
	if (typeof data.id !== "string" || typeof data.requestId !== "string") return null;
	if (!isStringArray(data.changed)) return null;
	if (!Array.isArray(data.issues) || !data.issues.every(isIssue)) return null;
	return asMessage<AppliedMessage>(data);
}

export function decodeAction(data: unknown): ActionMessage | null {
	if (!isRecord(data)) return null;
	if (typeof data.requestId !== "string" || typeof data.target !== "string" || typeof data.action !== "string") {
		return null;
	}
	if (data.args !== undefined && !isValueMap(data.args)) return null;
	return asMessage<ActionMessage>(data);
}

export function decodeActionDone(data: unknown): ActionDoneMessage | null {
	if (!isRecord(data)) return null;
	if (typeof data.id !== "string" || typeof data.requestId !== "string") return null;
	if (data.status !== undefined && !isLocalizedString(data.status)) return null;
	return asMessage<ActionDoneMessage>(data);
}

export function decodeOpen(data: unknown): OpenMessage | null {
	if (!isRecord(data)) return null;
	if (typeof data.target !== "string") return null;
	return asMessage<OpenMessage>(data);
}

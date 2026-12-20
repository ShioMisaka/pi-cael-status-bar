import type { Localized } from "../i18n/index.ts";
import type { Issue, SettingDef, SettingTable, SettingValue } from "../settings/index.ts";
import { isSerializedTable } from "./decode.ts";

export const PROTOCOL_VERSION = 1;

export const CHANNELS = {
	query: "cael:query",
	register: "cael:register",
	apply: "cael:apply",
	applied: "cael:applied",
	action: "cael:action",
	actionDone: "cael:action-done",
	open: "cael:open",
} as const;

export type EntryKind = "component" | "plugin";
export type EntryStatus = "ok" | "error";
export type ApplyReason = "edit" | "reset" | "toggle" | "file-sync";

/** A table as plain JSON — every field, legacy keys included. It travels whole, so the panel resolves origins with the same engine. */
export type SerializedTable = SettingTable;
export type SerializedDef = SettingDef;

export interface Descriptor {
	protocol: number;
	id: string;
	kind: EntryKind;
	title: Localized;
	version: string;
	source?: string;
	commands?: readonly { name: string; description: string }[];
	actions?: readonly { id: string; label: Localized }[];
	/** Absent when the entry failed to load; only an ok register answers with one. */
	table?: SerializedTable;
}

export interface QueryMessage {
	protocol: number;
	requestId: string;
	panelVersion: string;
}

/** The register answer, honest about which status carries what: only an ok entry has a table, only an errored one an error. */
export type RegisterMessage = Descriptor &
	(
		| {
				status: "ok";
				table: SerializedTable;
				enabled: boolean;
				inUse: Readonly<Record<string, SettingValue>>;
				loaded: Readonly<Record<string, SettingValue>>;
		  }
		| {
				status: "error";
				error?: Localized;
				enabled: boolean;
				inUse: Readonly<Record<string, SettingValue>>;
				loaded: Readonly<Record<string, SettingValue>>;
		  }
	);

export interface ApplyMessage {
	requestId: string;
	target?: string;
	reason: ApplyReason;
}

export interface AppliedMessage {
	id: string;
	requestId: string;
	changed: readonly string[];
	issues: readonly Issue[];
}

export interface ActionMessage {
	requestId: string;
	target: string;
	action: string;
	args?: Readonly<Record<string, SettingValue>>;
}

export interface ActionDoneMessage {
	id: string;
	requestId: string;
	status?: Localized;
}

export interface OpenMessage {
	target: string;
}

export function serializeTable(table: SettingTable): SerializedTable {
	// A JSON round trip: the wire carries plain data only, so functions cannot exist and undefined optional
	// fields disappear instead of arriving as `null` a resolver might mistake for a set value. The projection
	// to plain JSON is the point, not a deep clone, and a table is static data the parse cannot reject.
	// pi-lens-ignore: prefer-structured-clone, ts-json-stringify-parse, unchecked-throwing-call
	return JSON.parse(JSON.stringify(table)) as SerializedTable;
}

export function deserializeTable(data: unknown): SettingTable | null {
	// The predicate is the shape contract: a malformed table is refused (null), never repaired field by field,
	// so the panel can list the sending entry as errored instead of feeding the resolver something it would
	// crash on. Unknown fields pass through untouched for forward compatibility.
	if (!isSerializedTable(data)) return null;
	// `constraints` may be absent on the wire, but resolveTable always iterates the list — fill the empty one.
	return { ...data, constraints: data.constraints ?? [] } as SettingTable;
}

export function protocolCompatible(version: unknown): boolean {
	// Strict identity: the protocol is a number, so the string "1" and undefined are different protocols, and a
	// mismatched register must still decode — the panel shows such an entry read-only rather than dropping it.
	return version === PROTOCOL_VERSION;
}

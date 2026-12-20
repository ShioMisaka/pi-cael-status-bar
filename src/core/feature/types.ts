import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Localized } from "../i18n/index.ts";
import type { EntryKind } from "../protocol/index.ts";
import type { SettingTable, SettingValue } from "../settings/index.ts";
import type { StoreIo } from "../store/index.ts";

/** What an entry's factory hands its feature: the resolved config and the live runtime, if any. */
export interface FeatureHandle<C> {
	config(): C;
	runtime(): FeatureRuntime<C> | undefined;
}

/** The feature's own controller; every hook is optional and every hook may be async where pi awaits. */
// The type parameter is a phantom (`_C` — deliberately unused): it ties a runtime to its feature's config type at
// `runtime()` and `create`, while the hooks themselves are config-free by contract C-5.
export interface FeatureRuntime<_C> {
	start?(ctx: ExtensionContext): void | Promise<void>; // turned on, or a session started with it on
	update?(ctx: ExtensionContext, changed: readonly string[]): void; // settings applied while on; changed = leaf keys
	stop?(ctx: ExtensionContext): void; // turned off: stop everything visible now
	shutdown?(): void; // session_shutdown while on
	// biome-ignore lint/suspicious/noConfusingVoidType: contract C-5's spelling — an action declines to speak by falling off the end, not by returning a deliberate undefined.
	action?(ctx: ExtensionContext, action: string, args: Readonly<Record<string, SettingValue>>): Localized | void;
}

/** What `entryPoints.register` gets: the feature handle plus the session context the registration happens in. */
export interface EntryPointHost<C> extends FeatureHandle<C> {
	readonly ctx: ExtensionContext;
}

/** A feature as one declarative value: the wire descriptor, the settings table, and the runtime factory. */
export interface FeatureSpec<C> {
	readonly descriptor: {
		id: string;
		kind: EntryKind;
		title: Localized;
		version: string;
		source?: string;
		commands?: readonly { name: string; description: string }[];
		actions?: readonly { id: string; label: Localized }[];
	};
	readonly table: SettingTable<C>;
	/** Runs once while pi loads the entry, whatever the enabled state. */
	factory?(pi: ExtensionAPI, handle: FeatureHandle<C>): void;
	/** `always`: registered at every session_start. `enabled`: only while the feature is enabled then. */
	readonly entryPoints?: {
		readonly when: "always" | "enabled";
		register(pi: ExtensionAPI, host: EntryPointHost<C>): void;
	};
	create(handle: FeatureHandle<C>): FeatureRuntime<C>;
}

/** The host's side-effect boundary: a partial store port rides through to `openSettingsStore` untouched. */
export interface FeatureDeps {
	readonly io?: Partial<StoreIo>;
}

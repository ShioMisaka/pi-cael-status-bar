// The settings subsystem's one door: declarations, leaf paths, validation, layers and resolution.
export {
	bool,
	type ConfigOf,
	defineTable,
	int,
	oneOf,
	type PairConstraint,
	type Range,
	type SettingDef,
	type SettingsOf,
	type SettingTable,
	type SettingType,
	type SettingValue,
	str,
	tableProblems,
	text,
} from "./defs.ts";
export {
	mergedLayers,
	type Scope,
	type ScopeFiles,
	type SettingLayer,
	type SettingsPaths,
	scopeLayers,
} from "./layers.ts";
export { legacyPatch } from "./legacy.ts";
export { CAEL_ROOT, deleteLeaf, fullKey, getLeaf, LEGACY_ROOT, setLeaf } from "./paths.ts";
export { type ReadOptions, readScopeFiles, settingsPaths } from "./read.ts";
export { type Issue, type Origin, type Resolved, resolveTable } from "./resolve.ts";
export { type Check, checkValue, FORMATS } from "./validate.ts";

// The feature subsystem's one door: the FeatureSpec contract and the host that turns it into a switchable entry.
export { runFeature } from "./host.ts";
export type {
	EntryPointHost,
	FeatureDeps,
	FeatureHandle,
	FeatureRuntime,
	FeatureSpec,
} from "./types.ts";

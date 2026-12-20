import { join, resolve } from "node:path";
import { CONFIG_DIR_NAME, getAgentDir } from "@earendil-works/pi-coding-agent";
import { readJsonFile } from "../store/index.ts";
import type { ScopeFiles, SettingsPaths } from "./layers.ts";

/** Where the two settings files live: the agent dir's own file and the project's file inside its config directory. */
export function settingsPaths(cwd: string): SettingsPaths {
	// pi resolves the working directory before joining, so a relative cwd lands on the same file it would.
	return {
		user: join(getAgentDir(), "settings.json"),
		project: join(resolve(cwd), CONFIG_DIR_NAME, "settings.json"),
	};
}

/** The knobs of a scope read: whether the project may be read at all, and the port its file reads go through. */
export interface ReadOptions {
	readonly trusted: boolean;
	readonly io?: { readFile(path: string): string };
}

/**
 * Reads the user file always and the project file only when the project is trusted: trusting a project is
 * what allows it to carry settings at all (C5), so an untrusted project's entry is `untrusted` without any
 * open. The port is passed through to both reads, so tests can stand in for the disk.
 */
export function readScopeFiles(paths: SettingsPaths, options: ReadOptions): ScopeFiles {
	return {
		paths,
		user: readJsonFile(paths.user, options.io),
		project: options.trusted ? readJsonFile(paths.project, options.io) : { status: "untrusted" },
	};
}

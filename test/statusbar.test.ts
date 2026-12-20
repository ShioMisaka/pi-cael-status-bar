import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import type { TimerHandle, Timers } from "../src/core/index.ts";
import { DEFAULTS } from "../src/status-bar/index.ts";
import { createStatusbar } from "../src/statusbar.ts";
import { T } from "./support/theme.ts";

test("statusbar: a stale footer's dispose leaves the newer footer's host and poll timer alone", () => {
	const timersState = new Map<TimerHandle, { fn: () => void; ms: number }>();
	const timers: Timers = {
		setInterval: (fn, ms) => {
			const handle = { fn, ms };
			timersState.set(handle, handle);
			return handle;
		},
		clearInterval: (handle) => timersState.delete(handle),
		setTimeout: () => ({ fn: () => {}, ms: 0 }),
		clearTimeout: () => {},
	};
	const tui = { terminal: { rows: 30, columns: 100 }, requestRender: () => {} } as unknown as TUI;
	const footerData = {
		getGitBranch: () => null,
		onBranchChange: () => () => {},
	};
	const made: { render(width: number): readonly string[]; dispose?: () => void }[] = [];
	const ctx = {
		mode: "tui",
		cwd: "/home/me/proj",
		getContextUsage: () => ({ tokens: 0, contextWindow: 0, percent: 10 }),
		sessionManager: {
			getSessionId: () => "s1",
			getLeafId: () => null,
			getEntries: () => [],
			getHeader: () => undefined,
		},
		ui: {
			setFooter: (
				factory:
					| ((...args: unknown[]) => { render(width: number): readonly string[]; dispose?: () => void })
					| undefined,
			) => {
				if (factory) made.push(factory(tui, T, footerData));
			},
		},
	} as unknown as ExtensionContext;

	const statusbar = createStatusbar({
		timers,
		git: async () => null,
		agents: { active: () => ({ agents: 0, workflows: 0 }), busy: () => false, total: () => 0, clear: () => {} },
		getCtx: () => ctx,
		getConfig: () => DEFAULTS,
	});
	statusbar.installFooter();
	statusbar.installFooter();
	assert.equal(made.length, 2);
	assert.equal(timersState.size, 2, "each footer owns its own poll until disposed");
	// Simulate pi creating the new footer before the old one's dispose runs.
	made[0]!.dispose!();
	assert.equal(timersState.size, 1, "the stale dispose removed only its own poll");
	assert.ok(made[1]!.render(300).length > 0, "the newer footer still has its host");
	made[1]!.dispose!();
	assert.equal(timersState.size, 0);
	assert.deepEqual(made[1]!.render(300), []);
});

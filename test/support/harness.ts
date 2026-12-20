import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";
import type { ExtensionAPI, Theme } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import {
	type ReasoningCapable,
	settingsPaths,
	type ThinkingLevel,
	type TimerHandle,
	type Timers,
} from "../../src/core/index.ts";
import type { GitRunner } from "../../src/git.ts";
import type { EntryLike } from "../../src/session.ts";
import { statusBar } from "../../src/status-bar/index.ts";
import { plain, T } from "./theme.ts";

// Every harness owns a temporary agent directory, so the settings files the entry reads and writes are
// the harness's own and the real settings file is never touched. Each file's tests run in their own
// process, so the environment variable cannot leak past the file; the directories are removed once the
// file's last test has run.
const dirs: string[] = [];
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
after(() => {
	if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
	else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** Drives the entry the way pi does: registered handlers fire by name against a fake context, timers are manual, git is scripted, settings live in temporary files. A settings closure given here stands in for pi's merged settings and is written to the user file at every session_start; without one the tests write the files themselves. */
export function harness(settings?: () => unknown, options: { branch?: string | null } = {}) {
	const settingsOf = settings ?? (() => ({}));
	const dir = mkdtempSync(join(tmpdir(), "cael-bar-"));
	dirs.push(dir);
	process.env.PI_CODING_AGENT_DIR = dir;
	// The project directory ends in `.pi` so row 1's directory segment reads `.pi`, as it did when the
	// harness faked `/home/me/.pi`; the project settings file then sits one `.pi` deeper.
	const cwd = join(dir, ".pi");
	const paths = settingsPaths(cwd);

	const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
	const bus = new Map<string, ((data: unknown) => void)[]>();
	const commands = new Map<
		string,
		{
			description?: string;
			handler: (args: string, ctx: unknown) => Promise<void> | void;
			getArgumentCompletions?: (prefix: string) => unknown[];
		}
	>();
	const intervals = new Map<TimerHandle, { fn: () => void; ms: number }>();
	const timeouts = new Map<TimerHandle, { fn: () => void; ms: number }>();
	const renders = { n: 0 };
	const toasts: [string, string][] = [];
	const sent: { channel: string; data: unknown }[] = [];
	const session = {
		id: "s1",
		leaf: null as string | null,
		entries: [] as EntryLike[],
	};
	type Footer = { render(width: number): string[]; dispose(): void };
	let footer: Footer | undefined;
	const tui = {
		terminal: { rows: 30, columns: 100 },
		requestRender: () => {
			renders.n++;
		},
	} as unknown as TUI;
	let branch: string | null = options.branch ?? null;
	const branchCbs = new Set<() => void>();
	const gitCalls: [string[], string][] = [];
	let gitReply: GitRunner = async () => null;
	const git: GitRunner = (args, cwd2) => {
		gitCalls.push([args, cwd2]);
		return gitReply(args, cwd2);
	};
	const timers: Timers = {
		setInterval: (fn, ms) => {
			const handle = { fn, ms };
			intervals.set(handle, handle);
			return handle;
		},
		clearInterval: (handle) => {
			intervals.delete(handle);
		},
		setTimeout: (fn, ms) => {
			const handle = { fn, ms };
			timeouts.set(handle, handle);
			return handle;
		},
		clearTimeout: (handle) => {
			timeouts.delete(handle);
		},
	};
	const customCalls: { options: unknown; component: unknown }[] = [];
	let trusted = false;
	const ctx = {
		mode: "tui",
		cwd,
		/** Whether the project's settings may be read or written right now (C5); a test flips it between firings. */
		isProjectTrusted: () => trusted,
		/** The agent's abort signal, as pi hands it to handlers: a run that was Esc'd has it aborted. */
		signal: { aborted: false },
		model: undefined as (ReasoningCapable & { provider?: string; id?: string; name?: string }) | undefined,
		thinkingLevel: undefined as ThinkingLevel | undefined,
		getContextUsage: (): { tokens: number; contextWindow: number; percent: number | null } => ({
			tokens: 0,
			contextWindow: 0,
			percent: 10,
		}),
		sessionManager: {
			getSessionId: () => session.id,
			getLeafId: () => session.leaf,
			getEntries: () => session.entries,
			getHeader: () => undefined,
		},
		ui: {
			setFooter: (
				f:
					| ((
							tui: TUI,
							theme: Theme,
							data: { getGitBranch(): string | null; onBranchChange(cb: () => void): () => void },
					  ) => Footer)
					| undefined,
			) => {
				footer?.dispose();
				footer = f?.(tui, T, {
					getGitBranch: () => branch,
					onBranchChange: (cb: () => void) => {
						branchCbs.add(cb);
						return () => branchCbs.delete(cb);
					},
				});
			},
			notify: (message: string, level: string) => {
				toasts.push([message, level]);
			},
			custom: async (factory: (...args: unknown[]) => unknown, options: unknown) => {
				// pi's contract: the factory gets (tui, theme, keybindings, done) and yields the component.
				customCalls.push({ options, component: await factory(tui, T, {}, () => {}) });
			},
		},
	};
	statusBar(
		{
			on: (name: string, handler: (event: unknown, ctx: unknown) => unknown) => {
				handlers.set(name, handler);
				return () => {};
			},
			events: {
				on: (channel: string, handler: (data: unknown) => void) => {
					const list = bus.get(channel) ?? [];
					list.push(handler);
					bus.set(channel, list);
					return () => {
						const cur = bus.get(channel);
						if (!cur) return;
						const idx = cur.indexOf(handler);
						if (idx >= 0) cur.splice(idx, 1);
					};
				},
				// pi.events is a synchronous broadcast: every emit the entry makes is recorded for the test and
				// delivered to the subscribers, so a `send()` on the command path moves the host the way it
				// does in pi. The subscriber list is copied before the walk, like pi's own dispatch.
				emit: (channel: string, data: unknown) => {
					sent.push({ channel, data });
					for (const handler of [...(bus.get(channel) ?? [])]) handler(data);
				},
			},
			registerCommand: (
				name: string,
				registration: {
					description?: string;
					handler: (args: string, ctx: unknown) => Promise<void> | void;
					getArgumentCompletions?: (prefix: string) => unknown[];
				},
			) => {
				commands.set(name, registration);
			},
			getSettings: () => settingsOf(),
		} as unknown as ExtensionAPI,
		{ timers, git },
	);
	const writeSettings = (): void => {
		mkdirSync(dirname(paths.user), { recursive: true });
		writeFileSync(paths.user, JSON.stringify(settingsOf(), null, 2));
	};
	const write = (file: string, root: object): void => {
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, JSON.stringify(root, null, 2));
	};
	const textOf = (file: string): string => {
		try {
			return readFileSync(file, "utf8");
		} catch {
			return "";
		}
	};
	const fire = (name: string, event: unknown = {}): void => {
		// pi owns the user settings file and hands extensions its merged view; the harness stands in for
		// that write, so a settings closure given to the harness is what the entry reads at session_start.
		if (name === "session_start" && settings !== undefined) writeSettings();
		handlers.get(name)?.(event, ctx);
	};
	const emit = (channel: string, data: unknown = {}): void => {
		for (const fn of bus.get(channel) ?? []) fn(data);
	};
	return {
		ctx,
		cwd,
		session,
		intervals,
		timeouts,
		renders,
		toasts,
		sent,
		customCalls,
		paths,
		fire,
		emit,
		flushTimeouts: () => {
			const entries = [...timeouts.entries()];
			timeouts.clear();
			for (const [, entry] of entries) entry.fn();
		},
		command: (name = "cael:status-bar") => {
			const registration = commands.get(name);
			assert.ok(registration, `no command registered for ${name}`);
			return registration.handler;
		},
		commands,
		footer: () => footer,
		rows: () => footer!.render(300),
		tick: (ms: number) => {
			for (const i of intervals.values()) if (i.ms === ms) i.fn();
		},
		setBranch: (b: string | null) => {
			branch = b;
		},
		branchChange: () => {
			for (const cb of branchCbs) cb();
		},
		branchCbs,
		gitCalls,
		/** Whether the project's settings are trusted right now; flip before session_start or a command. */
		setTrusted: (value: boolean) => {
			trusted = value;
		},
		/** Scripts what the next git runs return, by args. */
		reply: (r: GitRunner) => {
			gitReply = r;
		},
		files: () => ({ user: textOf(paths.user), project: textOf(paths.project) }),
		writeUser: (root: object) => write(paths.user, root),
		writeProject: (root: object) => write(paths.project, root),
		/** Lets every pending read land (the chain is microtasks only). */
		settle: () => new Promise<void>((r) => setImmediate(r)),
	};
}

export const rowWith = (rows: string[], re: RegExp): string => {
	const hit = rows.map(plain).find((r) => re.test(r));
	assert.ok(hit, `no row matches ${re}`);
	return hit;
};
/** The first row whose plain text starts with `prefix` (row 3 by its icon, say) — no regex needed for a fixed prefix. */
export const rowStarting = (rows: string[], prefix: string): string => {
	const hit = rows.map(plain).find((r) => r.startsWith(prefix));
	assert.ok(hit, `no row starts with ${JSON.stringify(prefix)}`);
	return hit;
};
export const LEAD = " "; // under blocks (the default style) rows 2 and 3 start one cell in, under row 1's first block

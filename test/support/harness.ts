import assert from "node:assert/strict";
import type { ExtensionAPI, Theme, ToolRendererResolver } from "@earendil-works/pi-coding-agent";
import type { EditorTheme, TUI } from "@earendil-works/pi-tui";
import prism from "../../index.ts";
import type { AttentionIO, AttentionPatch, PersistResult, SoundKind } from "../../src/attention/index.ts";
import type { BranchEntryLike, EditorFactory, EnhanceIO, EnhanceModel, EnhanceReply } from "../../src/enhance/index.ts";
import type { GitRunner } from "../../src/git.ts";
import type { EntryLike } from "../../src/session.ts";
import type { ReasoningCapable, ThinkingLevel } from "../../src/thinking.ts";
import type { TimerHandle, Timers } from "../../src/timers.ts";
import { plain, T } from "./theme.ts";

/** One enhancement model call as the flow made it, so tests can assert on the request and script the reply. */
export interface EnhanceCall {
	model: EnhanceModel;
	systemPrompt: string;
	userText: string;
	options: { reasoning: ThinkingLevel | undefined; signal: AbortSignal };
}

/** Drives the entry the way pi does: registered handlers fire by name against a fake context, timers are manual, git is scripted. */
export function harness(settings: () => unknown = () => ({}), options: { branch?: string | null } = {}) {
	const handlers = new Map<string, (event: unknown, ctx: unknown) => unknown>();
	const bus = new Map<string, ((data: unknown) => void)[]>();
	const commands = new Map<string, { handler: (args: string, ctx: unknown) => Promise<void> }>();
	const shortcuts = new Map<string, { description?: string; handler: (ctx: unknown) => Promise<void> | void }>();
	const intervals = new Map<TimerHandle, { fn: () => void; ms: number }>();
	const timeouts = new Map<TimerHandle, { fn: () => void; ms: number }>();
	const renders = { n: 0 };
	const toasts: [string, string][] = [];
	const titles: string[] = [];
	// Every `ctx.ui.setWorkingMessage` call's argument, `undefined` when called with none: pi's own status came back.
	const workingMessages: (string | undefined)[] = [];
	const sounds: { kind: SoundKind; volume: number }[] = [];
	const persisted: AttentionPatch[] = [];
	let globalAttention: AttentionPatch | undefined;
	let projectAttention: AttentionPatch | undefined;
	let nextPersistResult: PersistResult | undefined;
	let sessionName: string | undefined;
	const session = {
		id: "s1",
		leaf: null as string | null,
		entries: [] as EntryLike[],
		branch: [] as BranchEntryLike[],
	};
	type Footer = { render(width: number): string[]; dispose(): void };
	let footer: Footer | undefined;
	const tui = {
		terminal: { rows: 30, columns: 100 },
		requestRender: () => {
			renders.n++;
		},
	} as unknown as TUI;
	/** The least an editor needs from the app to be built and drawn: a frame colour and no key that matches. */
	const editorTheme = { borderColor: (text: string) => text, selectList: {} } as unknown as EditorTheme;
	const keybindings = { matches: () => false } as unknown as Parameters<EditorFactory>[2];
	let editorFactory: EditorFactory | undefined;
	let editorComponent: ReturnType<EditorFactory> | undefined;
	const editorSetCalls: (EditorFactory | undefined)[] = [];
	let branch: string | null = options.branch ?? null;
	const branchCbs = new Set<() => void>();
	const gitCalls: [string[], string][] = [];
	let gitReply: GitRunner = async () => null;
	const git: GitRunner = (args, cwd) => {
		gitCalls.push([args, cwd]);
		return gitReply(args, cwd);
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
	const attentionIO: AttentionIO = {
		play: (kind, volume) => {
			sounds.push({ kind, volume });
		},
		persist: (patch) => {
			if (nextPersistResult) {
				const res = nextPersistResult;
				nextPersistResult = undefined;
				if (!res.ok) return res;
				persisted.push(patch);
				globalAttention = { ...globalAttention, ...patch };
				return res;
			}
			persisted.push(patch);
			globalAttention = { ...globalAttention, ...patch };
			const projectOverrides = (["enabled", "sound", "volume", "title"] as const).filter(
				(k) => patch[k] !== undefined && projectAttention?.[k] !== undefined,
			);
			return { ok: true, projectOverrides };
		},
		readGlobal: () => globalAttention,
		readProject: () => projectAttention,
	};
	const customCalls: { options: unknown; component: unknown }[] = [];
	// Every tool-renderer resolver the entry registered, so display tests can resolve rows the way pi would.
	const renderers: ToolRendererResolver[] = [];
	// The enhancement flow's fake I/O: every stream call is recorded and the reply is scripted, so a test
	// can hold a request in flight, resolve it late, or never at all.
	const enhanceCalls: EnhanceCall[] = [];
	let scriptedReply: (call: EnhanceCall) => EnhanceReply | Promise<EnhanceReply> = () => ({
		stopReason: "stop",
		content: [{ type: "text", text: "ENHANCED" }],
	});
	let promptFile: string | undefined;
	let models: EnhanceModel[] = [];
	const fakeEnhanceIO: EnhanceIO = {
		stream: async (_ctx, model, systemPrompt, userText, options) => {
			const call: EnhanceCall = { model, systemPrompt, userText, options };
			enhanceCalls.push(call);
			return await scriptedReply(call);
		},
		readPromptFile: (_path) => promptFile,
	};
	let editor = "";
	const editorWrites: string[] = [];
	const widgets = new Map<string, unknown>();
	const widgetOptions: Record<string, unknown> = {};
	const ctx = {
		mode: "tui",
		cwd: "/home/me/.pi",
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
			getBranch: () => session.branch,
			getHeader: () => undefined,
		},
		modelRegistry: {
			getAll: (): EnhanceModel[] => models,
			find: (provider: string, modelId: string): EnhanceModel | undefined =>
				models.find((m) => m.provider === provider && m.id === modelId),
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
			setTitle: (title: string) => {
				titles.push(title);
			},
			setWorkingMessage: (message?: string) => {
				workingMessages.push(message);
			},
			notify: (message: string, level: string) => {
				toasts.push([message, level]);
			},
			custom: async (factory: (...args: unknown[]) => unknown, options: unknown) => {
				// pi's contract: the factory gets (tui, theme, keybindings, done) and yields the component.
				customCalls.push({ options, component: await factory(tui, T, {}, () => {}) });
			},
			getEditorText: () => editor,
			setEditorText: (text: string) => {
				editor = text;
				// Only the flow's own writes are recorded; `setEditor` below stands for the user typing.
				editorWrites.push(text);
			},
			setEditorComponent: (factory: EditorFactory | undefined) => {
				// pi's contract: the factory yields the component at once; undefined puts pi's default editor back.
				editorSetCalls.push(factory);
				editorFactory = factory;
				editorComponent = factory?.(tui, editorTheme, keybindings);
			},
			getEditorComponent: () => editorFactory,
			setWidget: (key: string, content: unknown, options?: unknown) => {
				// pi's contract: content undefined clears the widget, so the map mirrors what pi would show.
				if (content === undefined) widgets.delete(key);
				else widgets.set(key, content);
				if (options !== undefined) widgetOptions[key] = options;
			},
		},
	};
	prism(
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
				emit: () => {},
			},
			registerCommand: (name: string, options: { handler: (args: string, ctx: unknown) => Promise<void> }) => {
				commands.set(name, options);
			},
			registerShortcut: (
				key: string,
				options: { description?: string; handler: (ctx: unknown) => Promise<void> | void },
			) => {
				shortcuts.set(key, options);
			},
			registerToolRenderer: (r: ToolRendererResolver) => {
				renderers.push(r);
			},
			getSettings: () => settings(),
			getSessionName: () => sessionName,
		} as unknown as ExtensionAPI,
		{ timers, git, attentionIO, enhanceIO: fakeEnhanceIO },
	);
	const fire = (name: string, event: unknown = {}): void => {
		handlers.get(name)?.(event, ctx);
	};
	const emit = (channel: string, data: unknown = {}): void => {
		for (const fn of bus.get(channel) ?? []) fn(data);
	};
	return {
		ctx,
		session,
		intervals,
		timeouts,
		renders,
		renderers,
		toasts,
		titles,
		workingMessages,
		sounds,
		persisted,
		customCalls,
		fire,
		emit,
		setSessionName: (name: string | undefined) => {
			sessionName = name;
		},
		setPersistResult: (res: PersistResult | undefined) => {
			nextPersistResult = res;
		},
		setProjectAttention: (attn: AttentionPatch | undefined) => {
			projectAttention = attn;
		},
		flushTimeouts: () => {
			const entries = [...timeouts.entries()];
			timeouts.clear();
			for (const [, entry] of entries) entry.fn();
		},
		prism: () => commands.get("prism")!.handler,
		footer: () => footer,
		rows: () => footer!.render(300),
		shortcuts,
		/** Runs a registered shortcut's handler against the fake context and awaits the flow. */
		press: async (key: string): Promise<void> => {
			const shortcut = shortcuts.get(key);
			if (!shortcut) throw new Error(`no shortcut registered for ${key}`);
			await shortcut.handler(ctx);
		},
		/** Sets the editor text the way the user typing would: no write is recorded. */
		setEditor: (text: string) => {
			editor = text;
		},
		editorWrites,
		editorSetCalls,
		widgets,
		widgetOptions,
		/** The component the editor factory last built, as pi would be showing it. */
		editor: () => editorComponent,
		/** Renders a widget the way pi does: the factory gets (tui, theme), then the component gets a width. */
		renderWidget: (key: string, width: number): string[] => {
			const factory = widgets.get(key) as ((tui: TUI, theme: Theme) => { render(w: number): string[] }) | undefined;
			if (!factory) throw new Error(`no widget named ${key}`);
			return factory(tui, T).render(width);
		},
		setModels: (list: EnhanceModel[]) => {
			models = list;
		},
		enhanceCalls,
		/** Scripts what the next enhancement stream calls answer; the fn gets the recorded call. */
		replyEnhance: (fn: (call: EnhanceCall) => EnhanceReply | Promise<EnhanceReply>) => {
			scriptedReply = fn;
		},
		setPromptFile: (text: string | undefined) => {
			promptFile = text;
		},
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
		/** Scripts what the next git runs return, by args. */
		reply: (r: GitRunner) => {
			gitReply = r;
		},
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

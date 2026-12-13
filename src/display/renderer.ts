import { homedir } from "node:os";
import type { Theme, ToolRenderers } from "@earendil-works/pi-coding-agent";
import {
	type Component,
	Container,
	getCapabilities,
	type TuiMouseEvent,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import type { Config } from "../config.ts";
import { plainBrush, safeFg } from "../theme.ts";
import type { Builtin } from "./classify.ts";
import { callSummary, errorNote, type Look, metricsOf } from "./describe.ts";
import { type HeaderInput, headerLine, type Mark, noteLine } from "./layout.ts";

// The runtime half of the display subsystem: for one built-in tool, `builtinRenderers` hands pi the renderer pair
// whose collapsed slots both feed one lazy header (the one-line row and its error note) and whose expanded slots
// show pi's own rendering behind a left rail. Nothing here registers with pi — the controller owns that — and the
// two slots share the context's `state`, which is the only channel the result's verdict can reach the header through.

/** pi 1.7 exports the renderer signatures but not `ToolRenderContext` itself, so the context type is read back off the signature. */
export type RenderContext = Parameters<NonNullable<ToolRenderers["renderCall"]>>[2];

/** What the renderer needs from outside the row: the icon set, and a way to hand each row's redraw hook to the controller's tick. */
export interface RendererDeps {
	icons: () => Config["icons"];
	rowRendered(toolCallId: string, invalidate: () => void): void;
}

/** Per-row state, shared between the two slots through pi's render context. pi initialises it to a bare `{}`, so every field must tolerate absence. */
export interface RowState {
	/** When execution started, set the way pi's `startToolTimer` sets its clock: the first render that sees `executionStarted`. */
	startedAt: number | undefined;
	/**
	 * What the final result contributes to the header, cleared again by a partial one. The duration and the error
	 * flag ride along because pi hands those to the *result* slot only — the header keeps the call context it was
	 * built with, so a row whose result landed between two call renders must still finish its line from this state.
	 */
	settled: { metrics: string[]; note: string; durationMs: number | undefined; failed: boolean } | undefined;
	/** The expanded call view behind the rail, kept so pi's renderer gets back the component it returned last time. */
	callInner?: Component;
	/** The expanded result view behind the rail. */
	resultInner?: Component;
}

/** The collapsed row: one line plus its error note, re-evaluated on every render, so the spinner, the elapsed time and whatever the result slot stored are always current. */
class Header implements Component {
	show: (width: number) => string[] = () => [];
	render(width: number): readonly string[] {
		// Every line closes with a full reset: a row cut by a narrow terminal must not leave its colour open into the next transcript line.
		return this.show(width)
			.filter((line) => line !== "")
			.map((line) => `${line}\x1b[0m`);
	}
	invalidate(): void {}
}

/** The expanded row: pi's own component behind a left rail, so the verbose view still lines up with the compact rows. */
class Rail implements Component {
	inner: Component;
	pad: number;
	theme: Theme;
	constructor(inner: Component, pad: number, theme: Theme) {
		this.inner = inner;
		this.pad = pad;
		this.theme = theme;
	}
	render(width: number): readonly string[] {
		// The inner view loses two columns to the bar and its gap; at least one, so a degenerate width still renders.
		const inner = this.inner.render(Math.max(1, width - this.pad - 2));
		const bar = safeFg(this.theme, "borderMuted", "│");
		// The inner lines pass through verbatim — no background of their own and nothing trimmed away — so pi's Text
		// (which pads its lines with spaces) reads as a bare bar on blank lines and a tinted edit box keeps its padding.
		return inner.map((line) => `${" ".repeat(this.pad)}${bar} ${line}`);
	}
	handleMouse(event: TuiMouseEvent) {
		// The same shift past the padding pi's Box applies, so a click on pi's own view lands where it points.
		return this.inner.handleMouse?.({ ...event, x: event.x - this.pad - 2 });
	}
	invalidate(): void {
		this.inner.invalidate();
	}
}

/** Arguments that are not a plain object — still streaming, a string, an array — read as empty, the way `describe.ts` reads them. */
// pi-lens-ignore: no-unknown-parameters, no-unsafe-dictionary-unknown — the arguments are the `unknown` pi handed the renderer; the bag is read field-by-field with runtime narrows, never trusted as a known shape.
const argsOf = (args: unknown): Record<string, unknown> =>
	// pi-lens-ignore: no-runtime-typeof, no-unsafe-dictionary-unknown — arguments arrive as the `unknown` pi hands the renderer; the runtime type is what says whether they can be read as fields.
	typeof args === "object" && args !== null && !Array.isArray(args) ? (args as Record<string, unknown>) : {};

/** How one raw argument value prints: a string shows raw, everything else as JSON — pi's own choice of text for argument values. */
// pi-lens-ignore: no-unknown-parameters — the value is part of the `unknown` pi handed the renderer; there is no shape to parse before this check.
const argText = (value: unknown): string => {
	// pi-lens-ignore: no-runtime-typeof — the value is the `unknown` pi handed over; the runtime type is what picks raw text versus JSON.
	if (typeof value !== "string") return JSON.stringify(value) ?? String(value);
	return value.replace(/\t/g, "   ").replace(/\r/g, "");
};

/** Whether one result block is a text block carrying string text — the only blocks the raw expanded view reads. */
// pi-lens-ignore: no-unknown-parameters — result blocks are the `unknown` pi handed the renderer; a text block is the only shape this view reads.
const isTextBlock = (block: unknown): block is { text: string } => {
	// pi-lens-ignore: no-runtime-typeof — the block is the `unknown` pi handed over; the runtime type is what says a block is an object at all.
	if (typeof block !== "object" || block === null) return false;
	if ((block as { type?: unknown }).type !== "text") return false;
	// pi-lens-ignore: no-runtime-typeof — the same unknown block's text field; only a string text renders.
	return typeof (block as { text?: unknown }).text === "string";
};

/** pi's `formatToolCallWithArgs` in its expanded form, stood in for when no base renderer exists: the title, then every argument as an indented `key: value` line, wrapped at the width. */
// pi-lens-ignore: no-unknown-parameters — the arguments are the `unknown` pi handed the renderer; `argsOf` is the decode.
const fallbackCall = (tool: Builtin, args: unknown, look: Look): Component => ({
	render: (width) => {
		const lines = [look.brush.bold(look.brush.fg("toolTitle", tool))];
		for (const [key, value] of Object.entries(argsOf(args))) {
			// A value's own newlines indent under its key, the way pi indents multi-line values.
			for (const [i, part] of argText(value).split("\n").entries())
				lines.push(`${i === 0 ? "  " : "    "}${key}: ${part}`);
		}
		return lines.flatMap((line) => wrapTextWithAnsi(line, width));
	},
	invalidate() {},
});

/** The raw result text in `toolOutput`, stood in for when no base renderer exists: what pi's own renderers start from. */
// pi-lens-ignore: no-unknown-parameters — the result is the `unknown` pi handed the renderer; `isTextBlock` is the decode.
const fallbackResult = (result: unknown, look: Look): Component => ({
	render: (width) => {
		const content = (result as { content?: unknown } | undefined)?.content;
		if (!Array.isArray(content)) return [];
		const text = content
			.filter((b) => isTextBlock(b))
			.map((b) => b.text)
			.join("\n");
		return text === ""
			? []
			: text.split("\n").flatMap((line) => wrapTextWithAnsi(look.brush.fg("toolOutput", line), width));
	},
	invalidate() {},
});

/** The expanded slot's rail: reused through the slot's own last component, refreshed in case the theme, pad or inner view changed. */
const railFor = (ctx: RenderContext, inner: Component, theme: Theme): Rail => {
	const rail = ctx.lastComponent instanceof Rail ? ctx.lastComponent : new Rail(inner, ctx.outputPad, theme);
	rail.inner = inner;
	rail.pad = ctx.outputPad;
	rail.theme = theme;
	return rail;
};

/** The look a row paints with: the theme's brushes, the terminal's link support and the session's directories. */
export function makeLook(theme: Theme, cwd: string): Look {
	return {
		brush: plainBrush(theme),
		appearance: theme.appearance,
		hyperlinks: getCapabilities().hyperlinks,
		cwd,
		home: homedir(),
	};
}

/** The renderer pair for one built-in tool: a lazy header while collapsed, pi's own view behind a rail while expanded. */
export function builtinRenderers(tool: Builtin, base: ToolRenderers | undefined, deps: RendererDeps): ToolRenderers {
	return {
		renderShell: "self",
		renderCall(args, theme, ctx) {
			deps.rowRendered(ctx.toolCallId, ctx.invalidate);
			const state = ctx.state as RowState;
			const look = makeLook(theme, ctx.cwd);
			if (ctx.expanded) {
				// pi's renderer gets back what it returned last time through the state; the rail itself is reused
				// through the slot's own last component, refreshed in case the theme, pad or inner view changed.
				const inner = base?.renderCall
					? base.renderCall(args, theme, { ...ctx, lastComponent: state.callInner })
					: fallbackCall(tool, args, look);
				state.callInner = inner;
				return railFor(ctx, inner, theme);
			}
			// pi's `startToolTimer`: the clock starts at the first render that sees execution begin, never earlier.
			if (ctx.executionStarted && state.startedAt === undefined) state.startedAt = Date.now();
			const header = ctx.lastComponent instanceof Header ? ctx.lastComponent : new Header();
			// Rebound on every call render so the header reads pi's latest context, while `state` is read at render
			// time: the result slot stores the verdict there without the header ever seeing the result's context.
			header.show = (width) => {
				const now = Date.now();
				const mark: Mark = state.settled === undefined ? "running" : state.settled.failed ? "fail" : "ok";
				const input: HeaderInput = {
					mark,
					now,
					tool,
					icons: deps.icons(),
					summary: callSummary(tool, args, look),
					metrics: state.settled?.metrics ?? metricsOf(tool, args, undefined, false, look),
					elapsedMs: mark === "running" && state.startedAt !== undefined ? now - state.startedAt : undefined,
					durationMs: state.settled?.durationMs,
					pad: ctx.outputPad,
				};
				const lines = [headerLine(input, look, width)];
				// The note is shown only for a failure, indented under the summary so an error reads as part of the row.
				if (state.settled?.note && mark === "fail") lines.push(noteLine(input, state.settled.note, width));
				return lines;
			};
			return header;
		},
		renderResult(result, options, theme, ctx) {
			const state = ctx.state as RowState;
			const look = makeLook(theme, ctx.cwd);
			if (!options.expanded) {
				// A partial result clears the settled view so the row goes back to running; the final one stores it,
				// because the header may be rendered after this without ever seeing this result context again.
				state.settled = options.isPartial
					? undefined
					: {
							metrics: metricsOf(tool, ctx.args, result, ctx.isError, look),
							note: ctx.isError ? errorNote(tool, result, look) : "",
							durationMs: ctx.durationMs,
							failed: ctx.isError,
						};
				// The header carries everything, so the result slot itself renders nothing.
				return new Container();
			}
			const inner = base?.renderResult
				? base.renderResult(result, options, theme, { ...ctx, lastComponent: state.resultInner })
				: fallbackResult(result, look);
			state.resultInner = inner;
			return railFor(ctx, inner, theme);
		},
	};
}

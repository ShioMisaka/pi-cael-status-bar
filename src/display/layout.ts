import { truncateToWidth } from "@earendil-works/pi-tui";
import type { Config } from "../config.ts";
import { fit, type Seg, seg } from "../segments.ts";
import { fmtDuration } from "../text.ts";
import { type Builtin, toolIcon } from "./classify.ts";
import type { Look } from "./describe.ts";

// A row animates by the clock alone: pi re-renders a tool line on every argument delta and on every
// `invalidate()` from the controller's tick, so the frame a render shows is `frameAt(now)` for whatever
// `now` the caller passes in. No timer or clock lives in this file, which is what keeps it pure.

/** The ten braille frames, the same ones the tps meter's head and the enhance progress line spin through. Layout keeps its own copy, as `src/enhance/flow.ts` keeps its own: a one-line constant is cheaper than a dependency on another subsystem. */
export const SPIN: readonly string[] = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

/** The frame showing at `now`: 200 ms each, wrapping at ten. */
export function frameAt(now: number): string {
	return SPIN[Math.floor(now / 200) % SPIN.length]!;
}

// The footer's `fmtDuration` speaks in tenths of a second because it measures runs; a tool call is often done
// in a few dozen milliseconds, and `0.0s` says nothing.
export function durationText(ms: number): string {
	if (!Number.isFinite(ms)) return "0ms";
	const whole = Math.max(0, Math.round(ms));
	return whole < 1000 ? `${whole}ms` : fmtDuration(whole);
}

/** Where a call stands: still streaming or executing, succeeded, failed. */
export type Mark = "running" | "ok" | "fail";

/** What a row shows besides its look and the terminal width: the pieces `describe.ts` produced, plus the clock and the row's own indent. */
export interface HeaderInput {
	mark: Mark;
	/** The caller's clock, read once per render and passed in — a pure file must not call `Date.now()` itself. */
	now: number;
	tool: Builtin;
	icons: Config["icons"];
	/** The painted one-line argument summary; empty while the arguments have not produced one yet. */
	summary: string;
	/** The painted result metrics, already in display order. */
	metrics: readonly string[];
	/** Time since the call started executing, while it runs; this slot is taken over by the duration once the result lands. */
	elapsedMs: number | undefined;
	/** The call's total duration; unknown when pi was interrupted before a result arrived, in which case the slot stays empty. */
	durationMs: number | undefined;
	/** The row's left padding, pi's `outputPad`, so compact rows line up with pi's own boxes. */
	pad: number;
}

export function headerLine(h: HeaderInput, look: Look, width: number): string {
	const icon = toolIcon(h.tool, h.icons);
	const mark =
		h.mark === "running"
			? look.brush.fg("accent", frameAt(h.now))
			: h.mark === "fail"
				? look.brush.fg("error", "✗")
				: look.brush.fg("success", "✓");
	// The name is the row's one bright piece — bold, in the terminal's own colour, the icon beside it plain — and
	// everything after it arrives dim from `describe.ts`, so a row sits back from the assistant's reply above it.
	// The name pads to five cells so read's summary and bash's start on the same column; a longer name is itself.
	const left =
		" ".repeat(h.pad) +
		mark +
		" " +
		(icon === "" ? "" : `${icon} `) +
		look.brush.bold(h.tool.padEnd(5)) +
		(h.summary === "" ? "" : ` ${h.summary}`) +
		" ";
	const right: Seg[] = [];
	const metrics = h.metrics.join(look.brush.fg("dim", " · "));
	if (metrics !== "") right.push(seg(metrics, 50));
	// A running call shows its elapsed time in the finished duration's slot, at the same priority, so the row's
	// shape never changes at the moment the result lands.
	const ms = h.mark === "running" ? h.elapsedMs : h.durationMs;
	if (ms !== undefined) right.push(seg(look.brush.fg("dim", durationText(ms)), 40));
	// The left side is sticky: a narrow row sheds the duration, then the metrics, and only a terminal narrower
	// than the name and summary cuts the left itself — one line at every width, never wider than asked.
	return fit([seg(left, 100, { sticky: true })], width, () => look.brush.fg("dim", " · "), undefined, right);
}

/** Column where the header's summary starts; `noteLine` indents under it so an error reads as part of the same row. */
const summaryColumn = (tool: Builtin, icons: Config["icons"], pad: number): number => {
	const icon = toolIcon(tool, icons);
	return pad + 2 + (icon === "" ? 0 : 2) + tool.padEnd(5).length + 1;
};

/** The one-line error note under its header: the note arrives pre-painted by `errorNote`, so the only work here is cutting it to the width left of its indent, with `""` when nothing fits because bare indent spaces would render as a blank transcript line. The indent is the summary's start column, so an error reads as part of the same row rather than as a stray line. */
export function noteLine(h: HeaderInput, note: string, width: number): string {
	const indent = summaryColumn(h.tool, h.icons, h.pad);
	const noteText = truncateToWidth(note, width - indent, "…");
	return noteText === "" ? "" : `${" ".repeat(indent)}${noteText}`;
}

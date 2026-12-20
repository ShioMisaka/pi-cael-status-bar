import type { ThemeColor } from "@earendil-works/pi-coding-agent";
import { type Color, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

// ── Segment model ────────────────────────────────────────────────────────────

/**
 * Drop order. Each row sheds its lowest-priority segment first (rightmost on ties); a fallback's shorter
 * form carries a lower priority, so it is shortened further before anything else goes. Row 2's subagent
 * counts drop before the tool groups, and nothing else on the row drops after them.
 */
export const PRI = {
	model: 100,
	ctx: 90,
	dir: 70,
	branch: 60,
	ctxMid: 50,
	ctxMin: 30,

	tools: 100,
	toolsCount: 50,
	agents: 60,

	head: 100,
	tps: 46,
	tpsCompact: 50, // tps: the stats are gone
	tpsMin: 95, // the last thing to go after the model block
	cache: 50,
	turns: 40,
	sessAge: 30,
	sessTools: 20,
	sessTokens: 10,
} as const;

/** One visible element of a row. `fallback` yields a shorter form; `sticky` is never dropped. */
export interface Seg {
	text: string;
	w: number;
	pri: number;
	sticky?: boolean;
	/** Theme token this segment is drawn in. Under `style: "blocks"` it also tints the block's background, unless the block has a fixed colour of its own (the identity block). */
	tint?: ThemeColor;
	/** The block's background; set by row 1's blocks and row 1's tps block, read when separators are drawn. */
	bg?: Color;
	fallback?: () => Seg | undefined;
}

export function seg(text: string, pri: number, opts: Omit<Seg, "text" | "w" | "pri"> = {}): Seg {
	return { text, w: visibleWidth(text), pri, ...opts };
}

/** Between neighbouring segments: a string, or a function of the two (blocks draw separators from their backgrounds). */
export type Join = string | ((left: Seg, right: Seg) => string);

/**
 * Joins segments, dropping or shortening the lowest-priority non-sticky segment until the line and the
 * optional `tail` fit `width`. Ties drop the rightmost. Only sticky segments left → truncate.
 * Zero-width segments are dropped: they could only leave a stray separator behind.
 * The optional `right` group anchors at the right edge: both groups shed in one drop order (ties go to the
 * right group) and the gap between them takes the leftover columns, one cell at least; with no right group
 * the line is left unfilled, as before.
 */
export function fit(
	segs: readonly Seg[],
	width: number,
	sep: Join = " ",
	tail?: (last: Seg) => string,
	right: readonly Seg[] = [],
): string {
	const list = segs.filter((s) => s.w > 0);
	const rt = right.filter((s) => s.w > 0);
	// pi-lens-ignore: no-runtime-typeof — `Join` is a string-or-function union: the runtime type is its discriminant, not an undecoded value.
	const between = (l: Seg[], i: number): string => (typeof sep === "function" ? sep(l[i - 1]!, l[i]!) : sep);
	const end = (l: Seg[]): string => (tail && l.length > 0 ? tail(l.at(-1)!) : "");
	const widthOf = (l: Seg[]): number =>
		l.reduce((a, s, i) => a + s.w + (i > 0 ? visibleWidth(between(l, i)) : 0), visibleWidth(end(l)));
	const widthR = (): number => rt.reduce((a, s, i) => a + s.w + (i > 0 ? visibleWidth(between(rt, i)) : 0), 0);
	const at = (i: number): Seg => (i < list.length ? list[i]! : rt[i - list.length]!);
	const minGap = (): number => (list.length > 0 && rt.length > 0 ? 1 : 0);
	for (
		let guard = 0;
		guard < 64 && (list.length > 0 || rt.length > 0) && widthOf(list) + minGap() + widthR() > width;
		guard++
	) {
		let idx = -1;
		for (let i = 0; i < list.length + rt.length; i++) {
			const s = at(i);
			if (s.sticky) continue;
			if (idx < 0 || s.pri <= at(idx).pri) idx = i;
		}
		if (idx < 0) break;
		const src = idx < list.length ? list : rt;
		const i = idx < list.length ? idx : idx - list.length;
		const next = src[i]!.fallback?.();
		if (next && next.w > 0) src[i] = next;
		else src.splice(i, 1);
	}
	if (list.length === 0 && rt.length === 0) return "";
	const line = list.map((s, i) => (i > 0 ? between(list, i) : "") + s.text).join("");
	const rtText = rt.map((s, i) => (i > 0 ? between(rt, i) : "") + s.text).join("");
	if (rt.length === 0) {
		const full = `${line}${end(list)}`;
		return visibleWidth(full) <= width
			? full
			: visibleWidth(line) <= width
				? line
				: truncateToWidth(line, width, "…");
	}
	const gap = (c: string): number =>
		Math.max(width - visibleWidth(line) - visibleWidth(c) - visibleWidth(rtText), minGap());
	const full = `${line}${end(list)}${" ".repeat(gap(end(list)))}${rtText}`;
	if (visibleWidth(full) <= width) return full;
	// Reached only when every right-group segment is sticky (no row does that) or the guard ran out: the loop sheds each non-sticky right segment first.
	const bare = `${line}${" ".repeat(gap(""))}${rtText}`;
	if (visibleWidth(bare) <= width) return bare;
	// A right-only row has no left text to truncate; cutting the empty left line would swallow the sticky right group.
	return truncateToWidth(line === "" ? rtText : line, width, "…");
}

/** One status line: its segments, what joins them, and (for blocks) how it ends. */
export interface Row {
	segs: readonly Seg[];
	sep: Join;
	/** Segments anchored at the right edge: the gap between them and `segs` takes the leftover columns (one at least) and both groups shed in one order. */
	right?: readonly Seg[];
	/** Appended after the last segment when it fits: a block's closing separator. */
	tail?: (last: Seg) => string;
	/** A fixed prefix before the first segment: counted against the width, never dropped. Under `blocks`, rows 2 and 3 carry one cell so their icons line up with row 1's inside its first block. */
	lead?: string;
}

/** A fitted line with every attribute it opened closed; empty lines are dropped. */
export const closed = (line: string): string[] => (line ? [`${line}\x1b[0m`] : []);

/** Fits each row to `width` less its `lead`, and drops empty lines (a lead alone never makes a row). */
export function renderRows(rows: readonly Row[], width: number): string[] {
	return rows.flatMap((r) => {
		const lead = r.lead ?? "";
		const body = fit(r.segs, Math.max(0, width - visibleWidth(lead)), r.sep, r.tail, r.right);
		return closed(body ? lead + body : "");
	});
}

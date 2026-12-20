import type { Theme } from "@earendil-works/pi-coding-agent";
import { fmtDuration, type Icons, PRI, type Seg, seg } from "./core/index.ts";

// ── Row 2: this run's tools ──────────────────────────────────────────────────

export interface ToolState {
	/** Running tools by call id, in start order. */
	running: Map<string, { name: string; startMs: number }>;
	/** Finished calls keyed by `✓name` / `✗name`, in first-seen order. */
	done: Map<string, { name: string; failed: boolean; n: number }>;
}

export function newToolState(): ToolState {
	return { running: new Map(), done: new Map() };
}

/**
 * `󱁤  ✓ bash ×2 · ◐ read 3s` as one segment. Running tools are always listed; finished groups fill the
 * remaining `maxGroups` slots, and the rest fold into `+N`. Fallback `󱁤 N`; `undefined` when nothing ran.
 */
export function toolSeg(t: ToolState, maxGroups: number, icons: Icons, theme: Theme, now: number): Seg | undefined {
	let total = 0;
	const done: { text: string; n: number }[] = [];
	for (const g of t.done.values()) {
		const mark = theme.fg(g.failed ? "error" : "success", g.failed ? "✗" : "✓");
		done.push({ text: `${mark} ${theme.fg("text", g.name)}${theme.fg("dim", ` ×${g.n}`)}`, n: g.n });
		total += g.n;
	}
	const running: string[] = [];
	for (const r of t.running.values()) {
		running.push(
			`${theme.fg("warning", "◐")} ${theme.fg("text", r.name)} ${theme.fg("dim", fmtDuration(now - r.startMs))}`,
		);
		total++;
	}
	if (done.length + running.length === 0) return undefined;
	const shown = done.slice(0, Math.max(0, maxGroups - running.length));
	const folded = done.slice(shown.length).reduce((a, g) => a + g.n, 0);
	const parts = [...shown.map((g) => g.text), ...running];
	if (folded > 0) parts.push(theme.fg("dim", `+${folded}`));
	const head = icons.tools ? `${theme.fg("muted", icons.tools)}  ` : "";
	const count = plainCount(icons.toolCount, total, theme);
	return seg(`${head}${parts.join(theme.fg("dim", " · "))}`, PRI.tools, {
		fallback: () => seg(count, PRI.toolsCount),
	});
}

function plainCount(icon: string, total: number, theme: Theme): string {
	const count = theme.fg("text", String(total));
	return icon ? `${theme.fg("muted", icon)} ${count}` : count;
}

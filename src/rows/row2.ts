import type { Theme } from "@earendil-works/pi-coding-agent";
import type { Config } from "../config.ts";
import { PRI, type Seg, seg } from "../segments.ts";
import { ICONS } from "../text.ts";
import { type ToolState, toolSeg } from "../tools.ts";

// ── Row 2 ─────────────────────────────────────────────────────────────────────

/** Background subagents and workflows pi-subagents reports as running right now. */
export interface AgentCounts {
	agents: number;
	workflows: number;
}

/** Tools: a single segment that folds to `N tools` and then hides; the running background counts follow it. */
export function row2(
	t: ToolState,
	cfg: Config,
	theme: Theme,
	now: number,
	counts: AgentCounts = { agents: 0, workflows: 0 },
): Seg[] {
	const icons = ICONS[cfg.icons];
	const s = toolSeg(t, cfg.tools.maxGroups, icons, theme, now);
	const out: Seg[] = s ? [s] : [];
	const counted: readonly (readonly [number, string])[] = [
		[counts.agents, "agent"],
		[counts.workflows, "workflow"],
	];
	for (const [n, noun] of counted) {
		if (n <= 0) continue;
		const head = icons.agents ? `${theme.fg("accent", icons.agents)} ` : "";
		out.push(seg(`${head}${theme.fg("text", `${n} ${noun}${n === 1 ? "" : "s"}`)}`, PRI.agents));
	}
	return out;
}

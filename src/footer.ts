import { homedir } from "node:os";
import type { ExtensionContext, ReadonlyFooterDataProvider, Theme } from "@earendil-works/pi-coding-agent";
import type { TUI } from "@earendil-works/pi-tui";
import { truncateToWidth } from "@earendil-works/pi-tui";
import type { Config } from "./config.ts";
import type { GitReader } from "./git.ts";
import { row1 } from "./rows/row1.ts";
import { type AgentCounts, row2 } from "./rows/row2.ts";
import { row3 } from "./rows/row3.ts";
import type { RunState } from "./rows/state.ts";
import { closed, type Row, renderRows, type Seg } from "./segments.ts";
import type { SessStats } from "./session.ts";
import { cleanName } from "./text.ts";
import { topThinkingLevel } from "./thinking.ts";
import type { ToolState } from "./tools.ts";
import type { Tps } from "./tps/index.ts";

// ── Footer render ────────────────────────────────────────────────────────────────

/** Everything the footer reads from its host on every render. */
export interface FooterHost {
	tui: TUI;
	theme: Theme;
	footerData: ReadonlyFooterDataProvider;
}

export interface FooterInput {
	ctx: ExtensionContext;
	host: FooterHost;
	cfg: Config;
	run: RunState;
	tools: ToolState;
	tps: Tps;
	git: GitReader;
	spin: number;
	/** What pi-subagents has reported live for this session; only the part the session's entries do not carry yet reaches Σ. */
	agentTokens: number;
	/** Background subagents and workflows as attention tracks them; row 2 lists them after the tool groups. */
	agents?: AgentCounts;
	/** Lazy session stats reader (cached at the entry); called inside the try block so a host read error degrades cleanly. */
	sess: () => SessStats | null;
}

export function footerLines(width: number, d: FooterInput, now: number): string[] {
	try {
		const cu = d.ctx.getContextUsage();
		const sessNow = d.sess();
		// pi-subagents reports live while its own `reportUsage` lands the same spend on toolResult entries; Σ takes only the share the entries do not carry yet, so one agent's tokens are never counted twice.
		const sess = sessNow
			? { ...sessNow, tokens: sessNow.tokens + Math.max(0, d.agentTokens - sessNow.toolResultTokens) }
			: null;
		const top = d.ctx.thinkingLevel === undefined ? false : d.ctx.thinkingLevel === topThinkingLevel(d.ctx.model);
		const identity = row1(
			{
				model: cleanName(d.ctx.model?.name || d.ctx.model?.id || "no-model"),
				// A model without reasoning always reports `off`; the level is noise there, so it is not shown.
				thinking: d.ctx.model?.reasoning ? d.ctx.thinkingLevel : undefined,
				top,
				pct: cu?.percent ?? null,
				cwd: d.ctx.cwd,
				home: homedir(),
				branch: d.host.footerData.getGitBranch(),
				status: d.git.for(d.ctx.cwd),
			},
			d.cfg,
			d.host.theme,
			d.cfg.tps.enabled ? d.tps.view(now) : null,
			d.spin,
		);
		// Under blocks, row 1's first cell is the model block's padding; the rows below start there too, so every icon sits in one column.
		const below = (segs: Seg[]): Row => ({ segs, sep: " · ", ...(identity.tail ? { lead: " " } : {}) });
		return renderRows(
			[
				identity,
				below(row2(d.tools, d.cfg, d.host.theme, now, d.agents ?? { agents: 0, workflows: 0 })),
				below(row3({ run: d.run, cacheHit: sessNow?.cacheHit ?? null, sess }, d.cfg, d.host.theme, now)),
			],
			width,
		);
	} catch (error) {
		// A footer must never take the editor down with it: one readable line beats a throwing render.
		const message = cleanName(error instanceof Error ? error.message : String(error));
		return closed(truncateToWidth(`prism: render failed (${message})`, Math.max(0, width), "…"));
	}
}

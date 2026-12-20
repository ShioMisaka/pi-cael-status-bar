import assert from "node:assert/strict";
import { test } from "node:test";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type FooterHost, type FooterInput, footerLines } from "../src/footer.ts";
import type { GitReader } from "../src/git.ts";
import { newRun } from "../src/rows/state.ts";
import { DEFAULTS } from "../src/status-bar/index.ts";
import { newToolState } from "../src/tools.ts";
import { Tps } from "../src/tps/index.ts";
import { plain, RUN, T } from "./support/theme.ts";

// ── Footer: the session-token composition ────────────────────────────────────────

/** A minimal input: enough ctx for row 1, idle run/tools/tps, and the sess reader under test. */
const input = (sess: () => null, agentTokens: number): FooterInput => ({
	ctx: {
		cwd: "/p",
		thinkingLevel: undefined,
		model: undefined,
		getContextUsage: () => ({ tokens: 0, contextWindow: 0, percent: null }),
	} as unknown as ExtensionContext,
	host: { theme: T, footerData: { getGitBranch: () => null } } as unknown as FooterHost,
	cfg: DEFAULTS,
	run: newRun(),
	tools: newToolState(),
	tps: new Tps(),
	git: { for: () => null } as unknown as GitReader,
	spin: 0,
	agentTokens,
	agents: { agents: 0, workflows: 0 },
	sess,
});

test("footer: subagent tokens stay unshown while no session stats can be read — Σ appears only once the entries say where they begin", () => {
	const rows = footerLines(
		300,
		input(() => null, 5),
		0,
	);
	// Row 3 comes last; the toolless row 2 collapses to nothing here, so the row that must not show Σ is the final one.
	assert.equal(plain(rows.at(-1)!), ` ${RUN}`);
});

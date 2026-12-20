import type { Theme } from "@earendil-works/pi-coding-agent";
import { fit, type Row, type Seg, type ThinkingLevel } from "../../src/core/index.ts";
import { row1 } from "../../src/rows/row1.ts";
import { DEFAULTS, type StatusBarConfig } from "../../src/status-bar/index.ts";
import { newToolState, type ToolState } from "../../src/tools.ts";
import type { TpsView } from "../../src/tps/index.ts";
import { plain, T } from "./theme.ts";

export function toolFixture(): ToolState {
	const t = newToolState();
	const add = (name: string, failed: boolean, n = 1) => {
		const key = `${failed ? "✗" : "✓"}${name}`;
		for (let i = 0; i < n; i++) {
			const g = t.done.get(key);
			if (g) g.n++;
			else t.done.set(key, { name, failed, n: 1 });
		}
	};
	add("bash", false, 2);
	add("web-search-prime_web_search_prime", false, 1);
	add("bash", true, 1);
	return t;
}
export const plainSeg: (s: Seg | undefined) => string = (s) => plain(s?.text ?? "");

export const row1In = {
	model: "GLM-5.4",
	thinking: "high" as ThinkingLevel,
	top: false,
	pct: 13.8,
	cwd: "/home/me/.pi",
	home: "/home/me",
	branch: "main",
};
export const w1 = (...s: Seg[]) => s.reduce((a, x) => a + x.w, 0) + (s.length - 1); // sep " "
export const PLAIN: StatusBarConfig = { ...DEFAULTS, style: "plain" };
type Identity = Parameters<typeof row1>[0];
export const row1Row = (
	d: Identity = row1In,
	cfg: StatusBarConfig = PLAIN,
	theme: Theme = T,
	tps: TpsView | null = null,
	spin = 0,
): Row & { right: readonly Seg[] } => row1(d, cfg, theme, tps, spin);
export const row1Segs = (d: Identity = row1In, cfg: StatusBarConfig = PLAIN, theme: Theme = T): readonly Seg[] =>
	row1Row(d, cfg, theme).segs;
export const row1Text = (d: Identity = row1In, cfg: StatusBarConfig = PLAIN, theme: Theme = T): string => {
	const r = row1Row(d, cfg, theme);
	return plain(fit(r.segs, 999, r.sep, r.tail));
};

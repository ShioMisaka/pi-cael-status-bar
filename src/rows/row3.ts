import type { Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import { fmtDuration, fmtTokens, ICONS, PRI, type Seg, safeFg, seg } from "../core/index.ts";
import type { SessStats } from "../session.ts";
import type { StatusBarConfig } from "../status-bar/index.ts";
import type { RunState } from "./state.ts";

// ── Row 3: runtime ────────────────────────────────────────────────────────────

/** Runtime: status + elapsed, cache hit, turns, session duration, session tools, session tokens. */
export function row3(
	d: { run: RunState; cacheHit: number | null; sess: SessStats | null },
	cfg: StatusBarConfig,
	theme: Theme,
	now: number,
): Seg[] {
	const icons = ICONS[cfg.icons];
	const out: Seg[] = [];
	let head = icons.run ? theme.fg("accent", icons.run) : "";
	const r = d.run;
	if (r.status !== "idle") {
		const mark =
			r.status === "running"
				? theme.fg("warning", "◐")
				: r.status === "done"
					? theme.fg("success", "✓")
					: theme.fg("error", "✗");
		head += `${head ? "  " : ""}${mark} ${theme.fg("text", fmtDuration((r.status === "running" ? now : r.endMs) - r.startMs))}`;
	}
	if (head) out.push(seg(head, PRI.head, { sticky: true }));
	if (d.cacheHit !== null) {
		const pct = Math.round(d.cacheHit);
		const token: ThemeColor = pct >= cfg.cache.good ? "success" : pct >= cfg.cache.ok ? "warning" : "error";
		out.push(seg(`${theme.fg("muted", "cache ")}${safeFg(theme, token, `${pct}%`)}`, PRI.cache));
	}
	if (r.turns > 0) out.push(seg(`${theme.fg("muted", "turns ")}${theme.fg("text", String(r.turns))}`, PRI.turns));
	const s = d.sess;
	if (s?.startMs != null)
		out.push(seg(theme.fg("dim", `${icons.up ? `${icons.up} ` : ""}${fmtDuration(now - s.startMs)}`), PRI.sessAge));
	if (s && s.toolCalls > 0)
		out.push(seg(`${theme.fg("accent", icons.toolCount)} ${theme.fg("text", String(s.toolCalls))}`, PRI.sessTools));
	if (s && s.tokens > 0)
		out.push(seg(theme.fg("success", `${icons.tok ? `${icons.tok} ` : ""}${fmtTokens(s.tokens)}`), PRI.sessTokens));
	return out;
}

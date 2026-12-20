import type { Theme } from "@earendil-works/pi-coding-agent";
import { type Color, colorToHex } from "@earendil-works/pi-tui";
import { blockBrush, plainBrush } from "../core/index.ts";
import { paintTps } from "./tiers.ts";

// ── TPS rendering ────────────────────────────────────────────────────────────────────

const BLOCKS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"] as const;

let sparkMemo = { key: "", out: "" };

/** Last `len` values, min–max normalized to 8 block heights, right-aligned with dim dots; each bar colored by its own speed. With `live`, the last cell is the live bar against a min–max frozen over the completed bars, clamped to ▁/█ (`null` → dim ▁; no history → ▄). With `bg`, every dot, bar and live cell sits on it. */
export function sparkline(
	values: readonly number[],
	len: number,
	theme: Theme,
	live?: number | null,
	bg?: Color,
): string {
	if (len <= 0) return "";
	const hasLive = live !== undefined;
	if (values.length === 0 && !hasLive) return "";
	// A theme without `dim` must not throw while building the key: the brush falls back to `muted`, so the key does too.
	const dimAnsi = (() => {
		try {
			return theme.getFgAnsi("dim");
		} catch {
			try {
				return theme.getFgAnsi("muted");
			} catch {
				return "";
			}
		}
	})();
	const key = `${values.join(",")}|${len}|${theme.appearance}|${theme.getColorMode()}|${dimAnsi}|${live}|${bg ? colorToHex(bg) : ""}`;
	if (sparkMemo.key === key) return sparkMemo.out;
	const keep = Math.max(0, len - (hasLive ? 1 : 0));
	const vals = keep === 0 ? [] : values.slice(-keep);
	let min = Infinity;
	let max = -Infinity;
	for (const v of vals) {
		if (v < min) min = v;
		if (v > max) max = v;
	}
	const range = max - min;
	const brush = bg ? blockBrush(theme, bg) : plainBrush(theme);
	let out = brush.fg("dim", "·".repeat(Math.max(0, len - vals.length - (hasLive ? 1 : 0))));
	for (const v of vals) {
		const level = range < 1e-6 ? (max > 0 ? 3 : 0) : Math.min(7, Math.max(0, Math.round(((v - min) / range) * 7)));
		out += paintTps(BLOCKS[level]!, v, theme, bg);
	}
	if (hasLive) {
		if (live === null) {
			out += brush.fg("dim", "▁");
		} else {
			const level =
				vals.length === 0
					? 3
					: range < 1e-6
						? max > 0
							? 3
							: 0
						: Math.min(7, Math.max(0, Math.round(((live - min) / range) * 7)));
			out += paintTps(BLOCKS[level]!, live, theme, bg);
		}
	}
	sparkMemo = { key, out };
	return out;
}

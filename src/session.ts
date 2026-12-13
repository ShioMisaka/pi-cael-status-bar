// ── Session statistics ───────────────────────────────────────────────────────

interface UsageLike {
	input?: unknown;
	output?: unknown;
	cacheRead?: unknown;
	cacheWrite?: unknown;
}

/** Structural subset of pi's `SessionEntry`, so tests can pass plain objects. */
export interface EntryLike {
	type: string;
	usage?: UsageLike;
	message?: { role?: string; toolName?: string; usage?: UsageLike };
}

export interface SessStats {
	startMs: number | null;
	toolCalls: number;
	tokens: number;
	/** Usage carried on the session's `toolResult` entries; the footer subtracts it from subagents' live reports so their spend is not counted twice. */
	toolResultTokens: number;
	/** Last assistant message's `cacheRead / (input + cacheRead + cacheWrite)` in percent. */
	cacheHit: number | null;
}

const finite = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
const usageTotal = (u: UsageLike | undefined): number =>
	u ? finite(u.input) + finite(u.output) + finite(u.cacheRead) + finite(u.cacheWrite) : 0;

/** Same accounting as pi's built-in footer: every entry kind that carries `usage` contributes. */
export function sessionStats(entries: readonly EntryLike[], timestamp: string | undefined, now: number): SessStats {
	let toolCalls = 0;
	let tokens = 0;
	let toolResultTokens = 0;
	let cacheHit: number | null = null;
	for (const e of entries) {
		if (e.type === "usage" || e.type === "compaction" || e.type === "branch_summary") {
			tokens += usageTotal(e.usage);
		} else if (e.type === "message" && e.message) {
			const u = e.message.usage;
			if (e.message.role === "assistant") {
				tokens += usageTotal(u);
				const prompt = finite(u?.input) + finite(u?.cacheRead) + finite(u?.cacheWrite);
				cacheHit = prompt > 0 ? (finite(u?.cacheRead) / prompt) * 100 : null;
			} else if (e.message.role === "toolResult") {
				toolCalls++;
				const total = usageTotal(u);
				tokens += total;
				toolResultTokens += total;
			}
		}
	}
	const ms = timestamp ? Date.parse(timestamp) : Number.NaN;
	return {
		startMs: Number.isFinite(ms) && ms <= now + 60_000 ? ms : null,
		toolCalls,
		tokens,
		toolResultTokens,
		cacheHit,
	};
}

/** One `subagents:usage` payload's `usage`: the provider's fields plus pi-subagents' own `totalTokens` rollup. */
type SubagentUsage = UsageLike & { totalTokens?: unknown };

/**
 * What one `subagents:usage` event says an agent spent: pi-subagents hands over a ready `totalTokens` when
 * the provider gave one, but older or odder payloads may only carry the split fields, and an unusable
 * payload must contribute nothing rather than poison the total with NaN.
 */
export function subagentTokens(data: unknown): number {
	if (typeof data !== "object" || data === null) return 0;
	const usage = (data as { usage?: unknown }).usage;
	if (typeof usage !== "object" || usage === null) return 0;
	const u = usage as SubagentUsage;
	if (typeof u.totalTokens === "number" && Number.isFinite(u.totalTokens) && u.totalTokens >= 0) return u.totalTokens;
	return usageTotal(u);
}

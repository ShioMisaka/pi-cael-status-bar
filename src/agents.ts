// ── Background agents ────────────────────────────────────────────────────────
// pi-subagents' event bus owns the live set of background agents and workflows. Attention reads it to
// suppress alerts while work continues; row 2 reads the same counts, so the registry lives on its own.

export interface AgentCounts {
	agents: number;
	workflows: number;
}

export interface AgentEventSource {
	events: { on(channel: string, handler: (data: unknown) => void): void };
}

export interface AgentTracker {
	/** Plain background agents and workflows tracked right now. */
	active(): AgentCounts;
	busy(): boolean;
	total(): number;
	clear(): void;
}

/** Extracts a string `id` at the untyped event-bus boundary. */
// pi-lens-ignore: no-unknown-parameters — pi-subagents payloads are decoded here, never left unparsed.
function eventIdOf(data: unknown): string | undefined {
	const id = (data as { id?: unknown } | null | undefined)?.id;
	// pi-lens-ignore: no-runtime-typeof — the bus payload is unknown; only a string id is trackable.
	return typeof id === "string" ? id : undefined;
}

/** Prefixes workflow ids so they cannot collide with subagent ids in the running set. */
const WORKFLOW_PREFIX = "workflow:";

function workflowKey(id: string | undefined): string | undefined {
	return id === undefined ? undefined : `${WORKFLOW_PREFIX}${id}`;
}

export function createAgentTracker(source: AgentEventSource): AgentTracker {
	const running = new Set<string>();
	const start = (id: string | undefined): void => {
		if (id !== undefined) running.add(id);
	};
	const finish = (id: string | undefined): void => {
		if (id !== undefined) running.delete(id);
	};
	source.events.on("subagents:workflow_started", (data) => start(workflowKey(eventIdOf(data))));
	source.events.on("subagents:workflow_settled", (data) => finish(workflowKey(eventIdOf(data))));
	source.events.on("subagents:created", (data) => start(eventIdOf(data)));
	source.events.on("subagents:completed", (data) => finish(eventIdOf(data)));
	source.events.on("subagents:failed", (data) => finish(eventIdOf(data)));
	source.events.on("subagents:disposed", () => running.clear());
	return {
		active: () => {
			let agents = 0;
			let workflows = 0;
			for (const key of running) {
				if (key.startsWith(WORKFLOW_PREFIX)) workflows++;
				else agents++;
			}
			return { agents, workflows };
		},
		busy: () => running.size > 0,
		total: () => running.size,
		clear: () => running.clear(),
	};
}

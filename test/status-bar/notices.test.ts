import assert from "node:assert/strict";
import { test } from "node:test";
import { PROTOCOL_VERSION, type RegisterMessage } from "../../src/core/index.ts";
import { harness } from "../support/harness.ts";

/** A decodable register naming its sender: the minimum a real entry (here, the panel) answers a query with. */
const registerFrom = (id: string): RegisterMessage => ({
	protocol: PROTOCOL_VERSION,
	id,
	kind: "component",
	title: { en: id },
	version: "0.1.0",
	status: "ok",
	table: {
		id,
		title: { en: id },
		summary: { en: `${id} settings` },
		constraints: [],
		settings: [
			{
				type: "boolean",
				key: "present",
				default: false,
				label: { en: "Present" },
				description: { en: "Set when seen." },
			},
		],
	},
	enabled: true,
	inUse: {},
	loaded: {},
});

test("notices: a legacy value in effect notifies once per start and points at the command; a panel on the bus silences it", () => {
	const h = harness();
	h.writeUser({ piPrism: { style: "plain" } });
	h.fire("session_start");
	h.flushTimeouts();
	assert.equal(h.toasts.length, 1, "one notice at the first start");
	assert.match(h.toasts[0]![0]!, /piPrism.*\/cael:status-bar migrate/);
	// The condition is per start, not once forever: a user who restarts pi without migrating is told again.
	h.toasts.length = 0;
	h.fire("session_start");
	h.flushTimeouts();
	assert.equal(h.toasts.length, 1, "one notice at the next start");
	// A panel register inside the window means Cael is present, and the panel sends its own notice then
	// pointing at /cael — the plugin's stays silent, so the user is never told twice (decision 15).
	h.toasts.length = 0;
	h.fire("session_start");
	h.emit("cael:register", registerFrom("panel"));
	h.flushTimeouts();
	assert.equal(h.toasts.length, 0, "a panel on the bus silences the notice");
	// Another plugin answering the same query is not a panel: the notice still speaks.
	h.toasts.length = 0;
	h.fire("session_start");
	h.emit("cael:register", registerFrom("attention"));
	h.flushTimeouts();
	assert.equal(h.toasts.length, 1, "only a panel silences the notice");
	// Nothing legacy in effect, nothing to say: this is the state after a successful migrate.
	const clean = harness();
	clean.fire("session_start");
	clean.flushTimeouts();
	assert.equal(clean.toasts.length, 0);
});

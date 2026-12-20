import assert from "node:assert/strict";
import { test } from "node:test";
import type { AutocompleteItem } from "@earendil-works/pi-tui";
import { completions } from "../../src/status-bar/index.ts";
import { harness } from "../support/harness.ts";

test("command: no argument opens the card", async () => {
	const h = harness();
	h.fire("session_start");
	await h.command()("", h.ctx);
	assert.equal(h.customCalls.length, 1);
	assert.deepEqual(h.customCalls[0]!.options, { overlay: true });
	// The card is read-only: it shows the config the runtime resolves, with the tier table below.
	const card = h.customCalls[0]!.component as { render(width: number): string[] };
	assert.match(card.render(80).join("\n"), /warn 50/);
});

test("command: on and off write user-scope cael.statusBar.enabled, apply at once and say so; on under a project override names the file", async () => {
	const h = harness();
	h.fire("session_start");
	await h.command()("off", h.ctx);
	assert.deepEqual(JSON.parse(h.files().user).cael.statusBar.enabled, false);
	assert.equal(h.footer(), undefined, "the apply lands at once");
	assert.ok(h.toasts.at(-1)![0]!.includes("off"), "the notice says it was saved");
	const apply = h.sent.find((message) => message.channel === "cael:apply");
	assert.ok(apply, "a toggle apply went out");
	assert.deepEqual(apply.data, {
		requestId: (apply.data as { requestId: string }).requestId,
		target: "statusBar",
		reason: "toggle",
	});

	// A project file that keeps the bar off wins over the user key the command just wrote (C1), so the
	// notice names that file instead of claiming the bar came on. Trust is snapshotted at session_start,
	// so the project file exists and is trusted before the session that must apply it starts.
	h.setTrusted(true);
	h.writeProject({ cael: { statusBar: { enabled: false } } });
	h.fire("session_shutdown");
	h.fire("session_start");
	await h.command()("on", h.ctx);
	assert.deepEqual(JSON.parse(h.files().user).cael.statusBar.enabled, true);
	assert.equal(h.footer(), undefined, "the project file keeps the bar off");
	assert.ok(h.toasts.at(-1)![0]!.includes(h.paths.project), "the notice names the overriding file");
});

test("command: reload re-reads the settings; anything else prints usage; subcommands complete", async () => {
	const h = harness();
	h.fire("session_start");
	assert.ok(h.rows()[0]!.includes("\x1b[48;"), "blocks are the default style");
	h.writeUser({ cael: { statusBar: { style: "plain" } } });
	await h.command()("reload", h.ctx);
	assert.ok(!h.rows()[0]!.includes("\x1b[48;"), "reload re-reads the files");
	assert.match(h.toasts.at(-1)![0]!, /reloaded/);
	await h.command()("bogus", h.ctx);
	assert.match(h.toasts.at(-1)![0]!, /Usage: \/cael:status-bar/);
	// The registration wires the same completion list the plan names, one entry per subcommand word.
	const registration = h.commands.get("cael:status-bar");
	assert.ok(registration, "the command is registered");
	const words = (prefix: string): string[] =>
		(registration.getArgumentCompletions!(prefix) as AutocompleteItem[]).map((item) => item.value);
	assert.deepEqual(words(""), ["on", "off", "reload", "migrate"]);
	assert.deepEqual(words("o"), ["on", "off"]);
	assert.deepEqual(words("m"), ["migrate"]);
	assert.deepEqual(words("z"), []);
	assert.deepEqual(
		completions("rel").map((item) => item.value),
		["reload"],
	);
});

test("command: migrate copies legacy values in the user file and in a trusted project file and keeps the legacy keys", async () => {
	const h = harness();
	h.writeUser({ piPrism: { style: "plain", context: { warn: 30 } } });
	h.writeProject({ piPrism: { tps: { sparkline: 6 } } });
	h.setTrusted(true);
	h.fire("session_start");
	await h.command()("migrate", h.ctx);
	const user = JSON.parse(h.files().user) as {
		cael: { statusBar: Record<string, unknown> };
		piPrism: Record<string, unknown>;
	};
	assert.equal(user.cael.statusBar.style, "plain");
	assert.deepEqual(user.cael.statusBar.context, { warn: 30 });
	const project = JSON.parse(h.files().project) as {
		cael: { statusBar: Record<string, unknown> };
		piPrism: Record<string, unknown>;
	};
	assert.deepEqual(project.cael.statusBar.tps, { sparkline: 6 });
	// The old keys stay: a user who rolls back to 0.7.x still finds their settings.
	assert.deepEqual(user.piPrism, { style: "plain", context: { warn: 30 } });
	assert.deepEqual(project.piPrism, { tps: { sparkline: 6 } });
	// Per file, how many keys moved.
	const texts = h.toasts.map((toast) => toast[0]);
	assert.ok(
		texts.some((text) => text.includes(`2 settings in ${h.paths.user}`)),
		texts.join(" · "),
	);
	assert.ok(
		texts.some((text) => text.includes(`1 setting in ${h.paths.project}`)),
		texts.join(" · "),
	);
	// The values are in effect now, without waiting for the next session: the migrated style drives row 1.
	assert.ok(!h.rows()[0]!.includes("\x1b[48;"), "the migrated values drive the bar");
});

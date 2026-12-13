import assert from "node:assert/strict";
import { test } from "node:test";
import { type BranchEntryLike, recentTurns, turnChars } from "../../src/enhance/context.ts";

// Plain objects rather than pi session entries: the collector only reads this structural subset.
function u(text: string): BranchEntryLike {
	return { type: "message", message: { role: "user", content: [{ type: "text", text }] } };
}
function a(text: string, stopReason = "stop"): BranchEntryLike {
	return { type: "message", message: { role: "assistant", stopReason, content: [{ type: "text", text }] } };
}
function toolResult(): BranchEntryLike {
	return { type: "message", message: { role: "toolResult", content: [{ type: "text", text: "tool output" }] } };
}

// A turn whose total character count (user + assistant) is exactly n.
function turn(n: number): BranchEntryLike[] {
	return [u("u".repeat(Math.floor(n / 2))), a("a".repeat(Math.ceil(n / 2)))];
}

test("enhance: recentTurns returns complete turns oldest first and skips tool results and intermediate tool-call replies", () => {
	const entries = [u("q1"), a("part", "toolUse"), toolResult(), a("a1"), u("q2"), a("a2")];
	assert.deepEqual(recentTurns(entries, { draft: "", maxTurns: 10, maxChars: 10000 }), [
		{ role: "user", content: "q1" },
		{ role: "assistant", content: "a1" },
		{ role: "user", content: "q2" },
		{ role: "assistant", content: "a2" },
	]);
});

test("enhance: recentTurns takes whole turns newest first within what the draft leaves of the budget and stops at the first that does not fit", () => {
	const entries = [...turn(50), ...turn(40), ...turn(30)];
	// The draft leaves 60 of the 100 characters, so only the newest (30-char) turn fits.
	assert.deepEqual(recentTurns(entries, { draft: "x".repeat(40), maxTurns: 10, maxChars: 100 }), [
		{ role: "user", content: "u".repeat(15) },
		{ role: "assistant", content: "a".repeat(15) },
	]);
	// A draft as long as the whole budget leaves no room at all.
	assert.deepEqual(recentTurns(entries, { draft: "x".repeat(100), maxTurns: 10, maxChars: 100 }), []);
});

test("enhance: recentTurns caps the number of turns", () => {
	const entries = [...turn(10), ...turn(10), ...turn(10), ...turn(10), ...turn(10)];
	assert.deepEqual(recentTurns(entries, { draft: "", maxTurns: 2, maxChars: 10000 }), [
		{ role: "user", content: "uuuuu" },
		{ role: "assistant", content: "aaaaa" },
		{ role: "user", content: "uuuuu" },
		{ role: "assistant", content: "aaaaa" },
	]);
});

test("enhance: recentTurns skips a trailing unanswered user message and stops at an aborted or errored reply", () => {
	// The tail user message has no reply yet, so its turn is still in progress and is left out.
	assert.deepEqual(recentTurns([u("q1"), a("a1"), u("q2")], { draft: "", maxTurns: 10, maxChars: 10000 }), [
		{ role: "user", content: "q1" },
		{ role: "assistant", content: "a1" },
	]);
	// An aborted reply ends the walk before any turn is reached.
	assert.deepEqual(
		recentTurns([u("q1"), a("a1"), u("q2"), a("cut", "aborted")], { draft: "", maxTurns: 10, maxChars: 10000 }),
		[],
	);
	// The same for an errored reply.
	assert.deepEqual(
		recentTurns([u("q1"), a("a1"), u("q2"), a("cut", "error")], { draft: "", maxTurns: 10, maxChars: 10000 }),
		[],
	);
});

test("enhance: turnChars sums the message lengths", () => {
	assert.equal(
		turnChars([
			{ role: "user", content: "ab" },
			{ role: "assistant", content: "cde" },
		]),
		5,
	);
});

test("enhance: recentTurns drops a turn whose user or assistant half is blank", () => {
	// A one-sided turn would send the model an empty half, so the pair is dropped whole.
	assert.deepEqual(recentTurns([u("q1"), a("  ")], { draft: "", maxTurns: 10, maxChars: 10000 }), []);
	assert.deepEqual(recentTurns([u("  "), a("a1")], { draft: "", maxTurns: 10, maxChars: 10000 }), []);
	// A blank pair does not stop the walk: the older complete turn still travels.
	assert.deepEqual(recentTurns([u("q1"), a("a1"), u("  "), a("  ")], { draft: "", maxTurns: 10, maxChars: 10000 }), [
		{ role: "user", content: "q1" },
		{ role: "assistant", content: "a1" },
	]);
});

test("enhance: recentTurns exits immediately when the draft leaves no budget room", () => {
	let touched = 0;
	const entries = new Proxy([] as BranchEntryLike[], {
		get(target, prop, receiver) {
			if (prop === "length") touched++;
			return Reflect.get(target, prop, receiver);
		},
	});
	assert.deepEqual(recentTurns(entries, { draft: "x".repeat(100), maxTurns: 3, maxChars: 100 }), []);
	assert.deepEqual(recentTurns(entries, { draft: "x".repeat(120), maxTurns: 3, maxChars: 100 }), []);
	assert.equal(touched, 0);
});

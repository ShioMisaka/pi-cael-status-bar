import assert from "node:assert/strict";
import { test } from "node:test";
import { ICONS } from "../src/core/index.ts";
import { newToolState, toolSeg } from "../src/tools.ts";
import { plainSeg, toolFixture } from "./support/fixtures.ts";
import { paint, T } from "./support/theme.ts";

test("toolSeg: empty → undefined", () => {
	assert.equal(toolSeg(newToolState(), 4, ICONS.nerd, T, 0), undefined);
});

test("toolSeg: groups by (name, status) in first-seen order; running tools go last with elapsed", () => {
	const t = toolFixture();
	t.running.set("id1", { name: "read", startMs: 50_000 });
	assert.equal(
		plainSeg(toolSeg(t, 4, ICONS.nerd, T, 53_000)),
		"󱁤  ✓ bash ×2 · ✓ web-search-prime_web_search_prime ×1 · ✗ bash ×1 · ◐ read 3.0s",
	);
});

test("toolSeg: finished groups beyond the free slots fold into +N (their call count); running tools are never folded", () => {
	const t = toolFixture();
	t.running.set("id1", { name: "read", startMs: 0 });
	const s = toolSeg(t, 2, ICONS.nerd, T, 0)!;
	assert.equal(plainSeg(s), "󱁤  ✓ bash ×2 · ◐ read 0.0s · +2");
	assert.equal(s.pri, 100);
	assert.equal(plainSeg(s.fallback!()), "󱁤 5");
	assert.equal(s.fallback!()!.pri, 50);
	assert.equal(s.fallback!()!.fallback, undefined);
	// With no free slot at all, every finished group folds and the running one still shows.
	assert.equal(plainSeg(toolSeg(t, 1, ICONS.nerd, T, 0)), "󱁤  ◐ read 0.0s · +4");
});

test("toolSeg: a long run keeps the running tool visible past maxGroups distinct finished tools", () => {
	const t = newToolState();
	for (const name of ["bash", "read", "edit", "write", "grep", "find"])
		t.done.set(`✓${name}`, { name, failed: false, n: 1 });
	t.running.set("id9", { name: "bash", startMs: 3000 });
	assert.equal(
		plainSeg(toolSeg(t, 4, ICONS.nerd, T, 4000)),
		"󱁤  ✓ bash ×1 · ✓ read ×1 · ✓ edit ×1 · ◐ bash 1.0s · +3",
	);
});

test("toolSeg: ascii icons", () => {
	const s = toolSeg(toolFixture(), 4, ICONS.ascii, T, 0)!;
	assert.equal(plainSeg(s), "✓ bash ×2 · ✓ web-search-prime_web_search_prime ×1 · ✗ bash ×1");
	assert.equal(plainSeg(s.fallback!()), "tools 4");
});

test("toolSeg: marks, names and counts are colored", () => {
	const text = toolSeg(toolFixture(), 4, ICONS.nerd, T, 0)!.text;
	assert.ok(text.includes(`${paint("success", "✓")} ${paint("text", "bash")}${paint("dim", " ×2")}`));
	assert.ok(text.includes(paint("error", "✗")));
});

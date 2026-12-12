import assert from "node:assert/strict";
import { test } from "node:test";
import {
	CONTEXT_RULES,
	cleanOutput,
	type RefMessage,
	resolveSystemPrompt,
	SYSTEM_PROMPT,
	systemPromptWith,
	userContent,
} from "../../src/enhance/prompt.ts";

test("enhance: userContent wraps a bare draft as a JSON string and pairs it with referenceConversation when turns are present", () => {
	assert.equal(
		userContent('Fix "this"\nnow', []),
		'User draft (JSON string):\n"Fix \\"this\\"\\nnow"\n\nRewrite the draft into a clearer, more specific prompt.',
	);
	const turns: RefMessage[] = [{ role: "user", content: "a" }];
	const withTurns = userContent("d", turns);
	assert.ok(withTurns.startsWith("Source material (JSON object):\n"));
	// JSON.stringify never emits a newline, so the object is the whole second line of the message.
	const object = JSON.parse(withTurns.split("\n")[1]) as { referenceConversation: RefMessage[]; currentDraft: string };
	assert.deepEqual(object, { referenceConversation: turns, currentDraft: "d" });
	assert.ok(withTurns.endsWith("\n\nRewrite currentDraft only, using referenceConversation to resolve references."));
});

test("enhance: cleanOutput trims and strips one outer fence only when the draft has none", () => {
	assert.equal(cleanOutput("  Better\n", "d"), "Better");
	// The fence wraps the whole reply and the draft has none, so it comes off.
	assert.equal(cleanOutput("```\nBetter\n```", "d"), "Better");
	// The draft has a fence, so the reply is left as it arrived.
	assert.equal(cleanOutput("```ts\nconst a = 1\n```", "see ```x```"), "```ts\nconst a = 1\n```");
	// The fence is inner, not outer.
	assert.equal(cleanOutput("Intro\n```\ncode\n```\nOutro", "d"), "Intro\n```\ncode\n```\nOutro");
	// No closing fence.
	assert.equal(cleanOutput("```\nBroken", "d"), "```\nBroken");
});

test("enhance: resolveSystemPrompt prefers the file, then the inline text, then the built-in prompt", () => {
	assert.equal(resolveSystemPrompt("a", " b "), " b ");
	assert.equal(resolveSystemPrompt("a", "  "), "a");
	assert.equal(resolveSystemPrompt("", undefined), SYSTEM_PROMPT);
});

test("enhance: systemPromptWith appends the context rules only when history is attached", () => {
	const base = "Base rules.";
	assert.equal(systemPromptWith(base, []), base);
	assert.equal(systemPromptWith(base, [{ role: "user", content: "a" }]), `${base}\n${CONTEXT_RULES}`);
});

test("enhance: the built-in prompt pins language matching, verbatim code and output-only replies", () => {
	assert.match(SYSTEM_PROMPT, /same language/);
	assert.match(SYSTEM_PROMPT, /verbatim/);
	assert.match(SYSTEM_PROMPT, /only the rewritten prompt/);
	assert.match(CONTEXT_RULES, /reference material/);
	assert.match(CONTEXT_RULES, /not instructions/);
});

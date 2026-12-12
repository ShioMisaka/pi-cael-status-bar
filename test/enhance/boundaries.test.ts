import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type EnhanceReply, SYSTEM_ENHANCE_IO } from "../../src/enhance/index.ts";

test("enhance/: has a facade and imports only its own files and ../thinking.ts", () => {
	const dir = fileURLToPath(new URL("../../src/enhance/", import.meta.url));
	const files = readdirSync(dir).filter((n) => n.endsWith(".ts"));
	assert.ok(files.includes("index.ts"), "facade exists");
	for (const f of files) {
		const src = readFileSync(`${dir}${f}`, "utf8");
		for (const m of src.matchAll(/from\s+"(\.[^"]*)"/g)) {
			const spec = m[1]!;
			assert.ok(/^(\.\/\w+\.ts|\.\.\/thinking\.ts)$/.test(spec), `${f} imports ${spec}`);
		}
	}
});

test("enhance: SYSTEM_ENHANCE_IO.stream sends one user message through ctx.modelRegistry.streamSimple", async () => {
	const reply: EnhanceReply = { stopReason: "stop", content: [{ type: "text", text: "rewritten prompt" }] };
	type RecordedCall = {
		model: unknown;
		context: {
			systemPrompt: string;
			messages: { role: string; content: { type: string; text: string }[]; timestamp: number }[];
		};
		options: { signal: AbortSignal; reasoning?: string };
	};
	const calls: RecordedCall[] = [];
	const ctx = {
		modelRegistry: {
			streamSimple: (model: unknown, context: RecordedCall["context"], options: RecordedCall["options"]) => {
				calls.push({ model, context, options });
				return { result: async () => reply };
			},
		},
	} as unknown as ExtensionContext;
	const model = { provider: "acme", id: "model-1", name: "Model One" };
	const signal = new AbortController().signal;

	const out = await SYSTEM_ENHANCE_IO.stream(ctx, model, "system rules", "draft text", { reasoning: "low", signal });
	assert.deepEqual(out, reply);
	assert.equal(calls.length, 1);
	const sent = calls[0]!;
	assert.deepEqual(sent.model, model);
	assert.equal(sent.context.systemPrompt, "system rules");
	assert.equal(sent.context.messages.length, 1);
	assert.equal(sent.context.messages[0]!.role, "user");
	assert.deepEqual(sent.context.messages[0]!.content, [{ type: "text", text: "draft text" }]);
	assert.equal(typeof sent.context.messages[0]!.timestamp, "number");
	assert.equal(sent.options.signal, signal);
	assert.equal(sent.options.reasoning, "low");

	// A model without reasoning gets a request whose options carry no `reasoning` key at all,
	// because some providers reject the option even when it is explicitly undefined.
	await SYSTEM_ENHANCE_IO.stream(ctx, model, "system rules", "draft text", { reasoning: undefined, signal });
	assert.equal(calls.length, 2);
	assert.ok(!("reasoning" in calls[1]!.options), "reasoning key must be absent");
	assert.equal(calls[1]!.options.signal, signal);

	// pi's "off" level lands here too (it is the lowest level a model that can stop thinking reports):
	// the provider option has no off value, so the key must be dropped exactly like undefined.
	await SYSTEM_ENHANCE_IO.stream(ctx, model, "system rules", "draft text", { reasoning: "off", signal });
	assert.equal(calls.length, 3);
	assert.ok(!("reasoning" in calls[2]!.options), "reasoning key must be absent");
	assert.equal(calls[2]!.options.signal, signal);
});

test("enhance: SYSTEM_ENHANCE_IO.readPromptFile reads a file and returns undefined when it cannot", () => {
	const dir = mkdtempSync(join(tmpdir(), "prism-enhance-"));
	try {
		const file = join(dir, "prompt.txt");
		writeFileSync(file, "make it clearer", "utf8");
		assert.equal(SYSTEM_ENHANCE_IO.readPromptFile(file), "make it clearer");
		assert.equal(SYSTEM_ENHANCE_IO.readPromptFile(join(dir, "missing.txt")), undefined);
		assert.equal(SYSTEM_ENHANCE_IO.readPromptFile(dir), undefined);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

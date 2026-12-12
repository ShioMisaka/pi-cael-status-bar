import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("attention/: imports nothing from the footer — only node builtins, pi-coding-agent and its own files", () => {
	const dir = fileURLToPath(new URL("../../src/attention/", import.meta.url));
	const files = readdirSync(dir).filter((n) => n.endsWith(".ts"));
	assert.ok(files.includes("index.ts"), "facade exists");
	for (const f of files) {
		const src = readFileSync(`${dir}${f}`, "utf8");
		for (const m of src.matchAll(/from\s+"(\.[^"]*)"/g)) {
			const spec = m[1]!;
			assert.ok(/^\.\/\w+\.ts$/.test(spec), `${f} imports ${spec}`);
		}
	}
});

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

test("tps/: imports nothing from the footer — only pi, the core facade and its own files", () => {
	const dir = fileURLToPath(new URL("../../src/tps/", import.meta.url));
	for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
		const src = readFileSync(`${dir}${f}`, "utf8");
		for (const m of src.matchAll(/from\s+"(\.[^"]*)"/g)) {
			const spec = m[1]!;
			const ok = /^\.\/\w+\.ts$/.test(spec) || spec === "../core/index.ts";
			assert.ok(ok, `${f} imports ${spec}`);
		}
	}
});

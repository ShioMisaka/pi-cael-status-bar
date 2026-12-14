import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const RUNTIME_FILES = new Set(["controller.ts", "index.ts"]);
const RUNTIME_SHARED = new Set(["../agents.ts", "../config.ts", "../timers.ts"]);

test("attention/: pure files import only sibling files; controller/index may also import shared config and timers", () => {
	const dir = fileURLToPath(new URL("../../src/attention/", import.meta.url));
	const files = readdirSync(dir).filter((n) => n.endsWith(".ts"));
	assert.ok(files.includes("index.ts"), "facade exists");
	for (const f of files) {
		const src = readFileSync(`${dir}${f}`, "utf8");
		const runtime = RUNTIME_FILES.has(f);
		for (const m of src.matchAll(/from\s+"(\.[^"]*)"/g)) {
			const spec = m[1]!;
			const ok = /^\.\/\w+\.ts$/.test(spec) || (runtime && RUNTIME_SHARED.has(spec));
			assert.ok(ok, `${f} imports ${spec}`);
		}
	}
});

test("attention/: nothing outside src/attention/ bypasses src/attention/index.ts", () => {
	const root = fileURLToPath(new URL("../../", import.meta.url));
	const candidates = [
		"index.ts",
		...readdirSync(`${root}src`, { recursive: true, encoding: "utf8" })
			.filter((p) => p.endsWith(".ts") && !p.startsWith("attention/"))
			.map((p) => `src/${p}`),
	];
	for (const rel of candidates) {
		const src = readFileSync(`${root}${rel}`, "utf8");
		for (const m of src.matchAll(/from\s+"([^"]*attention\/[^"]+)"/g)) {
			const spec = m[1]!;
			assert.ok(spec.endsWith("attention/index.ts"), `${rel} bypasses attention facade via ${spec}`);
		}
	}
});

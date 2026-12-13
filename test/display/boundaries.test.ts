import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const PURE = new Set(["classify.ts", "describe.ts", "layout.ts"]);
const SHARED = new Set(["../text.ts", "../segments.ts", "../theme.ts", "../config.ts"]);
const PI = "@earendil-works/pi-coding-agent";

test("display/: pure files import only siblings and the shared text, segments, theme and config; runtime files may also import timers and pi-tui", () => {
	const dir = fileURLToPath(new URL("../../src/display/", import.meta.url));
	const files = readdirSync(dir).filter((n) => n.endsWith(".ts"));
	assert.ok(files.includes("index.ts"), "facade exists");
	assert.deepEqual(files.filter((f) => !PURE.has(f)).sort(), ["controller.ts", "index.ts", "renderer.ts"]);
	for (const f of files) {
		const src = readFileSync(`${dir}${f}`, "utf8");
		for (const m of src.matchAll(/from\s+"(\.[^"]*)"/g)) {
			const spec = m[1]!;
			const ok = /^\.\/\w+\.ts$/.test(spec) || SHARED.has(spec) || (!PURE.has(f) && spec === "../timers.ts");
			assert.ok(ok, `${f} imports ${spec}`);
		}
	}
});

test("display/: pi-coding-agent is imported for its types only", () => {
	const dir = fileURLToPath(new URL("../../src/display/", import.meta.url));
	const re = new RegExp(`^import\\s+(type\\s+)?[^;]*from\\s+"${PI}";`, "gm");
	for (const f of readdirSync(dir).filter((n) => n.endsWith(".ts"))) {
		const src = readFileSync(`${dir}${f}`, "utf8");
		const imports = [...src.matchAll(re)];
		assert.ok(
			imports.every((m) => m[1] === "type "),
			`${f} imports a value from pi-coding-agent`,
		);
	}
});

test("display/: nothing outside src/display/ bypasses src/display/index.ts", () => {
	const root = fileURLToPath(new URL("../../", import.meta.url));
	const candidates = [
		"index.ts",
		...readdirSync(`${root}src`, { recursive: true, encoding: "utf8" })
			.filter((p) => p.endsWith(".ts") && !p.startsWith("display/"))
			.map((p) => `src/${p}`),
	];
	for (const rel of candidates) {
		const src = readFileSync(`${root}${rel}`, "utf8");
		for (const m of src.matchAll(/from\s+"([^"]*display\/[^"]+)"/g))
			assert.ok(m[1]!.endsWith("display/index.ts"), `${rel} bypasses display facade via ${m[1]}`);
	}
});

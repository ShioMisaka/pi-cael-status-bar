import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readAttentionFromFile, writeAttentionPatch } from "../../src/attention/persist.ts";

function withTempDir(fn: (dir: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "pi-prism-persist-"));
	try {
		fn(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("persist: creates parent directories and writes piPrism.attention when settings.json does not exist", () => {
	withTempDir((dir) => {
		const file = join(dir, "nested", "agent", "settings.json");
		const res = writeAttentionPatch(file, { volume: 65 });
		assert.deepEqual(res, { ok: true, projectOverrides: [] });
		const text = readFileSync(file, "utf8");
		assert.ok(text.endsWith("\n"));
		assert.deepEqual(JSON.parse(text), { piPrism: { attention: { volume: 65 } } });
		assert.deepEqual(readdirSync(join(dir, "nested", "agent")), ["settings.json"]);
	});
});

test("persist: merges patch into existing settings.json while preserving unrelated keys and stripping UTF-8 BOM", () => {
	withTempDir((dir) => {
		const file = join(dir, "settings.json");
		writeFileSync(
			file,
			`\uFEFF${JSON.stringify({ theme: "dark", piPrism: { style: "plain", attention: { enabled: true, volume: 80 } } }, null, 2)}\n`,
			"utf8",
		);
		const res = writeAttentionPatch(file, { sound: false, volume: 40 });
		assert.deepEqual(res, { ok: true, projectOverrides: [] });
		assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), {
			theme: "dark",
			piPrism: {
				style: "plain",
				attention: { enabled: true, sound: false, volume: 40 },
			},
		});
		assert.deepEqual(readdirSync(dir), ["settings.json"]);
	});
});

test("persist: refuses to overwrite invalid JSON or non-object root, piPrism, or piPrism.attention", () => {
	const cases = [
		["invalid JSON", "{broken"],
		["array root", "[]"],
		["null root", "null"],
		["non-object piPrism", '{"piPrism": "bad"}'],
		["non-object piPrism.attention", '{"piPrism": {"attention": 123}}'],
	] as const;

	for (const [label, content] of cases) {
		withTempDir((dir) => {
			const file = join(dir, "settings.json");
			writeFileSync(file, content, "utf8");
			const res = writeAttentionPatch(file, { enabled: false });
			assert.equal(res.ok, false, label);
			assert.equal(readFileSync(file, "utf8"), content, `${label}: original file untouched`);
			assert.deepEqual(readdirSync(dir), ["settings.json"], `${label}: no leftover temp files`);
		});
	}
});

test("persist: reports keys overridden by project settings.json and reads valid subsets via readAttentionFromFile", () => {
	withTempDir((dir) => {
		const globalFile = join(dir, "global.json");
		const projectFile = join(dir, "project.json");
		writeFileSync(
			projectFile,
			JSON.stringify({
				piPrism: {
					attention: {
						volume: 30,
						sound: false,
						enabled: "not-a-bool",
						title: 42,
					},
				},
			}),
			"utf8",
		);

		assert.deepEqual(readAttentionFromFile(join(dir, "missing.json")), undefined);
		assert.deepEqual(readAttentionFromFile(projectFile), { sound: false, volume: 30 });

		const res = writeAttentionPatch(globalFile, { volume: 70, title: false }, projectFile);
		assert.deepEqual(res, { ok: true, projectOverrides: ["volume"] });
		assert.deepEqual(readAttentionFromFile(globalFile), { volume: 70, title: false });
	});
});

test("persist: preserves restrictive file permissions (0600) across atomic rename", {
	skip: process.platform === "win32",
}, () => {
	withTempDir((dir) => {
		const file = join(dir, "settings.json");
		writeFileSync(file, '{"theme":"dark"}\n', { encoding: "utf8", mode: 0o600 });
		chmodSync(file, 0o600);
		const res = writeAttentionPatch(file, { volume: 45 });
		assert.equal(res.ok, true);
		assert.equal(statSync(file).mode & 0o777, 0o600);
	});
});

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

// The `src/core` directory is a verbatim copy of pi-cael's core, made by `scripts/sync-core.mjs` (contract C-8).
// A hand-edited copy drifts from the source silently and the plugin's behaviour and Cael's part company, so the
// manifest's hashes are the only proof the copy is honest. Hashes are taken over text with `\r\n` normalised to
// `\n`, because a Windows checkout with `core.autocrlf=true` must still verify.
const CORE = path.resolve(import.meta.dirname, "../src/core");

test("core-sync: the copy matches its manifest and every hash is over normalised text", () => {
	assert.ok(existsSync(CORE), "src/core does not exist — run scripts/sync-core.mjs to copy the core from pi-cael");
	const manifest = JSON.parse(readFileSync(path.join(CORE, "sync-manifest.json"), "utf8")) as {
		source: string;
		files: { path: string; sha256: string }[];
	};
	const digest = (text: string): string => createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex");
	for (const file of manifest.files) {
		const abs = path.join(CORE, file.path);
		assert.ok(existsSync(abs), `${file.path}: listed in the manifest but missing from the copy`);
		assert.equal(digest(readFileSync(abs, "utf8")), file.sha256, `${file.path}: differs from its recorded hash`);
	}
	// Nothing but the manifest's own files may sit under src/core: an extra file is a hand edit the manifest cannot vouch for.
	const onDisk = readdirSync(CORE, { recursive: true, encoding: "utf8" })
		.filter((p) => /\.(ts|json)$/.test(p))
		.map((p) => p.replaceAll("\\", "/"))
		.sort();
	const listed = [...manifest.files.map((f) => f.path), "sync-manifest.json"].sort();
	assert.deepEqual(onDisk, listed, "src/core holds files the manifest does not list");
});

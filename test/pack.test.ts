import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { sep } from "node:path";
import { test } from "node:test";

const pack = async () => {
	// Windows' npm is a `.cmd` shim, which Node refuses to execFile directly, so the command goes through a shell there.
	const { stdout } =
		process.platform === "win32"
			? spawnSync("npm pack --dry-run --json", { encoding: "utf8", shell: true })
			: spawnSync("npm", ["pack", "--dry-run", "--json"], { encoding: "utf8" });
	return (JSON.parse(stdout)[0] as { files: { path: string }[] }).files.map((f) => f.path);
};

test("pack: the npm tarball carries index.ts, every src module, the schema, the docs and the assets — and nothing from test/", async () => {
	const packed = await pack();
	const assets = readdirSync("assets", { encoding: "utf8" })
		.map((p) => `assets/${p}`)
		.sort();
	const onDisk = [
		"index.ts",
		// readdirSync separates directories with the platform's own separator, while a tarball entry always uses `/`.
		...readdirSync("src", { recursive: true, encoding: "utf8" })
			.filter((p) => p.endsWith(".ts"))
			.map((p) => `src/${p.split(sep).join("/")}`),
		...assets,
	];
	for (const f of onDisk) assert.ok(packed.includes(f), `${f} is packed`);
	assert.ok(!packed.some((p) => p.startsWith("test/")));
	// The sync manifest ships with the core copy it vouches for, so the tarball's provenance stays auditable.
	assert.deepEqual(
		packed.filter((p) => !p.endsWith(".ts")).sort(),
		[
			"CHANGELOG.md",
			"LICENSE",
			"README.md",
			"README_zh.md",
			"package.json",
			"schemas/settings.schema.json",
			"src/core/sync-manifest.json",
			...assets,
		].sort(),
	);
});

test("pack: every image the READMEs reference is on disk and in the tarball", async () => {
	const packed = await pack();
	for (const readme of ["README.md", "README_zh.md"]) {
		const refs = [...readFileSync(readme, "utf8").matchAll(/\((assets\/[^)\s]+)\)|src="(assets\/[^"\s]+)"/g)].map(
			(m) => m[1] ?? m[2],
		);
		assert.ok(refs.length > 0, `${readme} references an image`);
		for (const ref of refs) {
			assert.ok(existsSync(ref), `${readme}: ${ref} exists`);
			assert.ok(packed.includes(ref), `${readme}: ${ref} is packed`);
		}
	}
});

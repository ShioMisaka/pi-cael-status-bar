import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("generate: the README table and the schema are up to date and wrap pi's own schema", () => {
	const result = spawnSync(process.execPath, ["scripts/generate.mjs", "--plugin", ".", "--check"], {
		encoding: "utf8",
	});
	assert.equal(result.status, 0, result.stdout);
	const schema = JSON.parse(readFileSync("schemas/settings.schema.json", "utf8")) as {
		allOf: [
			{ $id?: string },
			{ properties: { cael: { properties: Record<string, { properties: Record<string, unknown> }> } } },
		];
	};
	assert.equal(schema.allOf[0].$id, "https://pi.dev/schemas/settings.schema.json");
	interface Node {
		type?: string;
		properties?: Record<string, Node>;
	}
	const rows =
		(schema.allOf[1].properties.cael.properties.statusBar?.properties as Record<string, Node> | undefined) ?? {};
	assert.equal(rows.enabled?.type, "boolean");
	assert.deepEqual(rows.context?.properties, {
		warn: { type: "integer", minimum: 0, maximum: 100 },
		danger: { type: "integer", minimum: 0, maximum: 100 },
		barWidth: { type: "integer", minimum: 3, maximum: 20 },
	});
	// The three nested namespaces count once each: enabled, icons, style, context, cache, tools, tps.
	assert.equal(Object.keys(rows).length, 7);
	assert.match(readFileSync("README.md", "utf8"), /\| `cael\.statusBar\.tps\.stats` \| both \|/);
	assert.match(readFileSync("README_zh.md", "utf8"), /\| `cael\.statusBar\.cache\.ok` \| 50 \|/);
});

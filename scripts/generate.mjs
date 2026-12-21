// Generates what the declaration tables imply, so a setting exists once and its documentation cannot
// drift: the setting tables inside README.md and README_zh.md, and schemas/settings.schema.json.
//
//   node scripts/generate.mjs                 rewrite the generated files in this repository
//   node scripts/generate.mjs --check         exit 1 when a generated file differs from its tables
//   node scripts/generate.mjs --out <dir>     write to <dir> instead (what the tests use)
//   node scripts/generate.mjs --plugin <dir>  the status bar plugin at <dir>: its tables and its schema
//
// Node strips the types of the .ts table modules itself; nothing here needs a build step.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const valueOf = (flag) => {
	const at = args.indexOf(flag);
	return at >= 0 ? args[at + 1] : undefined;
};
const CHECK = args.includes("--check");
const OUT = valueOf("--out") === undefined ? undefined : path.resolve(valueOf("--out"));
const PLUGIN = valueOf("--plugin") === undefined ? undefined : path.resolve(valueOf("--plugin"));

const pick = (text, lang) => text[lang] ?? (lang === "en" ? text.zh : text.en) ?? "";
const show = (value, lang) =>
	typeof value === "boolean"
		? pick(lang === "en" ? { en: "on", zh: "开" } : { zh: "开" }, lang)
		: value === ""
			? pick(lang === "en" ? { en: "(none)", zh: "（无）" } : { zh: "（无）" }, lang)
			: String(value);

const takes = (def, lang) =>
	def.range !== undefined
		? `${def.range.min}–${def.range.max}`
		: def.options !== undefined
			? def.options.join(" · ")
			: def.format === "model-ref"
				? pick({ en: "provider/modelId", zh: "provider/modelId" }, lang)
				: "";

const legacyOf = (def) => (def.legacy === undefined ? "" : `\`piPrism.${def.legacy[0]}\``);

/** The rows of one table, in the README's column order; an old-key column appears when any row has one. */
function tableRows(table, lang) {
	const withLegacy = table.settings.some((def) => def.legacy !== undefined);
	const head = ["Key", "Default", "Values", ...(withLegacy ? ["Old key"] : []), "Meaning"];
	const zh = ["键", "默认值", "取值", ...(withLegacy ? ["旧键"] : []), "含义"];
	const line = (cells) => `| ${cells.join(" | ")} |`;
	const rows = table.settings.map((def) =>
		[
			`\`cael.${table.id}.${def.key}\``,
			show(def.default, lang),
			takes(def, lang),
			...(withLegacy ? [legacyOf(def)] : []),
			pick(def.description, lang),
		].join(" | "),
	);
	return [line(lang === "en" ? head : zh), line(head.map(() => "---")), ...rows.map((row) => `| ${row} |`)].join("\n");
}

const SECTION = (lang, body) => `<!-- settings:${lang}:start -->\n${body}\n<!-- settings:${lang}:end -->`;

/** `cael.<namespace>.<leaf>` as nested objects; every level stays open to unknown keys, as the runtime is. */
function caelSchema(tables) {
	const namespaces = {};
	for (const table of tables) {
		const leaves = {};
		for (const def of table.settings) {
			const node =
				def.type === "boolean"
					? { type: "boolean" }
					: def.type === "integer"
						? { type: "integer", minimum: def.range?.min, maximum: def.range?.max }
						: def.options !== undefined
							? { type: "string", enum: def.options }
							: { type: "string" };
			const parts = def.key.split(".");
			let at = leaves;
			for (const part of parts.slice(0, -1)) at = at[part] ??= { type: "object", properties: {} }, (at = at.properties);
			at[parts.at(-1)] = node;
		}
		namespaces[table.id] = { type: "object", properties: leaves };
	}
	return { type: "object", properties: { cael: { type: "object", properties: namespaces } } };
}

async function loadTables() {
	if (PLUGIN !== undefined) {
		// By file URL: a bare absolute path is not a valid module specifier on Windows.
		const mod = await import(pathToFileURL(path.join(PLUGIN, "src/status-bar/settings.ts")).href);
		return { tables: [mod.STATUS_BAR_TABLE], plugin: true };
	}
	const [enhance, display, attention, panel, catalog] = await Promise.all([
		import("../src/components/enhance/settings.ts"),
		import("../src/components/display/settings.ts"),
		import("../src/components/attention/settings.ts"),
		import("../src/panel/settings.ts"),
		import("../src/panel/catalog.ts"),
	]);
	return {
		tables: [enhance.ENHANCE_TABLE, display.DISPLAY_TABLE, attention.ATTENTION_TABLE, panel.PANEL_TABLE, catalog.STATUS_BAR_TABLE_DATA],
		plugin: false,
	};
}

async function render() {
	const { tables, plugin } = await loadTables();
	const titled = {};
	for (const table of tables) titled[table.id] = table;
	const section = (lang) =>
		tables
			.map((table) => `### ${pick(table.title, lang)}\n\n${tableRows(table, lang)}`)
			.join("\n\n");
	const piSchema = JSON.parse(
		readFileSync(path.join(ROOT, "node_modules/@earendil-works/pi-coding-agent/schemas/settings.schema.json"), "utf8"),
	);
	const schema = {
		$schema: piSchema.$schema,
		title: "pi settings with Cael",
		description: plugin
			? "pi's own settings schema plus the keys of the status bar plugin under `cael.statusBar`."
			: "pi's own settings schema plus every key Cael reads under `cael`; unknown keys stay allowed, as the runtime allows them.",
		allOf: [piSchema, caelSchema(tables)],
	};
	const files = {
		"README.md": section("en"),
		"README_zh.md": section("zh"),
		"schemas/settings.schema.json": `${JSON.stringify(schema, null, 2)}\n`,
	};
	if (PLUGIN !== undefined) {
		files["README.md"] = section("en");
	}
	void plugin;
	void titled;
	return files;
}

const between = (text, lang, body) =>
	text.replace(new RegExp(`<!-- settings:${lang}:start -->[\\s\\S]*?<!-- settings:${lang}:end -->`), SECTION(lang, body));

function target(file) {
	return path.join(OUT ?? (PLUGIN ?? ROOT), file);
}

async function main() {
	const generated = await render();
	const current = {
		"README.md": [between(readFileSync(target("README.md"), "utf8"), "en", generated["README.md"]), generated["README.md"]],
		"README_zh.md": [between(readFileSync(target("README_zh.md"), "utf8"), "zh", generated["README_zh.md"]), generated["README_zh.md"]],
		"schemas/settings.schema.json": [generated["schemas/settings.schema.json"]],
	};
	let drifted = 0;
	for (const [file, [content]] of Object.entries(current)) {
		const at = target(file);
		const before = existsSync(at) ? readFileSync(at, "utf8") : undefined;
		if (before === content) continue;
		drifted += 1;
		console.log(`${CHECK ? "differs" : "writes"} ${at}`);
		if (!CHECK) {
			mkdirSync(path.dirname(at), { recursive: true });
			writeFileSync(at, content);
		}
	}
	if (CHECK && drifted > 0) process.exit(1);
}

await main();

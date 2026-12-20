import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

// The layering guard, adapted from pi-cael's own `test/boundaries.test.ts`: the synced core must stay portable, the
// peer packages are the only packages source may touch, and every subsystem is reached through its facade. The
// guard reads the repository's text rather than its module graph, so it holds before anything is even imported: it
// scans every `.ts` file under `src/` and `entries/`, collects each import specifier and resolves the relative
// ones to repository paths.

const ROOT = path.resolve(import.meta.dirname, "..");

const PEER_PACKAGES = ["@earendil-works/pi-coding-agent", "@earendil-works/pi-tui"] as const;

/** Every `.ts` file under `dir`, as repo-root-relative posix paths; an absent directory yields an empty list (`entries/` does not exist here). */
function sourceFiles(dir: string): string[] {
	const abs = path.join(ROOT, dir);
	if (!existsSync(abs)) return [];
	return readdirSync(abs, { recursive: true, encoding: "utf8" })
		.filter((entry) => entry.endsWith(".ts"))
		.map((entry) => path.posix.join(dir, entry.replaceAll("\\", "/")));
}

const files = [...sourceFiles("src"), ...sourceFiles("entries")];

const SPECIFIER_PATTERNS = [
	/from\s*"([^"]+)"/g, // static imports and `export … from`
	/\bimport\s*"([^"]+)"/g, // side-effect imports
	/\bimport\(\s*"([^"]+)"\s*\)/g, // dynamic imports
] as const;

/** Every import specifier in a source text: `from "…"`, `import "…"` and `import("…")`, including `import type` and `export … from`. */
function specifiersIn(source: string): string[] {
	const found = new Set<string>();
	for (const pattern of SPECIFIER_PATTERNS) for (const m of source.matchAll(pattern)) found.add(m[1]!);
	return [...found];
}

function specifiersOf(file: string): string[] {
	return specifiersIn(readFileSync(path.join(ROOT, file), "utf8"));
}

/** A relative specifier resolved to a repo-root-relative posix path, or `undefined` when it is a bare one. */
function resolvesTo(file: string, spec: string): string | undefined {
	if (!spec.startsWith(".")) return undefined;
	return path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
}

/** Whether `p` is the directory `dir` itself or anywhere inside its subtree. */
const within = (p: string, dir: string): boolean => p === dir || p.startsWith(`${dir}/`);

test("layers: core imports only node builtins, the two peer packages and files inside src/core", () => {
	// The core travels verbatim from pi-cael, so it cannot reach for anything the host does not carry. The facade is
	// the first file the guard requires: without it there is no core to guard at all.
	const facade = "src/core/index.ts";
	assert.ok(
		existsSync(path.join(ROOT, facade)),
		"src/core does not exist yet — the guard requires the core's facade src/core/index.ts",
	);
	for (const file of files.filter((f) => within(f, "src/core"))) {
		for (const spec of specifiersOf(file)) {
			const peer = PEER_PACKAGES.some((name) => spec === name || spec.startsWith(`${name}/`));
			const internal = resolvesTo(file, spec)?.startsWith("src/core/") ?? false;
			assert.ok(
				spec.startsWith("node:") || peer || internal,
				`${file} imports "${spec}": the core imports only node:* builtins, the two peer packages and itself`,
			);
		}
	}
});

test("layers: nothing imports @earendil-works/pi-ai, and src/ and entries/ never import a devDependency", () => {
	const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as {
		peerDependencies: Record<string, string>;
		devDependencies: Record<string, string>;
	};
	// The two peers are installed as devDependencies too, so `npm test` resolves them; every other
	// devDependency is build- and test-only and must stay out of src/ and entries/.
	const devOnly = Object.keys(pkg.devDependencies).filter((name) => !(name in pkg.peerDependencies));
	for (const file of files) {
		for (const spec of specifiersOf(file)) {
			assert.ok(
				spec !== "@earendil-works/pi-ai" && !spec.startsWith("@earendil-works/pi-ai/"),
				`${file} imports "${spec}": nothing in this package imports @earendil-works/pi-ai (N1)`,
			);
			const devDep = devOnly.find((name) => spec === name || spec.startsWith(`${name}/`));
			assert.ok(devDep === undefined, `${file} imports "${devDep}", a devDependency, under src/ or entries/`);
		}
	}
});

test("layers: a subsystem's internals are reached only through its index.ts", () => {
	// A subsystem is any directory under src/ that contains an index.ts. Its index is the only door for
	// importers outside it, so its internals can be rearranged without touching callers; files inside the
	// subsystem reach their own siblings directly. `src/core` lands here through the sync, `src/tps` is the
	// status bar's own subsystem; Task 7 adds `src/status-bar` under the same rule.
	const subsystems = files
		.filter((file) => file.startsWith("src/") && path.posix.basename(file) === "index.ts")
		.map((file) => path.posix.dirname(file));
	for (const file of files) {
		for (const dir of subsystems) {
			if (within(file, dir)) continue;
			for (const spec of specifiersOf(file)) {
				const target = resolvesTo(file, spec);
				if (target === undefined || !within(target, dir)) continue;
				assert.equal(
					target,
					`${dir}/index.ts`,
					`${file} imports "${spec}": outside ${dir}, the subsystem is reached only through ${dir}/index.ts`,
				);
			}
		}
	}
});

test("layers: the store may import settings at runtime, settings' runtime reach into the store is the pure reader", () => {
	// The store's write path calls the settings helpers, so the runtime edge points one way: store → settings.
	// The settings side borrows the store's types as `import type`, and its one runtime import is the pure
	// JSON reader; if a settings module ever reached the lock or the writer, a pure read could take locks
	// and write, and the safe direction the store's own write relies on would be gone.
	const READ_SIDE = new Set(["readJsonFile"]);
	for (const file of files.filter((f) => within(f, "src/core/settings"))) {
		const source = readFileSync(path.join(ROOT, file), "utf8");
		// `import type` and `export type` are erased at runtime, so stripping them leaves the runtime graph;
		// what remains must name the reader and nothing else from the store.
		const runtime = source.replaceAll(/^(?:import|export)\s+type\s[^;]*;/gm, "");
		for (const names of runtime.matchAll(/(?:import|export)\s*\{([^}]*)\}\s*from\s*"[^"]*\/store\/index\.ts"/g)) {
			for (const imported of names[1]!.split(",")) {
				const name = imported
					.trim()
					.replace(/^type\s+/, "")
					.split(" as ")[0]!
					.trim();
				if (name === "") continue;
				assert.ok(
					READ_SIDE.has(name),
					`${file} imports "${name}" from the store at runtime: settings' runtime reach is the pure reader`,
				);
			}
		}
	}
	// The one runtime edge the other way must exist, and it must take the settings helpers through their facade.
	assert.ok(
		specifiersOf("src/core/store/settings-store.ts").includes("../settings/index.ts"),
		"the store holds the runtime edge and reaches settings only through src/core/settings/index.ts",
	);
});

test("layers: the entry imports only the core facade, the version constants and its own subsystem", () => {
	// The entry file is what pi evaluates while loading the package, so what it pulls in decides how
	// much can break before the guard even runs (F3). The feature itself comes up through the dynamic
	// import inside `start`, and the subsystem is reached through its facade like any other importer's.
	const allowed = new Set(["./src/core/index.ts", "./src/status-bar/index.ts", "./src/version.ts"]);
	for (const spec of specifiersOf("index.ts")) {
		assert.ok(allowed.has(spec), `index.ts imports "${spec}": the entry stays the guard and its own table`);
	}
	assert.ok(
		specifiersOf("index.ts").includes("./src/status-bar/index.ts"),
		"the entry carries the table and the title the guard answers queries with",
	);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import type { Builtin } from "../../src/display/classify.ts";
import { callSummary, errorNote, lineRange, metricsOf, pathText, type ResultLike } from "../../src/display/describe.ts";
import { LOOK } from "../support/display.ts";
import { paint, plain } from "../support/theme.ts";

const text = (body: string, details?: unknown): ResultLike => ({ content: [{ type: "text", text: body }], details });

test("pathText: relative to cwd inside it, ~ under home, absolute elsewhere, all dim so the row sits back from the reply; empty and invalid arguments", () => {
	assert.equal(pathText("/home/me/.pi/src/x.ts", LOOK), paint("dim", "src/x.ts"));
	assert.equal(pathText("src/x.ts", LOOK), paint("dim", "src/x.ts"));
	assert.equal(pathText("/home/me/other/y.md", LOOK), paint("dim", "~/other/y.md"));
	assert.equal(pathText("/etc/hosts", LOOK), paint("dim", "/etc/hosts"));
	assert.equal(pathText("", LOOK), paint("dim", "..."));
	assert.equal(pathText("", LOOK, "."), paint("dim", "."));
	assert.equal(pathText(undefined, LOOK), paint("dim", "..."), "arguments still streaming: no path yet");
	assert.equal(pathText(42, LOOK), paint("error", "[invalid arg]"));
});

test("pathText: OSC 8 links when the terminal supports them", () => {
	const linked = pathText("src/x.ts", { ...LOOK, hyperlinks: true });
	assert.ok(linked.includes(pathToFileURL("/home/me/.pi/src/x.ts").href));
	assert.equal(plain(linked), "src/x.ts");
});

test("lineRange: pi's formatReadLineRange rules, reimplemented because this package never imports pi's values", () => {
	assert.deepEqual(
		[
			[undefined, undefined],
			[null, null],
			[10, undefined],
			[10, 40],
			["10", "5"],
			[undefined, 5],
			[1, 1],
			["x", 5],
			[10, "x"],
			[" 12 ", null],
		].map(([o, l]) => lineRange(o, l)),
		["", "", ":10", ":10-49", ":10-14", ":1-5", ":1-1", "", "", ":12"],
	);
});

test("callSummary: each tool's argument summary, every piece of it dim", () => {
	const s = (tool: "read", args: unknown) => callSummary(tool, args, LOOK);
	assert.equal(
		s("read", { path: "src/config.ts", offset: 10, limit: 40 }),
		`${paint("dim", "src/config.ts")}${paint("dim", ":10-49")}`,
	);
	assert.equal(s("read", { file_path: "/home/me/.pi/index.ts" }), paint("dim", "index.ts"));
	assert.equal(s("read", "not an object"), paint("dim", "..."));
	assert.equal(callSummary("bash", { command: "npm test" }, LOOK), paint("dim", "npm test"));
	assert.equal(
		callSummary("bash", { command: "npm test\nnpm run lint", timeout: 30 }, LOOK),
		`${paint("dim", "npm test")} ${paint("dim", "⋯")} ${paint("muted", "(timeout 30s)")}`,
	);
	assert.equal(plain(callSummary("bash", { command: "" }, LOOK)), "");
	assert.equal(callSummary("write", { file_path: "index.ts" }, LOOK), paint("dim", "index.ts"));
	// pi's write schema names the parameter `path`; the tolerant read keeps a file_path-shaped call working too.
	assert.equal(callSummary("write", { path: "index.ts" }, LOOK), paint("dim", "index.ts"));
	assert.equal(
		callSummary("grep", { pattern: "TODO", path: "src", glob: "*.ts", limit: 50 }, LOOK),
		`${paint("dim", "/TODO/")}${paint("dim", " in ")}${paint("dim", "src")}${paint("dim", " (*.ts)")}${paint("dim", " limit 50")}`,
	);
	assert.equal(
		callSummary("find", { pattern: "*.test.ts", path: "", limit: 10 }, LOOK),
		`${paint("dim", "*.test.ts")}${paint("dim", " in ")}${paint("dim", ".")}${paint("dim", " (limit 10)")}`,
	);
	assert.equal(callSummary("grep", {}, LOOK), `${paint("dim", "//")}${paint("dim", " in ")}${paint("dim", ".")}`);
	assert.equal(
		callSummary("ls", { path: "docs", limit: 5 }, LOOK),
		`${paint("dim", "docs")}${paint("dim", " (limit 5)")}`,
	);
	assert.equal(
		callSummary("ls", { path: "docs", limit: null }, LOOK),
		paint("dim", "docs"),
		"a null limit is an omitted argument, not `limit null`",
	);
});

test("metricsOf: lines, edits, matches, results, entries, exit codes, limits and truncation", () => {
	const m = (tool: Builtin, args?: unknown, result?: ResultLike, isError = false) =>
		metricsOf(tool, args ?? {}, result, isError, LOOK);
	// pi's own count (splitLinesForCounting): a trailing newline ends the last line instead of opening an empty one.
	assert.deepEqual(m("read", {}, text("a\nb\nc\n")), [paint("dim", "3 lines")]);
	const imageOnly = { content: [{ type: "image", data: "…" }] };
	assert.deepEqual(m("read", {}, imageOnly as ResultLike), [paint("dim", "image")]);
	assert.deepEqual(m("write", { content: "a\nb\n" }), [paint("dim", "2 lines")]);
	assert.deepEqual(m("edit", {}, text("", { diff: "@@ -1,2 +1,3 @@\n 1 a\n-2 b\n+2 b\n+3 c\n 4 d" })), [
		paint("success", "+2"),
		paint("error", "−1"),
	]);
	assert.deepEqual(m("grep", {}, text("a:1:x\nb:2:y\n")), [paint("dim", "2 matches")]);
	assert.deepEqual(m("grep", {}, text("No matches found")), [paint("dim", "0 matches")]);
	assert.deepEqual(
		m("grep", {}, text("a:1:x\n\n[100 matches limit reached. Use limit=200 for more]", { matchLimitReached: 100 })),
		[paint("dim", "1+ matches")],
	);
	assert.deepEqual(m("find", {}, text("No files found matching pattern")), [paint("dim", "0 results")]);
	assert.deepEqual(m("ls", {}, text("d\n", { entryLimitReached: 100 })), [paint("dim", "1+ entries")]);
	// pi counts interior blank lines too: only the one a trailing newline makes is dropped.
	assert.deepEqual(m("bash", {}, text("x\n\ny\n")), [paint("dim", "3 lines")]);
	assert.deepEqual(m("bash", {}, text("x", { truncation: { truncated: true } })), [
		paint("dim", "1 lines"),
		paint("warning", "⚠ truncated"),
	]);
	assert.deepEqual(m("bash", {}, text("x", { fullOutputPath: "/tmp/out" })), [
		paint("dim", "1 lines"),
		paint("warning", "⚠ truncated"),
	]);
	assert.deepEqual(m("bash", {}, text("out\nCommand exited with code 3"), true), [paint("error", "exit 3")]);
	assert.deepEqual(
		m("bash", {}, text("Command exited with code 1\nCommand exited with code 2"), true),
		[paint("error", "exit 2")],
		"the code comes from pi's appended sentence, the last one: a command's log may quote the sentence first",
	);
	assert.deepEqual(
		m("read", {}, text("1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n\n[12 more lines in file. Use offset=11 to continue.]")),
		[paint("dim", "10 lines")],
		"pi's own `N more lines` notice paragraph is not one of the shown lines",
	);
	assert.deepEqual(
		m(
			"bash",
			{},
			text("out1\nout2\n\n[Showing lines 1-2 of 200. Full output saved to /tmp/prism-out]", {
				truncation: { truncated: true },
			}),
		),
		[paint("dim", "2 lines"), paint("warning", "⚠ truncated")],
		"pi's own `[Showing lines …]` paragraph is not one of the output lines",
	);
	assert.deepEqual(
		m(
			"bash",
			{},
			text(
				"npm ERR! Failed at the build script.\n\n[Showing lines 1-2 of 400. Full output saved to /tmp/prism-out]\n\nCommand exited with code 2",
				{ truncation: { truncated: true } },
			),
			true,
		),
		[paint("error", "exit 2"), paint("warning", "⚠ truncated")],
		"on a failed, truncated command the exit code leads and the truncation marker closes the row",
	);
	assert.deepEqual(m("read", {}, text("File not found"), true), []);
	assert.deepEqual(m("grep", {}, text("")), []);
	assert.deepEqual(m("bash", {}), []);
});

test("metricsOf and errorNote: a result with no content or garbage details yields nothing instead of throwing", () => {
	for (const odd of [
		{},
		{ content: [] },
		{ content: "nope" },
		{ content: [{ type: "text" }] },
		{ content: [{ type: "text", text: "a" }], details: "garbage" },
	]) {
		const result = odd as ResultLike;
		assert.doesNotThrow(() => metricsOf("read", {}, result, true, LOOK));
		assert.doesNotThrow(() => errorNote("bash", result, LOOK));
	}
	assert.deepEqual(metricsOf("read", {}, {} as ResultLike, false, LOOK), []);
	assert.equal(errorNote("bash", { content: [{ type: "text" }] }, LOOK), "");
});

test("callSummary, pathText and errorNote: tool-supplied text is flattened and stripped of terminal controls before a compact row paints it", () => {
	assert.equal(
		plain(callSummary("grep", { pattern: "\x1b[31mTODO\nFIXME\x1b[0m", path: "src" }, LOOK)),
		"/TODO FIXME/ in src",
	);
	assert.equal(
		plain(callSummary("find", { pattern: "*.ts\tnow", path: "", limit: "5\n6" }, LOOK)),
		"*.ts now in . (limit 5 6)",
	);
	assert.equal(
		plain(callSummary("bash", { command: "\x1b[32mecho hi\x1b[0m\nnext", timeout: 30 }, LOOK)),
		"echo hi ⋯ (timeout 30s)",
	);
	assert.equal(plain(pathText("a\nb.ts", LOOK)), "a b.ts");
	assert.equal(plain(errorNote("read", text("\x1b[31mboom\x07\u202E"), LOOK)), "boom");
});

test("errorNote: the first line that says something, bash's status sentences skipped", () => {
	// pi appends the status sentence after the command's output, so an npm failure reads errors first.
	assert.equal(
		errorNote(
			"bash",
			text(
				"npm ERR! Failed at the prism@0.6.0 build script.\nnpm ERR! This is probably not a problem with npm.\n\nCommand exited with code 1",
			),
			LOOK,
		),
		paint("error", "npm ERR! Failed at the prism@0.6.0 build script."),
	);
	assert.equal(
		errorNote("bash", text("Command exited with code 1\n\nnpm ERR! Failed at the build script."), LOOK),
		paint("error", "npm ERR! Failed at the build script."),
	);
	// A bare exit-code sentence stays note-less: the row's `exit N` metric already says it.
	assert.equal(errorNote("bash", text("Command exited with code 1"), LOOK), "");
	// A bare terminated or timed-out status is all the error says, so that sentence is the note; pi may continue
	// the timed-out one on the same line, and the whole line is still one status.
	assert.equal(
		errorNote("bash", text("Command terminated without an exit code"), LOOK),
		paint("error", "Command terminated without an exit code"),
	);
	assert.equal(
		errorNote("bash", text("Command timed out after 30 seconds"), LOOK),
		paint("error", "Command timed out after 30 seconds"),
	);
	assert.equal(
		errorNote(
			"bash",
			text(
				"Command timed out after 30 seconds. The shell exited with code 0 after 30 seconds, but background processes it started kept writing output until the timeout.",
			),
			LOOK,
		),
		paint(
			"error",
			"Command timed out after 30 seconds. The shell exited with code 0 after 30 seconds, but background processes it started kept writing output until the timeout.",
		),
	);
	// `Command aborted` is not a status sentence: an aborted command has no exit code, so the note is where the row says what happened.
	assert.equal(errorNote("bash", text("Command aborted"), LOOK), paint("error", "Command aborted"));
	assert.equal(
		errorNote("read", text("\n  File not found: /x (cwd: /y)\nmore"), LOOK),
		paint("error", "File not found: /x (cwd: /y)"),
	);
	assert.equal(errorNote("edit", text(""), LOOK), "");
	assert.equal(errorNote("edit", undefined, LOOK), "");
});

import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import type { AgentToolResult, ToolRenderers } from "@earendil-works/pi-coding-agent";
import { type Component, Text, type TuiMouseEvent } from "@earendil-works/pi-tui";
import { builtinRenderers, type RendererDeps, type RowState } from "../../src/display/renderer.ts";
import { renderCtx } from "../support/display.ts";
import { FILE, paint, plain, SAVE, T, TERM } from "../support/theme.ts";

const hooks: RendererDeps = { icons: () => "nerd", rowRendered: () => {} };
const flush = (c: Component, width = 80): string[] => c.render(width).map((l) => plain(l).trimEnd());
const TEXT = (body: string): AgentToolResult<undefined> => ({
	content: [{ type: "text", text: body }],
	details: undefined,
});
const BAR = paint("borderMuted", "│");

test("builtinRenderers: a built-in row draws its own shell", () => {
	assert.equal(builtinRenderers("read", undefined, hooks).renderShell, "self");
});

test("renderer: a row streaming its arguments shows the clock's frame and the path so far; execution starts a clock of its own", (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1000 });
	const r = builtinRenderers("read", undefined, hooks);
	assert.deepEqual(flush(r.renderCall!({ path: "src/con" }, T, renderCtx({ args: { path: "src/con" } }))), [
		` ⠴ ${FILE} read  src/con`,
	]);
	const state = {} as RowState;
	const running = r.renderCall!(
		{ path: "src/config.ts" },
		T,
		renderCtx({ args: { path: "src/config.ts" }, executionStarted: true }, state),
	);
	t.mock.timers.tick(2500);
	assert.deepEqual(flush(running), [` ⠧ ${FILE} read  src/config.ts${" ".repeat(52)}2.5s`]);
	// The running elapsed time is painted dim by the header layout; no other test pins that colour.
	assert.ok(running.render(80)[0]!.includes(paint("dim", "2.5s")));
});

test("renderer: the result slot hands the header its metrics and error note; collapsed, it renders nothing", (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1000 });
	const r = builtinRenderers("bash", undefined, hooks);
	const state = {} as RowState;
	const args = { command: "npm run build" };
	const header = r.renderCall!(args, T, renderCtx({ args, executionStarted: true }, state));
	const final = renderCtx({ args, executionStarted: true, isPartial: false, isError: true, durationMs: 3100 }, state);
	assert.deepEqual(
		flush(
			r.renderResult!(
				TEXT("npm ERR! Failed at the prism@0.6.0 build script.\n\nCommand failed with exit code 1"),
				{ expanded: false, isPartial: false },
				T,
				final,
			),
		),
		[],
	);
	const lines = header.render(80);
	assert.equal(plain(lines[0]!), ` ✗ ${TERM} bash  npm run build${" ".repeat(43)}exit 1 · 3.1s`);
	assert.equal(plain(lines[1]!), `${" ".repeat(11)}npm ERR! Failed at the prism@0.6.0 build script.`);
	assert.ok(
		lines[0]!.includes(
			`${paint("error", "✗")} ${paint("bashMode", TERM)} ${T.bold(paint("bashMode", "bash "))} ${T.bold(paint("toolTitle", "npm run build"))}`,
		),
	);
	assert.ok(lines.every((l) => l.endsWith("\x1b[0m")));
});

test("renderer: a partial result leaves the row running; a write shows its line count from the arguments alone", (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1000 });
	const r = builtinRenderers("write", undefined, hooks);
	const args = { path: "docs/plan.md", content: "a\nb\nc" };
	const header = r.renderCall!(args, T, renderCtx({ args }));
	r.renderResult!(TEXT(""), { expanded: false, isPartial: true }, T, renderCtx({ args, isPartial: true }));
	assert.deepEqual(flush(header), [` ⠴ ${SAVE} write docs/plan.md${" ".repeat(50)}3 lines`]);
});

test("renderer: arguments still streaming, or not an object at all, still render one line", (t: TestContext) => {
	t.mock.timers.enable({ apis: ["Date"], now: 1000 });
	const r = builtinRenderers("bash", undefined, hooks);
	for (const args of [undefined, "npm te", [], {}]) {
		const lines = r.renderCall!(args as never, T, renderCtx({ args })).render(80);
		assert.equal(lines.length, 1);
		assert.ok(plain(lines[0]!).startsWith(` ⠴ ${TERM} bash`), String(args));
	}
});

test("renderer: expanded, both slots show pi's own rendering behind a rail", () => {
	let first: Component | undefined;
	const base: ToolRenderers = {
		renderCall: (_args, _theme, ctx) => {
			assert.equal(ctx.lastComponent, first, "pi's renderer gets back the component it returned last time");
			const made: Component = { render: (w) => [`w=${w}`], invalidate() {} };
			first = made;
			return made;
		},
		renderResult: () => new Text("\nout", 0, 0),
	};
	const r = builtinRenderers("read", base, hooks);
	const state = {} as RowState;
	const call = r.renderCall!({}, T, renderCtx({ expanded: true }, state));
	assert.deepEqual(
		call.render(80).map((l) => plain(l).trimEnd()),
		[" │ w=77"],
	);
	r.renderCall!({}, T, renderCtx({ expanded: true }, state));
	const result = r.renderResult!(
		TEXT("ignored"),
		{ expanded: true, isPartial: false },
		T,
		renderCtx({ expanded: true }, state),
	);
	assert.deepEqual(
		result.render(80).map((l) => plain(l).trimEnd()),
		[" │", " │ out"],
	);
	assert.ok(result.render(80).every((l) => l.startsWith(` ${BAR}`)));
});

test("renderer: expanded with no base renderer, a title with its arguments and the raw text stand in", () => {
	const r = builtinRenderers("read", undefined, hooks);
	const args = { path: "x.ts" };
	assert.deepEqual(
		r.renderCall!(args, T, renderCtx({ args, expanded: true }))
			.render(80)
			.map((l) => plain(l).trimEnd()),
		[" │ read", " │   path: x.ts"],
	);
	assert.deepEqual(
		r.renderResult!(TEXT("x\ny"), { expanded: true, isPartial: false }, T, renderCtx({ expanded: true }))
			.render(80)
			.map((l) => plain(l).trimEnd()),
		[" │ x", " │ y"],
	);
});

test("renderer: the rail hands mouse events to pi's component, shifted past the rail", () => {
	const seen: number[] = [];
	const inner: Component = { render: () => ["x"], invalidate() {}, handleMouse: (e) => void seen.push(e.x) };
	const r = builtinRenderers("read", { renderCall: () => inner }, hooks);
	r.renderCall!({}, T, renderCtx({ expanded: true })).handleMouse?.({ x: 9, y: 0 } as TuiMouseEvent);
	assert.deepEqual(seen, [6]);
});

test("renderer: every collapsed render tells the controller how to redraw the row", () => {
	const seen: [string, () => void][] = [];
	const invalidate = () => {};
	const r = builtinRenderers("read", undefined, {
		icons: () => "nerd",
		rowRendered: (id, fn) => void seen.push([id, fn]),
	});
	r.renderCall!({}, T, renderCtx({ toolCallId: "c9", invalidate }));
	assert.deepEqual(seen, [["c9", invalidate]]);
});

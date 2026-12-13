import assert from "node:assert/strict";
import { test } from "node:test";
import type { KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type EditorTheme, type TUI, visibleWidth } from "@earendil-works/pi-tui";
import { EnhanceEditor, newEnhanceFrame } from "../../src/enhance/editor.ts";
import { statusRule } from "../../src/text.ts";
import { paint, plain } from "../support/theme.ts";

const STATUS = "⠋ Enhancing prompt… 1.2s (Alt+E to cancel)";

/** pi's editor with nothing of the app around it: a frame colour, a terminal size and no key that matches. */
function editor(frame = newEnhanceFrame()): EnhanceEditor {
	const tui = { terminal: { rows: 30, columns: 100 }, requestRender: () => {} } as unknown as TUI;
	const theme = { borderColor: (text: string) => text, selectList: {} } as unknown as EditorTheme;
	const keybindings = { matches: () => false } as unknown as KeybindingsManager;
	return new EnhanceEditor(tui, theme, keybindings, frame);
}

test("editor: it is a CustomEditor that keeps pi's status in the top border, which is how pi tells an editor it may embed", () => {
	const e = editor();
	assert.equal(e.embedWorkingStatus, true);
	assert.equal(typeof e.setWorkingStatusIndicator, "function");
	assert.ok(e.actionHandlers instanceof Map);
});

test("editor: with no request in flight both borders are pi's own", () => {
	const e = editor();
	const lines = e.render(60).map(plain);
	assert.equal(lines[0], "─".repeat(60));
	assert.equal(lines.at(-1), "─".repeat(60));
});

test("editor: a request in flight takes the top border in the frame's colour and leaves the bottom one to pi", () => {
	const frame = newEnhanceFrame();
	const e = editor(frame);
	// The colour pi copies over from its default editor when it builds a replacement.
	e.borderColor = (text) => paint("thinkingHigh", text);
	frame.line = STATUS;
	const lines = e.render(100);
	assert.equal(lines[0], paint("thinkingHigh", statusRule(100, STATUS, String)));
	assert.equal(lines.at(-1), paint("thinkingHigh", "─".repeat(100)));
});

test("editor: while pi shows its own status in the top border, the request takes the bottom one instead", () => {
	const frame = newEnhanceFrame();
	const e = editor(frame);
	// What pi hands an embedding editor: a loader whose text pi lays into the top border itself.
	e.setWorkingStatusIndicator({
		kind: "working",
		renderInBorder: () => "⠋ Working (esc to interrupt)",
		renderSpinnerInBorder: () => "⠋",
	} as unknown as Parameters<EnhanceEditor["setWorkingStatusIndicator"]>[0]);
	frame.line = STATUS;
	const lines = e.render(100).map(plain);
	assert.match(lines[0]!, /^── ⠋ Working \(esc to interrupt\) ─+$/);
	assert.equal(lines.at(-1), statusRule(100, STATUS, String));
	// pi letting go of its status moves the request back up.
	e.setWorkingStatusIndicator(undefined);
	assert.equal(plain(e.render(100)[0]!), statusRule(100, STATUS, String));
});

test("editor: clearing the line hands both borders back", () => {
	const frame = newEnhanceFrame();
	const e = editor(frame);
	e.setWorkingStatusIndicator({
		kind: "working",
		renderInBorder: () => "⠋ Working",
		renderSpinnerInBorder: () => "⠋",
	} as unknown as Parameters<EnhanceEditor["setWorkingStatusIndicator"]>[0]);
	frame.line = STATUS;
	frame.line = undefined;
	const lines = e.render(100).map(plain);
	assert.match(lines[0]!, /^── ⠋ Working ─+$/);
	assert.equal(lines.at(-1), "─".repeat(100));
});

test("editor: a narrow terminal keeps the rule edge to edge instead of throwing", () => {
	const frame = newEnhanceFrame();
	const e = editor(frame);
	frame.line = STATUS;
	for (const width of [0, 1, 7, 12, 46, 47]) {
		const line = plain(e.render(width)[0]!);
		assert.ok(visibleWidth(line) <= width, `${width}: ${line}`);
	}
	assert.equal(plain(e.render(47)[0]!), statusRule(47, STATUS, String));
});

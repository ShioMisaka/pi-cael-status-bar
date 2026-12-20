import assert from "node:assert/strict";
import { test } from "node:test";
import { backgroundAnsi, rgbColor, visibleWidth } from "@earendil-works/pi-tui";
import { renderRows, type ThinkingLevel } from "../src/core/index.ts";
import { row1 } from "../src/rows/row1.ts";
import { DEFAULTS } from "../src/status-bar/index.ts";
import { blocksOf, coveredCells } from "./support/cells.ts";
import { PLAIN, row1In, row1Segs, w1 } from "./support/fixtures.ts";
import { realTheme } from "./support/realTheme.ts";
import { ARROW, CTX, DIR, GIT, MODEL, plain } from "./support/theme.ts";

test("integration: under pi's real themes every cell of row 1's blocks carries its background, and the row fits and closes cleanly", async () => {
	for (const [name, mode] of [
		["dark", "truecolor"],
		["light", "truecolor"],
		["dark", "256color"],
	] as const) {
		const theme = await realTheme(name, mode);
		const note = `${name}/${mode}`;
		const key = (hex: number): string =>
			backgroundAnsi(rgbColor((hex >> 16) & 0xff, (hex >> 8) & 0xff, hex & 0xff), mode).slice("\x1b[48;".length, -1);
		for (const d of [{ ...row1In, thinking: "max" as ThinkingLevel, top: true }, row1In, { ...row1In, pct: null }]) {
			const line = renderRows([row1(d, DEFAULTS, theme)], 160)[0]!;
			const ctx = d.pct === null ? "────────── ?" : "█░░░░░░░░░ 13.8%";
			const blocks = blocksOf(coveredCells(line, note));
			assert.deepEqual(
				blocks.map((b) => b.text),
				[` ${MODEL}  GLM-5.4(${d.thinking}) `, ` ${CTX} ${ctx} `, ` ${DIR} .pi `, ` ${GIT} main `],
				note,
			);
			assert.equal(
				blocks[0]!.bg,
				key(name === "dark" ? 0x283447 : 0xd0d8e5),
				`${note}: the identity block is the fixed slate`,
			);
			assert.equal(
				visibleWidth(line),
				w1(...row1Segs(d, PLAIN, theme)) + 2 * 4 + 1,
				`${note}: text + padding + separators`,
			);
			assert.ok(line.endsWith(`${ARROW}\x1b[39m\x1b[0m`), `${note}: closed by a separator, then everything reset`);
			assert.equal(line.indexOf("\x1b[0m"), line.length - 4, `${note}: no full reset inside the row`);
		}
		// Narrow terminals shed blocks in drop order; only when the sticky model block alone is too wide does the row truncate.
		const top = { ...row1In, thinking: "max" as ThinkingLevel, top: true };
		const at = (width: number) => renderRows([row1(top, DEFAULTS, theme)], width)[0]!;
		assert.equal(plain(at(30)), ` ${MODEL}  GLM-5.4(max) ${ARROW} ${CTX} 14% ${ARROW}`, note);
		assert.equal(blocksOf(coveredCells(at(30), `${note} at 30 columns`)).length, 2);
		const tiny = at(12);
		assert.ok(visibleWidth(tiny) <= 12 && plain(tiny).includes("…"), note);
	}
});

import type { Config } from "../config.ts";
import { glyph, NF } from "../text.ts";

// Prism only redraws the tools whose arguments and results it fully understands — pi's own eight. Everything else,
// MCP servers and shell wrappers included, keeps pi's own rendering untouched, so this table is the gate the whole
// display subsystem rests on: a name that is not built in never reaches a compact row.

/** The tool names pi ships with, in the order the compact rows list them. */
export const BUILT_INS = ["read", "bash", "powershell", "edit", "write", "grep", "find", "ls"] as const;

export type Builtin = (typeof BUILT_INS)[number];

/** A read only shows the model something that already exists, a write changes files, a command runs code. */
export type Family = "read" | "write" | "command";

const FAMILIES = {
	read: "read",
	bash: "command",
	powershell: "command",
	edit: "write",
	write: "write",
	grep: "read",
	find: "read",
	ls: "read",
} satisfies Record<Builtin, Family>;

const TOOL_GLYPHS = {
	read: NF.faFileText,
	bash: NF.faTerminal,
	powershell: NF.faChevronRight,
	edit: NF.faPencilSquareO,
	write: NF.faFloppyO,
	grep: NF.faSearch,
	find: NF.faFolderOpenO,
	ls: NF.faFolderO,
} satisfies Record<Builtin, number>;

// pi-lens-ignore: pass-through-wrappers — the type-guard shape is the subsystem's contract, not a wrapper around a call.
export function isBuiltin(toolName: string): toolName is Builtin {
	return (BUILT_INS as readonly string[]).includes(toolName);
}

export function familyOf(tool: Builtin): Family {
	return FAMILIES[tool];
}

export function toolIcon(tool: Builtin, icons: Config["icons"]): string {
	// Under ascii icons there is no glyph: the colour of the tool name carries the family there.
	return icons === "ascii" ? "" : glyph(TOOL_GLYPHS[tool]);
}

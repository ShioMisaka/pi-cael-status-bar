import { sliceByColumn, visibleWidth } from "@earendil-works/pi-tui";

// ── Icons and formatters ─────────────────────────────────────────────────────

export type Icons = Record<
	"model" | "ctx" | "dir" | "git" | "tools" | "agents" | "run" | "up" | "toolCount" | "tok",
	string
>;

/**
 * Nerd Font v3 code points, by glyph name on https://www.nerdfonts.com/cheat-sheet. Icons are written as
 * code points, never as raw characters: private-use glyphs are blank in editors and on GitHub, which is
 * how the model icon once read as `fa-venus`.
 */
export const NF = {
	octCpu: 0xf4bc, // nf-oct-cpu
	mdDatabase: 0xf01bc, // nf-md-database
	mdFolder: 0xf024b, // nf-md-folder
	devGitBranch: 0xe725, // nf-dev-git_branch
	mdTools: 0xf1064, // nf-md-tools
	faUsers: 0xf0c0, // nf-fa-users
	mdPulse: 0xf0430, // nf-md-pulse
	mdClock: 0xf0954, // nf-md-clock
	mdSigma: 0xf04a0, // nf-md-sigma
	faFileText: 0xf15c, // nf-fa-file_text
	faSearch: 0xf002, // nf-fa-search
	faFolderOpenO: 0xf115, // nf-fa-folder_open_o
	faFolderO: 0xf114, // nf-fa-folder_o
	faPencilSquareO: 0xf044, // nf-fa-pencil_square_o
	faFloppyO: 0xf0c7, // nf-fa-floppy_o
	codTerminalBash: 0xebca, // nf-cod-terminal_bash
	faChevronRight: 0xf054, // nf-fa-chevron_right
	powerline: 0xe0b0, // nf-pl-left_hard_divider: the block separator
	powerlineLeft: 0xe0b2, // nf-pl-right_hard_divider: a block's left cap
} as const;
export const glyph = (cp: number): string => String.fromCodePoint(cp);

/** Nerd Font glyphs and their plain-ASCII stand-ins. Empty string = no icon. */
export const ICONS = {
	nerd: {
		model: glyph(NF.octCpu),
		ctx: glyph(NF.mdDatabase),
		dir: glyph(NF.mdFolder),
		git: glyph(NF.devGitBranch),
		tools: glyph(NF.mdTools),
		agents: glyph(NF.faUsers),
		run: glyph(NF.mdPulse),
		up: glyph(NF.mdClock),
		toolCount: glyph(NF.mdTools),
		tok: glyph(NF.mdSigma),
	},
	ascii: {
		model: "",
		ctx: "ctx",
		dir: "",
		git: "git:",
		tools: "",
		agents: "",
		run: "",
		up: "up",
		toolCount: "tools",
		tok: "tok",
	},
} satisfies Record<"nerd" | "ascii", Icons>;

const BAR_CHARS = { nerd: ["█", "░"], ascii: ["#", "-"] } satisfies Record<"nerd" | "ascii", readonly [string, string]>;

/** `4.2s` under 10s, then `42s`, `3m 24s`, `2h 32m`, `1d 3h`. */
export function fmtDuration(ms: number): string {
	const total = Math.max(0, Math.floor(ms / 1000));
	if (total < 10) return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
	if (total < 60) return `${total}s`;
	const m = Math.floor(total / 60);
	if (m < 60) return `${m}m ${total % 60}s`;
	const h = Math.floor(m / 60);
	if (h < 24) return `${h}h ${m % 60}m`;
	return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Same buckets as pi's built-in footer: `999`, `1.2k`, `46k`, `3.9M`, `12M`. */
export function fmtTokens(n: number): string {
	if (n < 1000) return String(n);
	if (n < 10_000) return `${(n / 1000).toFixed(1)}k`;
	if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
	if (n < 10_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
	return `${Math.round(n / 1_000_000)}M`;
}

/** A `frac`-filled bar of `width` cells. Any non-zero fill shows at least one cell. */
export function bar(frac: number, width: number, icons: "nerd" | "ascii"): string {
	const [on, off] = BAR_CHARS[icons];
	const clamped = Math.max(0, Math.min(1, frac));
	const filled = clamped > 0 ? Math.min(width, Math.max(1, Math.round(clamped * width))) : 0;
	return on.repeat(filled) + off.repeat(width - filled);
}

/** Names come from tool authors (MCP servers included) and model definitions: strip control and format characters (bidi overrides, zero-width) so one cannot break the single-line layout. */
export const cleanName = (name: string): string => name.replace(/\p{Cc}|\p{Cf}/gu, "");

/**
 * A status set into a rule the way pi sets its working status into the editor's top border
 * (`CustomEditorComponent.renderTopBorder`): `── `, the status, a space, then `─` out to the right edge, so four
 * columns go to the lead-in and the gap. A terminal too narrow for the whole status cuts the message and keeps the
 * rule; under eight columns there is no room for both, so only the rule is drawn.
 */
export function statusRule(width: number, status: string, paint: (text: string) => string): string {
	// `sliceByColumn`, not `truncateToWidth`: the latter ends a cut with a reset, which would drop the tail of the
	// rule out of the paint. Strict, so a wide character never spills past the budget.
	const text =
		width >= visibleWidth(status) + 5 ? status : width >= 8 ? sliceByColumn(status, 0, width - 5, true) : "";
	if (text === "") return paint("─".repeat(Math.max(0, width)));
	return paint(`── ${text} ${"─".repeat(width - visibleWidth(text) - 4)}`);
}

import { isAbsolute, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { ThemeAppearance } from "@earendil-works/pi-coding-agent";
import { type Color, hyperlink, rgbColor } from "@earendil-works/pi-tui";
import type { Brush } from "../theme.ts";
import type { Builtin, Family } from "./classify.ts";

// The compact rows re-implement the slivers of pi's own renderers that name a call's arguments and count a result,
// because this package never imports pi's values. pi's rules are the source of truth, applied to the `unknown` pi
// hands the renderer: a result shape from an older session or another tool reads as empty instead of throwing.

/** How the row paints its pieces: the theme's brushes plus where the session runs, so paths can be shortened. */
export interface Look {
	brush: Brush;
	appearance: ThemeAppearance;
	hyperlinks: boolean;
	cwd: string;
	home: string;
}

/** Writes change files, a family colour of their own: a fixed warm orange per appearance, not a theme token. */
// pi-lens-ignore: no-known-value-widening — the Record annotation is the exported contract: a colour for every appearance, not a narrower literal.
export const WRITE_COLOR: Record<ThemeAppearance, Color> = {
	dark: rgbColor(0xf0, 0xa3, 0x5e),
	light: rgbColor(0xb4, 0x5f, 0x2d),
};

/** Reads take the link colour, commands the terminal colour, writes the fixed warm colour. */
export function familyColor(family: Family, look: Look): (text: string) => string {
	if (family === "write") return (text) => look.brush.color(WRITE_COLOR[look.appearance], text);
	return (text) => look.brush.fg(family === "read" ? "mdLink" : "bashMode", text);
}

const INVALID_ARG = "[invalid arg]";

/** pi's `shortenHomePath`, over the look's home instead of the process's, so tests can pin the directory. */
const shortenHome = (absolute: string, home: string): string => {
	const fromHome = relative(home, absolute);
	if (fromHome === "") return "~";
	if (fromHome.startsWith("..") || isAbsolute(fromHome)) return absolute;
	return `~/${fromHome}`;
};

export function pathText(raw: unknown, look: Look, empty = "..."): string {
	// While the arguments stream there is no path yet, and an empty string means the model gave none; anything else
	// non-string is a malformed call, which pi marks in the error colour.
	if (raw === undefined || raw === null || raw === "") return look.brush.fg("toolOutput", empty);
	if (typeof raw !== "string") return look.brush.fg("error", INVALID_ARG);
	const absolute = resolve(look.cwd, raw);
	const fromCwd = relative(look.cwd, absolute);
	const insideCwd = fromCwd !== "" && !fromCwd.startsWith("..") && !isAbsolute(fromCwd);
	const painted = look.brush.fg("accent", insideCwd ? fromCwd : shortenHome(absolute, look.home));
	// The link always points at the absolute path, even when the visible label is shortened.
	return look.hyperlinks ? hyperlink(painted, pathToFileURL(absolute).href) : painted;
}

const parseLineNumber = (value: unknown): number | undefined => {
	if (typeof value === "string" && value.trim() !== "") value = Number(value);
	return typeof value === "number" && Number.isFinite(value) ? value : undefined;
};

/** pi's `formatReadLineRange`: `:start` or `:start-end`, the limit being a count, and omitted arguments arriving as null. */
export function lineRange(offset: unknown, limit: unknown): string {
	if (offset == null && limit == null) return "";
	const start = offset == null ? 1 : parseLineNumber(offset);
	if (start === undefined) return "";
	if (limit == null) return `:${start}`;
	const count = parseLineNumber(limit);
	if (count === undefined) return "";
	const end = start + count - 1;
	return `:${start}${end ? `-${end}` : ""}`;
}

/** Arguments that are not a plain object — still streaming, a string, an array — read as empty. */
const argsOf = (args: unknown): Record<string, unknown> =>
	typeof args === "object" && args !== null && !Array.isArray(args) ? (args as Record<string, unknown>) : {};

const shellSummary = (a: Record<string, unknown>, look: Look): string => {
	const command = typeof a.command === "string" ? a.command : "";
	const lines = command.split("\n");
	const parts = [look.brush.bold(look.brush.fg("toolTitle", lines[0] ?? ""))];
	// The ⋯ stands in for the rest of a multi-line command, and pi shows a set timeout after it.
	if (lines.length > 1) parts.push(` ${look.brush.fg("dim", "⋯")}`);
	if (a.timeout != null) parts.push(` ${look.brush.fg("muted", `(timeout ${String(a.timeout)}s)`)}`);
	return parts.join("");
};

const grepSummary = (a: Record<string, unknown>, look: Look): string => {
	const pattern = typeof a.pattern === "string" ? a.pattern : "";
	const glob = typeof a.glob === "string" && a.glob !== "" ? a.glob : "";
	let text =
		look.brush.fg("accent", `/${pattern}/`) + look.brush.fg("toolOutput", " in ") + pathText(a.path, look, ".");
	if (glob) text += look.brush.fg("toolOutput", ` (${glob})`);
	if (a.limit != null) text += look.brush.fg("toolOutput", ` limit ${String(a.limit)}`);
	return text;
};

const searchSummary = (tool: "find" | "ls", a: Record<string, unknown>, look: Look): string => {
	const head =
		tool === "find"
			? look.brush.fg("accent", typeof a.pattern === "string" ? a.pattern : "") +
				look.brush.fg("toolOutput", " in ") +
				pathText(a.path, look, ".")
			: pathText(a.path, look, ".");
	return head + (a.limit != null ? look.brush.fg("toolOutput", ` (limit ${String(a.limit)})`) : "");
};

/** The one-line argument summary of a call: pi's collapsed header, with paths shortened so the row fits. */
export function callSummary(tool: Builtin, args: unknown, look: Look): string {
	const a = argsOf(args);
	switch (tool) {
		case "bash":
		case "powershell":
			return shellSummary(a, look);
		case "read": {
			const range = lineRange(a.offset, a.limit);
			return pathText(a.file_path ?? a.path, look) + (range ? look.brush.fg("warning", range) : "");
		}
		case "edit":
			return pathText(a.file_path ?? a.path, look);
		case "write":
			// pi's write schema names the parameter `path` (read and edit name it `file_path`), and pi's renderer
			// accepts either, so the summary reads both too.
			return pathText(a.file_path ?? a.path, look);
		case "grep":
			return grepSummary(a, look);
		case "find":
		case "ls":
			return searchSummary(tool, a, look);
		default: {
			// The switch is exhaustive over Builtin; this arm only keeps that check alive when a tool is added.
			const _exhaustive: never = tool;
			void _exhaustive;
			return "";
		}
	}
}

/** The slice of pi's tool result the rows read: its text blocks plus the tool's own details bag. */
export interface ResultLike {
	content: readonly { type: string; text?: string }[];
	details?: unknown;
}

/** The joined text of the result's text blocks; any other shape — no content, non-array, garbage blocks — reads as empty. */
const textOf = (result: ResultLike | undefined): string => {
	const content = result?.content;
	if (!Array.isArray(content)) return "";
	let text = "";
	for (const block of content) {
		if (typeof block === "object" && block !== null && block.type === "text" && typeof block.text === "string") {
			text = text === "" ? block.text : `${text}\n${block.text}`;
		}
	}
	return text;
};

const hasImage = (result: ResultLike | undefined): boolean => {
	const content = result?.content;
	return (
		Array.isArray(content) &&
		content.some((block) => typeof block === "object" && block !== null && block.type === "image")
	);
};

/** pi appends its truncation and limit notices as a final paragraph opening with `\n\n[`, so the counts must stop there. */
const cutNotice = (text: string): string => {
	const at = text.lastIndexOf("\n\n[");
	return at === -1 ? text : text.slice(0, at);
};

/** pi's own line count (`splitLinesForCounting`, truncate.js): empty content is 0 lines, and a trailing newline
 * ends the last line rather than opening an empty one, so a file ending in a newline is not one line too many. */
const countLines = (text: string): number => {
	if (text === "") return 0;
	const lines = text.split("\n");
	if (text.endsWith("\n")) lines.pop();
	return lines.length;
};

const truncatedWarning = (tool: Builtin, details: Record<string, unknown>, look: Look): string[] => {
	const truncation = argsOf(details.truncation);
	// A shell tool also cuts by saving the full output to a file — or trying to; both mean the row shows a cut.
	const shell = tool === "bash" || tool === "powershell";
	const cut =
		Boolean(truncation.truncated) ||
		(shell && (details.fullOutputPath !== undefined || details.fullOutputError !== undefined));
	return cut ? [look.brush.fg("warning", "⚠ truncated")] : [];
};

const shellMetrics = (
	tool: "bash" | "powershell",
	text: string,
	isError: boolean,
	details: Record<string, unknown>,
	look: Look,
): string[] => {
	const metrics: string[] = [];
	if (isError) {
		// pi appends its status sentence after the command's output, so a log line of the command's own can say `exit code N`
		// first; the code comes from the sentence pi appended last, and from no earlier line, matching errorNote's skip.
		let code: string | undefined;
		for (const line of text.split("\n")) {
			const match = EXIT_CODE_SENTENCE.exec(line.trim());
			if (match) code = match[1];
		}
		if (code !== undefined) metrics.push(look.brush.fg("error", `exit ${code}`));
	} else if (text !== "") {
		// pi appends its truncation notice as a final paragraph, so the count stops there, over the shown output only.
		metrics.push(look.brush.fg("dim", `${countLines(cutNotice(text))} lines`));
	}
	metrics.push(...truncatedWarning(tool, details, look));
	return metrics;
};

const editMetrics = (details: Record<string, unknown>, look: Look): string[] => {
	const diff = typeof details.diff === "string" ? details.diff : "";
	if (diff === "") return [];
	let added = 0;
	let removed = 0;
	for (const line of diff.split("\n")) {
		if (/^\+\d+ /.test(line)) added++;
		if (/^-\d+ /.test(line)) removed++;
	}
	return [look.brush.fg("success", `+${added}`), look.brush.fg("error", `−${removed}`)];
};

/** pi says so in prose when a search comes up empty; those sentences count as zero, not as a line of output. */
const noResultSentence = (tool: "grep" | "find" | "ls"): string | undefined =>
	tool === "grep" ? "No matches found" : tool === "find" ? "No files found matching pattern" : undefined;

const COUNTED = {
	grep: { noun: "matches", limit: "matchLimitReached" },
	find: { noun: "results", limit: "resultLimitReached" },
	ls: { noun: "entries", limit: "entryLimitReached" },
} as const;

const countMetrics = (
	tool: "grep" | "find" | "ls",
	text: string,
	details: Record<string, unknown>,
	look: Look,
): string[] => {
	const body = cutNotice(text);
	if (body.trim() === "") return [];
	const { noun, limit } = COUNTED[tool];
	const count = body.trim() === noResultSentence(tool) ? 0 : countLines(body);
	const plus = details[limit] ? "+" : "";
	return [look.brush.fg("dim", `${count}${plus} ${noun}`)];
};

export function metricsOf(
	tool: Builtin,
	args: unknown,
	result: ResultLike | undefined,
	isError: boolean,
	look: Look,
): string[] {
	const a = argsOf(args);
	const details = argsOf(result?.details);
	if (tool === "bash" || tool === "powershell") return shellMetrics(tool, textOf(result), isError, details, look);
	// A failed read, write, edit, grep, find or ls has nothing to count: its text is the error message.
	if (isError) return [];
	let metrics: string[] = [];
	switch (tool) {
		case "read": {
			const text = textOf(result);
			// A screenshot the terminal cannot show still deserves a marker where the line count would be.
			metrics =
				text === ""
					? hasImage(result)
						? [look.brush.fg("dim", "image")]
						: []
					: [look.brush.fg("dim", `${countLines(cutNotice(text))} lines`)];
			break;
		}
		case "write": {
			const content = typeof a.content === "string" ? a.content : "";
			metrics = content === "" ? [] : [look.brush.fg("dim", `${countLines(content)} lines`)];
			break;
		}
		case "edit":
			metrics = editMetrics(details, look);
			break;
		case "grep":
		case "find":
		case "ls":
			metrics = countMetrics(tool, textOf(result), details, look);
			break;
		default: {
			// The switch is exhaustive over Builtin; this arm only keeps that check alive when a tool is added.
			const _exhaustive: never = tool;
			void _exhaustive;
		}
	}
	metrics.push(...truncatedWarning(tool, details, look));
	return metrics;
}

/** pi's closing sentence for a failed command's exit code (bash.js appends `Command exited with code N`, never
 * npm's own wording); the capture is what `shellMetrics` reads the code from, so reader and skip set cannot drift. */
const EXIT_CODE_SENTENCE = /^Command exited with code (\d+)$/;

/** Exactly pi's three status sentences for a failed command (bash.js): they say why the *tool* failed, not what it
 * failed on, so an error note skips them. The timed-out one matches as a prefix, because pi may continue that line
 * with the shell's later exit code. `Command aborted` is deliberately absent — see errorNote. */
const STATUS_SENTENCES = [EXIT_CODE_SENTENCE, /^Command terminated without an exit code$/, /^Command timed out after /];

/** The one-line error note: the first line of the error text that says something, in the error colour. */
export function errorNote(tool: Builtin, result: ResultLike | undefined, look: Look): string {
	const shell = tool === "bash" || tool === "powershell";
	const lines = textOf(result)
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "");
	const first = lines.find((line) => !shell || !STATUS_SENTENCES.some((pattern) => pattern.test(line)));
	if (first !== undefined) return look.brush.fg("error", first);
	if (lines.length === 0) return "";
	// Nothing but status sentences: the note is the first of them — except the exit-code sentence alone, whose
	// `exit N` metric already says it, so that row stays note-less. `Command aborted` is no status sentence: an
	// aborted command has no exit code, so this note is where the row says what happened.
	if (lines.length === 1 && EXIT_CODE_SENTENCE.test(lines[0]!)) return "";
	return look.brush.fg("error", lines[0]!);
}

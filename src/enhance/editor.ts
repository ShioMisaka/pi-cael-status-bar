import { CustomEditor, type ExtensionContext, type KeybindingsManager } from "@earendil-works/pi-coding-agent";
import { type EditorTheme, stripTerminalSequences, type TUI } from "@earendil-works/pi-tui";
import { statusRule } from "../text.ts";

/** pi's editor factory; the package index does not re-export the type, so it is read off the UI context instead. */
export type EditorFactory = NonNullable<ReturnType<ExtensionContext["ui"]["getEditorComponent"]>>;

/** What the enhancement flow wants the editor's frame to show. The flow writes it; the editor reads it on every render. */
export interface EnhanceFrame {
	/** The status line while a request is in flight; `undefined` leaves both borders to pi. */
	line: string | undefined;
}

export const newEnhanceFrame = (): EnhanceFrame => ({ line: undefined });

/**
 * pi's editor with one addition: while a prompt enhancement is in flight, its status is laid into the frame the way
 * pi lays its own working status there. This is the class pi builds its default editor from, so pi copies its padding,
 * autocomplete and handlers onto it and goes on embedding its own status.
 */
export class EnhanceEditor extends CustomEditor {
	readonly frame: EnhanceFrame;

	constructor(tui: TUI, theme: EditorTheme, keybindings: KeybindingsManager, frame: EnhanceFrame) {
		// Without `embedWorkingStatus` pi mounts a separate loader row above the editor instead of using the border.
		super(tui, theme, keybindings, { embedWorkingStatus: true });
		this.frame = frame;
	}

	protected override renderTopBorder(width: number, hiddenLineCount: number): string {
		// pi's own status keeps the top border whenever it is shown; the enhancement takes the bottom one then.
		if (this.frame.line === undefined || this.topBorderTaken(width))
			return super.renderTopBorder(width, hiddenLineCount);
		return statusRule(width, this.frame.line, (text) => this.borderColor(text));
	}

	protected override renderBottomBorder(width: number, hiddenLineCount: number): string {
		if (this.frame.line === undefined || !this.topBorderTaken(width))
			return super.renderBottomBorder(width, hiddenLineCount);
		return statusRule(width, this.frame.line, (text) => this.borderColor(text));
	}

	/**
	 * Whether pi is showing a status in the top border. Its indicator is private to pi's class, so this goes by what
	 * the border renders: pi's bare rule is a row of `─`, and no scroll label is ever passed in here.
	 */
	private topBorderTaken(width: number): boolean {
		return stripTerminalSequences(super.renderTopBorder(width, 0)) !== "─".repeat(Math.max(0, width));
	}
}

/**
 * The editor pi builds while enhancement is on. One per installation: pi calls the factory when it installs the
 * editor, and the tui it hands over is what a progress tick asks for a repaint.
 */
export function enhanceEditor(frame: EnhanceFrame): { factory: EditorFactory; repaint(): void } {
	let tui: TUI | undefined;
	return {
		factory: (tui_, theme, keybindings) => {
			tui = tui_;
			return new EnhanceEditor(tui_, theme, keybindings, frame);
		},
		repaint: () => tui?.requestRender(),
	};
}

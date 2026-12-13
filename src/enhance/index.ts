// Public facade for the enhancement subsystem — everything outside `src/enhance/` imports from here only.

import { readFileSync } from "node:fs";
import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { EnhanceIO } from "./controller.ts";

export type { BranchEntryLike } from "./context.ts";
export {
	createEnhance,
	type EnhanceController,
	type EnhanceControllerDeps,
	type EnhanceIO,
	type EnhanceModel,
} from "./controller.ts";
export { type EditorFactory, EnhanceEditor } from "./editor.ts";
export type { EnhanceReply } from "./flow.ts";
export { CONTEXT_RULES, SYSTEM_PROMPT } from "./prompt.ts";

type StreamSimple = ExtensionContext["modelRegistry"]["streamSimple"];

export const SYSTEM_ENHANCE_IO: EnhanceIO = {
	stream: async (ctx, model, systemPrompt, userText, options) => {
		const streamOptions: Parameters<StreamSimple>[2] = { signal: options.signal };
		// The key must be absent, not merely undefined, because some providers reject the reasoning option outright;
		// pi's own runtime likewise drops the "off" level before calling streamSimple, so no reasoning means no option.
		if (options.reasoning !== undefined && options.reasoning !== "off") streamOptions.reasoning = options.reasoning;
		const reply = await ctx.modelRegistry
			.streamSimple(
				// SAFETY: the caller passes a model obtained from this same registry (ctx.model or a registry match), so the
				// catalog fields pi's Model type requires are populated at runtime and the request reads only what EnhanceModel declares.
				model as unknown as Parameters<StreamSimple>[0],
				{
					systemPrompt,
					messages: [{ role: "user", content: [{ type: "text", text: userText }], timestamp: Date.now() }],
				},
				streamOptions,
			)
			.result();
		// Map only the fields the flow consumes, so pi's message shape cannot leak past this boundary.
		return { stopReason: reply.stopReason, content: reply.content };
	},
	readPromptFile: (path) => {
		// No `~` expansion: the path comes from settings verbatim, and a missing file, a directory or a
		// read error all mean "no custom prompt", never a crashed flow.
		try {
			return readFileSync(path, "utf8");
		} catch {
			return undefined;
		}
	},
};

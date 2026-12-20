import { type Localized, localized } from "../core/index.ts";

/**
 * Every toast the status bar itself can raise, each in both panel languages: the startup migration
 * notice, the feedback of `/cael:status-bar`'s subcommands, and the one line a refused write explains
 * itself with. Text the bar draws inside pi's own UI stays English, as it always has.
 */
export const msgStatusBar = {
	legacyNotice: localized(
		'Legacy settings under "piPrism" are in effect. Run /cael:status-bar migrate.',
		'"piPrism" 下的旧设置仍在生效。运行 /cael:status-bar migrate。',
	),
	saved: (on: boolean): Localized =>
		on
			? localized("Saved: the status bar is on.", "已保存：状态栏已开启。")
			: localized("Saved: the status bar is off.", "已保存：状态栏已关闭。"),
	overridden: (on: boolean, path: string): Localized =>
		on
			? localized(
					`Saved, but ${path} overrides it: the status bar stays off.`,
					`已保存，但 ${path} 覆盖了它：状态栏仍为关闭。`,
				)
			: localized(
					`Saved, but ${path} overrides it: the status bar stays on.`,
					`已保存，但 ${path} 覆盖了它：状态栏仍为开启。`,
				),
	reloaded: localized("Settings reloaded.", "设置已重新读取。"),
	migrated: (count: number, path: string): Localized =>
		count === 1
			? localized(`Migrated 1 setting in ${path}.`, `在 ${path} 迁移了 1 项设置。`)
			: localized(`Migrated ${count} settings in ${path}.`, `在 ${path} 迁移了 ${count} 项设置。`),
	nothingToMigrate: localized("Nothing to migrate.", "没有需要迁移的设置。"),
	writeFailed: (path: string, reason: string): Localized =>
		localized(
			`Could not write ${path} (${reason}); nothing was changed.`,
			`无法写入 ${path}（${reason}）；没有改动。`,
		),
	usage: localized(
		"Usage: /cael:status-bar [on | off | reload | migrate]",
		"用法：/cael:status-bar [on | off | reload | migrate]",
	),
	terminalOnly: localized("The status bar card needs terminal mode.", "状态栏卡片需要终端模式。"),
};

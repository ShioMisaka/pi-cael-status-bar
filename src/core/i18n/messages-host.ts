import { type Localized, localized, pickText } from "./lang.ts";

/** Every host-level notice Cael can raise, each in both panel languages with the offending values embedded. */
export const msgHost = {
	needsPi: (minimum: string, running: string): Localized =>
		localized(
			`Cael needs pi ${minimum} or newer; this is ${running}. Nothing was registered.`,
			`Cael 需要 pi ${minimum} 或更高版本；当前是 ${running}。没有注册任何功能。`,
		),
	failedToStart: (title: Localized, reason: string): Localized =>
		// The title is picked per slot, so the message reads in one language whichever slot is shown.
		localized(
			`${pickText(title, "en")} failed to start (${reason}). Open /cael to turn it off.`,
			`${pickText(title, "zh")}启动失败（${reason}）。打开 /cael 将其关闭。`,
		),
	stoppedWorking: (title: Localized, reason: string): Localized =>
		// The runtime was on and a hook threw; the same per-slot pick keeps both languages self-contained.
		localized(
			`${pickText(title, "en")} stopped working (${reason}). Open /cael to turn it off and on again.`,
			`${pickText(title, "zh")}运行出错（${reason}）。打开 /cael 关闭再打开。`,
		),
};

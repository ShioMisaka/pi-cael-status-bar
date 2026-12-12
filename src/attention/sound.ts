// Cross-platform WAV playback: Windows PowerShell MediaPlayer, macOS afplay, and Linux/WSL paplay
// (falling back to pw-play when paplay is absent). Any failure degrades to a single terminal BEL.

import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import type { SoundKind } from "./decision.ts";
import { ensureSoundFile } from "./synth.ts";

/** Standard terminal bell byte, used as a best-effort fallback when audio playback fails. */
export const BEL = "\x07";

/**
 * paplay request buffer in milliseconds. Its ~1 s default lets short chimes fill the buffer in one write,
 * which intermittently gets dropped during audio-sink suspend/resume races (observed returning in 20 ms on WSLg).
 * Setting 250 ms forces streaming and plays reliably.
 */
export const PAPLAY_LATENCY_MSEC = 250;

/** PulseAudio 100% volume scale (`PA_VOLUME_NORM`). */
export const PA_VOLUME_NORM = 65536;

/** Built-in Windows PowerShell always ships with PresentationCore, unlike `pwsh`. */
const WINDOWS_POWERSHELL = "System32\\WindowsPowerShell\\v1.0\\powershell.exe";

/** MediaPlayer opens asynchronously; wait briefly before calling Play(). */
const MEDIA_OPEN_WAIT_MS = 200;

/** Longest synthesized tone is 1.3 s; keep the player alive long enough to finish cleanly. */
const MEDIA_PLAY_WAIT_MS = 1500;

/** Default notification volume percentage when unspecified or invalid. */
export const DEFAULT_VOLUME = 100;

export interface ByteSink {
	write(data: string): boolean;
}

export interface PlayOptions {
	sink?: ByteSink;
	platform?: NodeJS.Platform;
	cacheDir?: string;
	spawnFn?: typeof spawn;
}

/** Clamps volume to an integer in 0–100; non-finite inputs fall back to DEFAULT_VOLUME. */
export function clampVolume(volume: number): number {
	if (!Number.isFinite(volume)) return DEFAULT_VOLUME;
	return Math.min(100, Math.max(0, Math.round(volume)));
}

/** Converts a 0–100 volume percentage to PulseAudio's `paplay --volume` scale (0–65536). */
export function paVolume(volume: number): number {
	return Math.round((clampVolume(volume) / 100) * PA_VOLUME_NORM);
}

/** Converts a 0–100 percentage to linear amplitude using PulseAudio's cubic loudness curve (`(v/100)^3`). */
export function cubicVolume(volume: number): number {
	return Number(((clampVolume(volume) / 100) ** 3).toFixed(6));
}

/** Builds the Windows PowerShell script that validates the WAV header and plays `file` via PresentationCore. */
export function mediaPlayerScript(file: string, volume: number): string {
	// Escape PowerShell double-quoted string metacharacters so special characters in paths stay literal.
	const escaped = file.replace(/[$`"]/g, "`$&");
	return [
		// MediaPlayer fails silently on unreadable/non-WAV files; validate the RIFF/WAVE header first so failures trigger BEL fallback.
		`$s = [System.IO.File]::OpenRead("${escaped}")`,
		"$b = New-Object byte[] 12",
		"$null = $s.Read($b, 0, 12)",
		"$s.Close()",
		'if ([System.Text.Encoding]::ASCII.GetString($b, 0, 4) -ne "RIFF" -or [System.Text.Encoding]::ASCII.GetString($b, 8, 4) -ne "WAVE") { exit 3 }',
		"Add-Type -AssemblyName PresentationCore",
		"$p = New-Object System.Windows.Media.MediaPlayer",
		`$p.Open([uri]"${escaped}")`,
		`$p.Volume = ${cubicVolume(volume)}`,
		`Start-Sleep -Milliseconds ${MEDIA_OPEN_WAIT_MS}`,
		"$p.Play()",
		`Start-Sleep -Milliseconds ${MEDIA_PLAY_WAIT_MS}`,
		"$p.Close()",
	].join("\n");
}

function spawnWindows(file: string, level: number, spawnFn: typeof spawn): ChildProcess {
	const script = Buffer.from(mediaPlayerScript(file, level), "utf16le").toString("base64");
	const powershell = `${process.env.SystemRoot ?? "C:\\Windows"}\\${WINDOWS_POWERSHELL}`;
	// Do not pass `detached: true` (without a console Windows PowerShell exits 0 immediately without running)
	// and do not pass `-WindowStyle Hidden` (exits with 0xFFFD0000 under a hidden console). `windowsHide` keeps the TUI clean.
	return spawnFn(powershell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", script], {
		stdio: "ignore",
		windowsHide: true,
	});
}

function spawnMac(file: string, level: number, spawnFn: typeof spawn): ChildProcess {
	return spawnFn("afplay", ["-v", String(cubicVolume(level)), file], { stdio: "ignore", detached: true });
}

function spawnPaplay(file: string, level: number, spawnFn: typeof spawn): ChildProcess {
	return spawnFn("paplay", [`--latency-msec=${PAPLAY_LATENCY_MSEC}`, `--volume=${paVolume(level)}`, file], {
		stdio: "ignore",
		detached: true,
	});
}

function spawnPwPlay(file: string, level: number, spawnFn: typeof spawn): ChildProcess {
	return spawnFn("pw-play", [`--volume=${cubicVolume(level)}`, file], { stdio: "ignore", detached: true });
}

function isEnoent(err: NodeJS.ErrnoException): boolean {
	return err.code === "ENOENT";
}

function wireChild(child: ChildProcess, onError: (err: NodeJS.ErrnoException) => void, onFail: () => void): void {
	child.on("error", onError);
	child.on("exit", (code: number | null) => {
		if (code !== 0) onFail();
	});
	child.on("spawn", () => child.unref());
}

/**
 * Plays a WAV file asynchronously without blocking the host. Volume 0 is silent (no process and no BEL).
 * On missing files, missing players, spawn failures or non-zero exits, writes a single BEL to `sink`. Never throws.
 */
export function playSoundFile(
	file: string,
	volume: number = DEFAULT_VOLUME,
	opts: Omit<PlayOptions, "cacheDir"> = {},
): void {
	const level = clampVolume(volume);
	if (level === 0) return;

	const sink = opts.sink ?? process.stdout;
	const platform = opts.platform ?? process.platform;
	const spawnFn = opts.spawnFn ?? spawn;

	let failed = false;
	const fail = () => {
		if (failed) return;
		failed = true;
		try {
			sink.write(BEL);
		} catch {
			// Notification sound is best-effort and must never break the host.
		}
	};

	if (!existsSync(file)) {
		fail();
		return;
	}

	try {
		if (platform === "win32") {
			wireChild(spawnWindows(file, level, spawnFn), fail, fail);
			return;
		}
		if (platform === "darwin") {
			wireChild(spawnMac(file, level, spawnFn), fail, fail);
			return;
		}
		// Linux / WSL / other Unix: try paplay first, falling back to pw-play only when paplay is absent.
		let triedFallback = false;
		const child = spawnPaplay(file, level, spawnFn);
		wireChild(
			child,
			(err) => {
				if (!triedFallback && isEnoent(err)) {
					triedFallback = true;
					try {
						wireChild(spawnPwPlay(file, level, spawnFn), fail, fail);
					} catch {
						fail();
					}
					return;
				}
				fail();
			},
			() => {
				if (!triedFallback) fail();
			},
		);
	} catch {
		fail();
	}
}

/** Synthesizes (or reuses cached) WAV for `kind` and plays it at `volume` (0–100). Never throws. */
export function playSound(kind: SoundKind, volume: number = DEFAULT_VOLUME, opts: PlayOptions = {}): void {
	const level = clampVolume(volume);
	if (level === 0) return;
	const file = ensureSoundFile(kind, opts.cacheDir);
	if (!file) {
		try {
			(opts.sink ?? process.stdout).write(BEL);
		} catch {
			// Best-effort fallback only.
		}
		return;
	}
	playSoundFile(file, level, opts);
}

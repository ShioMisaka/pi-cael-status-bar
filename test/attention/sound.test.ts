import assert from "node:assert/strict";
import type { ChildProcess, SpawnOptions } from "node:child_process";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
	BEL,
	clampVolume,
	cubicVolume,
	DEFAULT_VOLUME,
	mediaPlayerScript,
	PA_VOLUME_NORM,
	PAPLAY_LATENCY_MSEC,
	paVolume,
	playSound,
	playSoundFile,
} from "../../src/attention/sound.ts";

interface FakeChild extends EventEmitter {
	unreffed: boolean;
	unref(): void;
}

interface SpawnCall {
	command: string;
	args: readonly string[];
	options: SpawnOptions;
	child: FakeChild;
}

function makeFakeSpawner() {
	const calls: SpawnCall[] = [];
	const spawnFn = (command: string, args: readonly string[] = [], options: SpawnOptions = {}): ChildProcess => {
		const child = Object.assign(new EventEmitter(), {
			unreffed: false,
			unref() {
				this.unreffed = true;
			},
		}) as FakeChild;
		calls.push({ command, args, options, child });
		return child as unknown as ChildProcess;
	};
	return { calls, spawnFn: spawnFn as unknown as typeof import("node:child_process").spawn };
}

function makeSink() {
	const writes: string[] = [];
	return {
		writes,
		sink: {
			write: (data: string) => {
				writes.push(data);
				return true;
			},
		},
	};
}

function withTempWav(fn: (wav: string, dir: string) => void): void {
	const dir = mkdtempSync(join(tmpdir(), "pi-prism-sound-"));
	try {
		const wav = join(dir, "tone.wav");
		writeFileSync(wav, "RIFF");
		fn(wav, dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

test("sound: clampVolume, paVolume and cubicVolume handle boundaries and the cubic loudness curve", () => {
	assert.equal(clampVolume(-5), 0);
	assert.equal(clampVolume(150), 100);
	assert.equal(clampVolume(49.6), 50);
	assert.equal(clampVolume(Number.NaN), DEFAULT_VOLUME);
	assert.equal(clampVolume(Number.POSITIVE_INFINITY), DEFAULT_VOLUME);

	assert.equal(paVolume(0), 0);
	assert.equal(paVolume(50), Math.round(0.5 * PA_VOLUME_NORM));
	assert.equal(paVolume(100), PA_VOLUME_NORM);

	assert.equal(cubicVolume(0), 0);
	assert.equal(cubicVolume(30), 0.027);
	assert.equal(cubicVolume(50), 0.125);
	assert.equal(cubicVolume(100), 1);
	assert.equal(cubicVolume(150), 1);
});

test("sound: mediaPlayerScript embeds cubic volume and escapes $, backtick and double quote in path", () => {
	const script = mediaPlayerScript("C:\\a\\b\\done.wav", 50);
	assert.ok(script.includes('$p.Open([uri]"C:\\a\\b\\done.wav")'));
	assert.ok(script.includes("$p.Volume = 0.125"));

	const special = mediaPlayerScript('C:\\a$b`c"d.wav', 50);
	assert.ok(special.includes('$p.Open([uri]"C:\\a`$b``c`"d.wav")'));
});

test("sound: volume 0 is silent — spawns nothing and writes no BEL", () => {
	withTempWav((wav) => {
		const { calls, spawnFn } = makeFakeSpawner();
		const { writes, sink } = makeSink();
		playSoundFile(wav, 0, { sink, platform: "linux", spawnFn });
		assert.equal(calls.length, 0);
		assert.deepEqual(writes, []);
	});
});

test("sound: darwin spawns afplay with -v <cubicVolume> and unrefs on spawn", () => {
	withTempWav((wav) => {
		const { calls, spawnFn } = makeFakeSpawner();
		const { writes, sink } = makeSink();
		playSoundFile(wav, 50, { sink, platform: "darwin", spawnFn });
		assert.equal(calls.length, 1);
		assert.equal(calls[0]!.command, "afplay");
		assert.deepEqual(calls[0]!.args, ["-v", "0.125", wav]);
		assert.equal(calls[0]!.options.detached, true);
		calls[0]!.child.emit("spawn");
		assert.equal(calls[0]!.child.unreffed, true);
		calls[0]!.child.emit("exit", 0);
		assert.deepEqual(writes, []);

		// Non-zero exit falls back to a single BEL.
		playSoundFile(wav, 50, { sink, platform: "darwin", spawnFn });
		calls[1]!.child.emit("exit", 1);
		assert.deepEqual(writes, [BEL]);
	});
});

test("sound: win32 spawns Windows PowerShell with EncodedCommand, windowsHide and no detached or -WindowStyle Hidden", () => {
	withTempWav((wav) => {
		const { calls, spawnFn } = makeFakeSpawner();
		const { writes, sink } = makeSink();
		playSoundFile(wav, 50, { sink, platform: "win32", spawnFn });
		assert.equal(calls.length, 1);
		const call = calls[0]!;
		assert.ok(call.command.endsWith("System32\\WindowsPowerShell\\v1.0\\powershell.exe"));
		assert.equal(call.args[0], "-NoProfile");
		assert.equal(call.args[1], "-NonInteractive");
		assert.equal(call.args[2], "-EncodedCommand");
		assert.ok(!call.args.includes("-WindowStyle"));
		assert.equal(call.options.windowsHide, true);
		assert.equal(call.options.detached, undefined);
		const decoded = Buffer.from(call.args[3]!, "base64").toString("utf16le");
		assert.ok(decoded.includes("$p.Volume = 0.125"));
		call.child.emit("spawn");
		assert.equal(call.child.unreffed, true);
		call.child.emit("exit", 0);
		assert.deepEqual(writes, []);
	});
});

test("sound: linux spawns paplay with latency 250ms, falls back to pw-play on ENOENT, then emits one BEL", () => {
	withTempWav((wav) => {
		const { calls, spawnFn } = makeFakeSpawner();
		const { writes, sink } = makeSink();
		playSoundFile(wav, 50, { sink, platform: "linux", spawnFn });
		assert.equal(calls.length, 1);
		assert.equal(calls[0]!.command, "paplay");
		assert.deepEqual(calls[0]!.args, [`--latency-msec=${PAPLAY_LATENCY_MSEC}`, "--volume=32768", wav]);

		// Missing paplay triggers pw-play fallback without emitting BEL yet.
		const enoent = Object.assign(new Error("not found"), { code: "ENOENT" });
		calls[0]!.child.emit("error", enoent);
		assert.deepEqual(writes, []);
		assert.equal(calls.length, 2);
		assert.equal(calls[1]!.command, "pw-play");
		assert.deepEqual(calls[1]!.args, ["--volume=0.125", wav]);

		// pw-play also missing → emits exactly one BEL.
		calls[1]!.child.emit("error", enoent);
		calls[1]!.child.emit("exit", 1);
		assert.deepEqual(writes, [BEL]);
	});
});

test("sound: linux non-zero exit from paplay emits one BEL without trying pw-play; missing file skips spawn", () => {
	withTempWav((wav, dir) => {
		const { calls, spawnFn } = makeFakeSpawner();
		const { writes, sink } = makeSink();
		playSoundFile(wav, 100, { sink, platform: "linux", spawnFn });
		calls[0]!.child.emit("exit", 3);
		assert.equal(calls.length, 1, "does not retry pw-play when paplay existed and failed");
		assert.deepEqual(writes, [BEL]);

		playSoundFile(join(dir, "missing.wav"), 100, { sink, platform: "linux", spawnFn });
		assert.equal(calls.length, 1);
		assert.deepEqual(writes, [BEL, BEL]);
	});
});

test("sound: playSound synthesizes to cacheDir and falls back to BEL when synthesis fails", () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-prism-play-"));
	try {
		const { calls, spawnFn } = makeFakeSpawner();
		const { writes, sink } = makeSink();
		playSound("question", 80, { sink, platform: "darwin", cacheDir: dir, spawnFn });
		assert.equal(calls.length, 1);
		assert.equal(calls[0]!.args[2], join(dir, "question.wav"));
		assert.equal(existsSync(join(dir, "question.wav")), true);
		assert.deepEqual(writes, []);

		const blocker = join(dir, "file");
		writeFileSync(blocker, "x");
		playSound("done", 80, { sink, platform: "darwin", cacheDir: join(blocker, "nested"), spawnFn });
		assert.equal(calls.length, 1);
		assert.deepEqual(writes, [BEL]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("sound: real subprocess smoke on POSIX invokes paplay on PATH with expected flags", {
	skip: process.platform === "win32" || process.platform === "darwin",
}, () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-prism-posix-"));
	try {
		const log = join(dir, "paplay.log");
		const wav = join(dir, "x.wav");
		writeFileSync(wav, "RIFF");
		writeFileSync(join(dir, "paplay"), '#!/bin/sh\nprintf "%s\\n" "$@" > "$FAKE_LOG"\nexit 0\n', { mode: 0o755 });
		const soundUrl = new URL("../../src/attention/sound.ts", import.meta.url).href;
		const script = `const { playSoundFile, BEL } = await import(${JSON.stringify(soundUrl)});
let bels = 0;
playSoundFile(${JSON.stringify(wav)}, 50, { sink: { write: (d) => { if (d === BEL) bels++; return true; } } });
setTimeout(() => process.stdout.write(String(bels)), 400);`;
		const r = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", script], {
			env: { PATH: dir, FAKE_LOG: log },
			encoding: "utf8",
		});
		assert.equal(r.status, 0, r.stderr);
		assert.equal(r.stdout, "0");
		assert.equal(readFileSync(log, "utf8"), `--latency-msec=${PAPLAY_LATENCY_MSEC}\n--volume=32768\n${wav}\n`);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

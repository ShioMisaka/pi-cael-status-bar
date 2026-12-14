import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { encodeWav, ensureSoundFile, expectedWavSize, renderSamples, SAMPLE_RATE } from "../../src/attention/synth.ts";

function wavPeak(buf: Buffer): number {
	let peak = 0;
	for (let i = 44; i + 1 < buf.length; i += 2) {
		const sample = Math.abs(buf.readInt16LE(i));
		if (sample > peak) peak = sample;
	}
	return peak;
}

test("synth: renders valid 44.1kHz mono 16-bit PCM WAV headers and exact durations for all three presets", () => {
	const cases = [
		["question", 1.1, 0.45],
		["done", 1.2, 0.45],
		["error", 1.3, 0.6],
	] as const;

	for (const [kind, duration, gain] of cases) {
		const samples = renderSamples(kind);
		const expectedFrames = Math.round(SAMPLE_RATE * duration);
		assert.equal(samples.length, expectedFrames, `${kind} sample count`);
		assert.equal(samples[samples.length - 1], 0, `${kind} fades to zero on final sample`);

		const buf = encodeWav(samples);
		assert.equal(buf.length, expectedWavSize(kind), `${kind} byte length`);
		assert.equal(buf.toString("ascii", 0, 4), "RIFF");
		assert.equal(buf.readUInt32LE(4), buf.length - 8);
		assert.equal(buf.toString("ascii", 8, 12), "WAVE");
		assert.equal(buf.toString("ascii", 12, 16), "fmt ");
		assert.equal(buf.readUInt32LE(16), 16, "PCM fmt chunk size");
		assert.equal(buf.readUInt16LE(20), 1, "PCM audio format");
		assert.equal(buf.readUInt16LE(22), 1, "mono");
		assert.equal(buf.readUInt32LE(24), SAMPLE_RATE, "44.1 kHz");
		assert.equal(buf.readUInt32LE(28), SAMPLE_RATE * 2, "byte rate");
		assert.equal(buf.readUInt16LE(32), 2, "block align");
		assert.equal(buf.readUInt16LE(34), 16, "bits per sample");
		assert.equal(buf.toString("ascii", 36, 40), "data");
		assert.equal(buf.readUInt32LE(40), expectedFrames * 2, "data chunk size");

		const expectedPeak = Math.round(gain * 32767);
		const peak = wavPeak(buf);
		assert.ok(Math.abs(peak - expectedPeak) <= 2, `${kind} peak ${peak} should be within ±2 of ${expectedPeak}`);
	}
});

test("synth: ensureSoundFile caches atomically, reuses intact files, and regenerates truncated or corrupted files", () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-prism-synth-"));
	try {
		const path1 = ensureSoundFile("done", dir);
		assert.ok(path1);
		assert.equal(statSync(path1).size, expectedWavSize("done"));
		const original = readFileSync(path1);

		// Intact cache hit: mtime is unchanged because no rewrite occurs.
		const beforeMtime = statSync(path1).mtimeMs;
		const path2 = ensureSoundFile("done", dir);
		assert.equal(path2, path1);
		assert.equal(statSync(path1).mtimeMs, beforeMtime);

		// Truncated file is detected and regenerated.
		writeFileSync(path1, "RIFF");
		assert.equal(ensureSoundFile("done", dir), path1);
		assert.deepEqual(readFileSync(path1), original);

		// Same-size file with invalid header is detected and regenerated.
		const corrupted = Buffer.alloc(expectedWavSize("done"), 0);
		writeFileSync(path1, corrupted);
		assert.equal(ensureSoundFile("done", dir), path1);
		assert.deepEqual(readFileSync(path1), original);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("synth: ensureSoundFile returns null without throwing when cacheDir is unwritable", () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-prism-synth-err-"));
	try {
		// A regular file where a directory is expected makes mkdirSync fail portably on every OS (even as root).
		const blocker = join(dir, "not-a-dir");
		writeFileSync(blocker, "x");
		assert.equal(ensureSoundFile("question", join(blocker, "nested")), null);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("synth: ensureSoundFile rejects a symlinked cache directory instead of following it", {
	skip: process.platform === "win32",
}, () => {
	const real = mkdtempSync(join(tmpdir(), "pi-prism-synth-real-"));
	const holder = mkdtempSync(join(tmpdir(), "pi-prism-synth-link-"));
	try {
		const link = join(holder, "cache");
		symlinkSync(real, link);
		assert.equal(ensureSoundFile("done", link), null);
	} finally {
		rmSync(holder, { recursive: true, force: true });
		rmSync(real, { recursive: true, force: true });
	}
});

test("synth: ensureSoundFile tightens an existing cache directory to owner-only on POSIX", {
	skip: process.platform === "win32",
}, () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-prism-synth-mode-"));
	try {
		chmodSync(dir, 0o755);
		const path = ensureSoundFile("done", dir);
		assert.ok(path);
		assert.equal(statSync(dir).mode & 0o777, 0o700);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

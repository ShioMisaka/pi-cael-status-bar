// Pure TypeScript additive synthesizer for the three notification tones (question, done, error).
// Synthesizes 44.1 kHz mono 16-bit PCM WAV files lazily into a versioned cache under `os.tmpdir()`,
// so the package ships no binary WAV assets, needs no Python, and never writes into its install directory.

import {
	chmodSync,
	closeSync,
	lstatSync,
	mkdirSync,
	openSync,
	readSync,
	renameSync,
	rmSync,
	type Stats,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import type { SoundKind } from "./decision.ts";

export const SAMPLE_RATE = 44100;
const FADE_OUT_S = 0.05;
const WAV_HEADER_BYTES = 44;

/** Bump when preset waveforms change so stale cached WAVs in `os.tmpdir()` are regenerated cleanly. */
export const SYNTH_VERSION = "v1";

const E6 = 1318.51;
const B6 = 1975.53;
const G4 = 392.0;
const C4 = 261.63;

/** One sinusoidal partial: `[freqHz, amplitude, decayRate, onsetSeconds]`. */
type Partial = readonly [number, number, number, number];

interface Preset {
	readonly duration: number;
	readonly partials: readonly Partial[];
	readonly gain: number;
	readonly attack: number;
}

/** Crisp bar-like timbre with inharmonic partials (1 : 2.76 : 5.40 : 8.93), higher partials decaying faster. */
function glass(freq: number, onset = 0, decay = 7.0): Partial[] {
	return [
		[freq, 1.0, decay, onset],
		[freq * 2.76, 0.44, decay * 1.7, onset],
		[freq * 5.4, 0.18, decay * 2.6, onset],
		[freq * 8.93, 0.08, decay * 3.7, onset],
	];
}

/** Soft tonal timbre with gentle 2nd/3rd harmonics and slower decay. */
function mellow(freq: number, onset = 0, decay = 5.5): Partial[] {
	return [
		[freq, 1.0, decay, onset],
		[freq * 2, 0.35, decay * 1.4, onset],
		[freq * 3, 0.12, decay * 1.9, onset],
	];
}

const PRESETS = {
	// Crisp single E6 chime when the agent asks a question.
	question: { duration: 1.1, partials: glass(E6), gain: 0.45, attack: 600.0 },
	// Ascending two-note chime (E6 → B6) when a run settles cleanly.
	done: { duration: 1.2, partials: [...glass(E6, 0.0, 9.0), ...glass(B6, 0.14, 7.0)], gain: 0.45, attack: 600.0 },
	// Gentle descending low pair (G4 → C4) on error — unmistakable without sounding like an alarm.
	error: { duration: 1.3, partials: [...mellow(G4, 0.0), ...mellow(C4, 0.16)], gain: 0.6, attack: 200.0 },
} satisfies Record<SoundKind, Preset>;

/** Exact WAV file size in bytes for `kind` (44-byte header + 16-bit mono PCM payload). */
export function expectedWavSize(kind: SoundKind): number {
	return WAV_HEADER_BYTES + Math.round(SAMPLE_RATE * PRESETS[kind].duration) * 2;
}

/** Renders normalized float samples in `[-1, 1]` for one preset with click-free attack and tail fade-out. */
export function renderSamples(kind: SoundKind): Float64Array {
	const { duration, partials, gain, attack } = PRESETS[kind];
	const n = Math.round(SAMPLE_RATE * duration);
	const out = new Float64Array(n);
	if (gain === 0) return out;
	const twoPi = 2 * Math.PI;
	for (const [freq, amp, decay, onset] of partials) {
		const start = Math.round(onset * SAMPLE_RATE);
		for (let i = start; i < n; i++) {
			const t = (i - start) / SAMPLE_RATE;
			const env = Math.exp(-decay * t) * (1 - Math.exp(-attack * t));
			out[i]! += amp * Math.sin(twoPi * freq * t) * env;
		}
	}
	let peak = 0;
	for (let i = 0; i < n; i++) {
		const a = Math.abs(out[i]!);
		if (a > peak) peak = a;
	}
	const norm = peak || 1;
	const fade = Math.round(FADE_OUT_S * SAMPLE_RATE);
	for (let i = 0; i < n; i++) {
		let x = out[i]! / norm;
		if (i >= n - fade) x *= (n - 1 - i) / fade;
		out[i] = x * gain;
	}
	return out;
}

/** Encodes mono float samples (`[-1, 1]`) into a 16-bit signed little-endian PCM WAV buffer. */
export function encodeWav(samples: Float64Array, sampleRate: number = SAMPLE_RATE): Buffer {
	const dataBytes = samples.length * 2;
	const buf = Buffer.allocUnsafe(WAV_HEADER_BYTES + dataBytes);
	buf.write("RIFF", 0, "ascii");
	buf.writeUInt32LE(36 + dataBytes, 4);
	buf.write("WAVE", 8, "ascii");
	buf.write("fmt ", 12, "ascii");
	buf.writeUInt32LE(16, 16);
	buf.writeUInt16LE(1, 20);
	buf.writeUInt16LE(1, 22);
	buf.writeUInt32LE(sampleRate, 24);
	buf.writeUInt32LE(sampleRate * 2, 28);
	buf.writeUInt16LE(2, 32);
	buf.writeUInt16LE(16, 34);
	buf.write("data", 36, "ascii");
	buf.writeUInt32LE(dataBytes, 40);
	for (let i = 0; i < samples.length; i++) {
		const clamped = Math.max(-1, Math.min(1, samples[i]!));
		buf.writeInt16LE(Math.round(clamped * 32767), WAV_HEADER_BYTES + i * 2);
	}
	return buf;
}

function isValidCachedWav(file: string, expectedBytes: number): boolean {
	try {
		const st = lstatSync(file);
		if (!st.isFile() || st.size !== expectedBytes) return false;
		const head = Buffer.alloc(12);
		const fd = openSync(file, "r");
		try {
			if (readSync(fd, head, 0, 12, 0) !== 12) return false;
		} finally {
			closeSync(fd);
		}
		return head.toString("ascii", 0, 4) === "RIFF" && head.toString("ascii", 8, 12) === "WAVE";
	} catch {
		return false;
	}
}

/** Default per-version, per-user temp cache directory for synthesized WAV files. */
export function defaultCacheDir(): string {
	// Include uid on POSIX; `ensurePrivateCacheDir` still verifies ownership and mode of every component below tmpdir.
	const uid = process.getuid ? `u${process.getuid()}` : "default";
	return join(tmpdir(), "pi-prism-sounds", `${SYNTH_VERSION}-${uid}`);
}

/**
 * Creates and validates the cache directory one component at a time under tmpdir, rejecting symlinks,
 * foreign owners and loose permissions so another local user cannot pre-create or redirect the cache.
 */
function ensurePrivateCacheDir(dir: string): boolean {
	const tmp = resolve(tmpdir());
	const abs = resolve(dir);
	const underTmp = abs === tmp || abs.startsWith(`${tmp}${sep}`);
	const parts: string[] = [];
	if (underTmp) {
		if (abs !== tmp) {
			let cur = tmp;
			for (const part of relative(tmp, abs).split(sep)) {
				if (part === "") continue;
				cur = join(cur, part);
				parts.push(cur);
			}
		}
	} else {
		parts.push(abs);
	}
	const owned = typeof process.getuid === "function";
	try {
		if (!underTmp) mkdirSync(abs, { recursive: true, mode: 0o700 });
		for (const part of parts) {
			let st: Stats;
			try {
				st = lstatSync(part);
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
				mkdirSync(part, { mode: 0o700 });
				st = lstatSync(part);
			}
			if (!st.isDirectory()) return false;
			if (owned) {
				if (st.uid !== process.getuid!()) return false;
				chmodSync(part, 0o700);
			}
		}
		return true;
	} catch {
		return false;
	}
}

/**
 * Ensures the cached WAV for `kind` exists and has a valid RIFF/WAVE header and exact byte size.
 * Regenerates atomically when missing or corrupted; returns null on I/O failure without throwing.
 */
export function ensureSoundFile(kind: SoundKind, cacheDir: string = defaultCacheDir()): string | null {
	const target = join(cacheDir, `${kind}.wav`);
	const expected = expectedWavSize(kind);
	if (!ensurePrivateCacheDir(cacheDir)) return null;
	if (isValidCachedWav(target, expected)) return target;
	const tmp = join(cacheDir, `.${kind}.wav.tmp.${process.pid}.${Date.now()}`);
	try {
		writeFileSync(tmp, encodeWav(renderSamples(kind)), { mode: 0o600 });
		renameSync(tmp, target);
		return target;
	} catch {
		try {
			rmSync(tmp, { force: true });
		} catch {
			// Best-effort cleanup of the partial temp file.
		}
		return null;
	}
}

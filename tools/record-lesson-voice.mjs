#!/usr/bin/env node
/**
 * Record the voice of every Studio lesson: one mp3 per line, plus the line's word track.
 *
 * Lessons speak from clips recorded AHEAD of time (owner ruling 2026-10-05): one voice on every
 * device, no key, no 80 MB model download in the reader's browser, and no `speechSynthesis` (the
 * 2026-06-14 ban stands). This tool is where those clips come from. It reads every line a lesson
 * can say from docs/src/components/studio/lessons/lines.ts and writes, per lesson,
 *
 *   docs/public/lesson-voice/<lesson-id>/<key>.mp3   one clip per line
 *   docs/public/lesson-voice/<lesson-id>/voice.json  text → clip, its length, and its word track
 *
 * with lines any lesson may say (the take-over line) once under `shared/`.
 *
 * THE VOICE IS GEMINI, FOR EVERY FOLDER. One voice across the Studio (owner ruling 2026-10-20): the
 * tour voice in `TOUR_VOICE` (tours/lines.ts), through OpenRouter's speech endpoint, as raw PCM that is trimmed and
 * compressed by lib/core/narration-encode.mjs's `compressClip`, the bake's encoder (HARD RULE #15).
 * Recording SPENDS OUR OPEN_ROUTER_KEY (HARD RULE #24): it is opt-in (OPENROUTER_ALLOW_SPEND=1),
 * prints its plan first, and `--limit N` bounds it. Lessons were Kokoro until 2026-10-20; the
 * on-device model download that needed is gone with it.
 *
 * A LINE IS KEYED BY ITS TEXT. `<key>` hashes the text with the voice settings, so a reworded line
 * gets a new clip and its old one is deleted; the narrator looks clips up by exact text and plays
 * the silent caption for any line it cannot find, so a stale clip is never played. Re-running
 * records only the lines that changed. `lesson-voice.test.ts` fails when a line has no clip.
 *
 * THE SPOKEN FORM of a line can differ from its caption (lib/spoken-form.mjs): the caption shows
 * "Feybon", the voice gets a spelling it says right. A listening model confirms the whole line, and
 * how each word with two pronunciations ("present", "live") sounds, before the clip is kept, because
 * one spelling comes out differently from take to take. A miss is recorded again, up to TAKES times;
 * then the run names the line, moves on, and exits 1. A run that fails deletes no clip of a
 * folder that is still in use.
 *
 * THE WORD TRACK is the line's Cadenza caption track (the narrator's own estimate, at the same pace)
 * scaled to the clip's measured speech: the estimate supplies the rhythm, the clip supplies the
 * total — Cadenza's hybrid align, done once here rather than on every play. It is what lets a
 * word cue (`Step.at`) land on the clip rather than on the estimate.
 *
 * Usage:
 *   node tools/record-lesson-voice.mjs     # record what is missing or stale, prune the rest
 *   node tools/record-lesson-voice.mjs --check   # report only; exit 1 if anything is missing,
 *                                                # stale or orphaned (no model needed)
 *   node tools/record-lesson-voice.mjs --lesson export-pdf   # one lesson (plus shared)
 *
 * Exit 0 = every line has its clip; 1 = something is missing (--check) or failed to record.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { keepClips } from './lib/lesson-voice-keep.mjs';
import { LESSON_VOICE_KBPS as KBPS, lineKey } from './lib/lesson-voice-key.mjs';
import { heardWhole, readVerdicts, soundsToCheck, spokenForm, takeThatSoundsRight } from './lib/spoken-form.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs/public/lesson-voice');
const LINES_TS = path.join(ROOT, 'docs/src/components/studio/lessons/lines.ts');
const TOUR_LINES_TS = path.join(ROOT, 'docs/src/components/studio/tours/lines.ts');
const CADENZA = path.join(ROOT, 'docs/src/lib/cadenza/dist/index.mjs');

/** Cadenza's pace for the word track. Must match the narrator's (`lesson-voice.ts`). */
const PACE = 'moderate';
/** Silence kept after the last loud sample (plus speechOnsetMs's 10 ms pre-roll, read backwards),
 *  so a line does not end on a clipped consonant. */
const TAIL_MS = 80;
const MANIFEST = 'voice.json';
/** The model that listens to a take, and how many takes a line gets to sound right. */
const LISTENER = 'google/gemini-3.8-flash';
const TAKES = 6;

const args = process.argv.slice(2);
const CHECK = args.includes('--check');
const only = args.includes('--lesson') ? args[args.indexOf('--lesson') + 1] : null;
const LIMIT = args.includes('--limit') ? Math.max(1, Number(args[args.indexOf('--limit') + 1]) || 1) : null;

/** The one voice every folder speaks in, set by plan(). */
let tourVoice = null;

/** Lines per folder: each lesson's own, and `shared` for the lines every lesson may say. */
async function plan() {
	const { LESSON_LINES, SHARED_LINES, SHARED_VOICE_DIR } = await import(pathToFileURL(LINES_TS).href);
	const { TOUR_FOLDERS, TOUR_VOICE } = await import(pathToFileURL(TOUR_LINES_TS).href);
	const dirs = { [SHARED_VOICE_DIR]: Object.values(SHARED_LINES), ...Object.fromEntries(Object.entries(TOUR_FOLDERS).map(([d, l]) => [d, [...l]])) };
	for (const [id, lines] of Object.entries(LESSON_LINES)) dirs[id] = Object.values(lines);
	// One voice for the whole Studio: every folder, lessons included, speaks in the tour's Gemini voice.
	tourVoice = { voice: TOUR_VOICE };
	if (only && !(only in dirs)) throw new Error(`no lesson "${only}" in lines.ts`);
	return only ? { [SHARED_VOICE_DIR]: dirs[SHARED_VOICE_DIR], [only]: dirs[only] } : dirs;
}

function readManifest(dir) {
	try {
		return JSON.parse(fs.readFileSync(path.join(OUT, dir, MANIFEST), 'utf8'));
	} catch {
		return null;
	}
}

/** Trim the voice's own silence at both ends, keeping a short pre-roll and tail. The head is
 *  `speechOnsetMs`, the threshold the bake and Present use; the tail is the same rule read
 *  backwards, so one voice's silence is measured one way everywhere. */
function trimSilence(f32, rate, speechOnsetMs) {
	const head = Math.floor((speechOnsetMs(f32, rate, 1, 1) / 1000) * rate);
	const tail = Math.floor((speechOnsetMs(f32.slice().reverse(), rate, 1, 1) / 1000) * rate);
	const keepTail = Math.floor((TAIL_MS / 1000) * rate);
	const end = Math.min(f32.length, f32.length - tail + keepTail);
	return end > head ? f32.subarray(head, end) : f32;
}

/** Scale a Cadenza track onto a measured span, every cue and word by the same factor. */
function scaleTrack(track, spanMs) {
	const k = track.duration > 0 ? spanMs / track.duration : 1;
	const r = (n) => Math.round(n * k);
	return {
		...track,
		duration: r(track.duration),
		cues: track.cues.map((c) => ({ ...c, start: r(c.start), end: r(c.end), words: c.words.map((w) => ({ ...w, start: r(w.start), end: r(w.end) })) })),
	};
}

/**
 * The tour's voice is Gemini through OpenRouter, so recording it SPENDS OUR OPEN_ROUTER_KEY
 * (HARD RULE #24): opt-in, cost-visible, and small-first. Without OPENROUTER_ALLOW_SPEND=1 this
 * prints the plan and exits; validate on one line with --limit 1 before the full run.
 */
function requireSpendConsent(work) {
	const chars = work.reduce((n, w) => n + w.text.length, 0);
	if (!process.env.OPEN_ROUTER_KEY) {
		console.error('the tour voice needs OPEN_ROUTER_KEY in the environment.');
		process.exit(2);
	}
	if (process.env.OPENROUTER_ALLOW_SPEND !== '1') {
		console.error(
			`This SPENDS real OpenRouter credits on OUR key.\n  plan: ${work.length} tour line(s), ${chars} characters, ${tourVoice.voice.model} / ${tourVoice.voice.voice}; up to ${TAKES} takes a line, each heard by ${LISTENER}.\n` +
				'  Validate first on one line: --limit 1. Then re-run with OPENROUTER_ALLOW_SPEND=1 to proceed.',
		);
		process.exit(2);
	}
	console.log(`spending OPEN_ROUTER_KEY on ${work.length} line(s), ${chars} characters.`);
}

/** One line through the Gemini speech endpoint → mono Float32 at the rate the response states. */
async function geminiSpeak(text, voice) {
	const res = await fetch('https://openrouter.ai/api/v1/audio/speech', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPEN_ROUTER_KEY}`, 'HTTP-Referer': 'https://feybon.com', 'X-Title': 'Feybon tour voice recorder' },
		body: JSON.stringify({ model: voice.model, input: text, voice: voice.voice, response_format: 'pcm' }),
	});
	if (!res.ok) throw new Error(`gemini speech: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
	const type = res.headers.get('content-type') || '';
	const rate = Number(/rate=(\d+)/.exec(type)?.[1]) || 24000;
	const channels = Number(/channels=(\d+)/.exec(type)?.[1]) || 1;
	const buf = Buffer.from(await res.arrayBuffer());
	const i16 = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + (buf.byteLength & ~1)));
	const frames = Math.floor(i16.length / channels);
	const mono = new Float32Array(frames);
	for (let f = 0; f < frames; f++) {
		let sum = 0;
		for (let c = 0; c < channels; c++) sum += i16[f * channels + c];
		mono[f] = sum / channels / 32768; // mono: a pan needs one channel to place
	}
	if (!mono.length) throw new Error('gemini speech: empty audio');
	return { audio: mono, sampling_rate: rate };
}

/** What the listener is asked to confirm besides the two-way words: that the line was said as written. */
const WHOLE_LINE = { word: 'the whole line', sound: 'every word as written, none added or dropped' };

/** One question to the listening model about a take. It sometimes answers nothing, or is busy: ask again. */
async function ask(text, wav) {
	let why = '';
	for (let n = 0; n < 4; n++) {
		if (n) await new Promise((r) => setTimeout(r, 1500 * n));
		const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
			method: 'POST',
			signal: AbortSignal.timeout(30000),
			headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.OPEN_ROUTER_KEY}`, 'HTTP-Referer': 'https://feybon.com', 'X-Title': 'Feybon tour voice recorder' },
			body: JSON.stringify({ model: LISTENER, temperature: 0, messages: [{ role: 'user', content: [{ type: 'text', text }, { type: 'input_audio', input_audio: { data: wav, format: 'wav' } }] }] }),
		}).catch((e) => ({ ok: false, status: e.name, text: async () => '' }));
		const body = await res.text();
		if (res.ok) {
			const answer = JSON.parse(body).choices?.[0]?.message?.content?.trim();
			if (answer) return answer;
			why = 'an empty answer';
		} else why = `HTTP ${res.status} ${body.slice(0, 200)}`;
	}
	throw new Error(`listener: ${why}`);
}

/** Whether each word of `checks` sounds as it must, and last, whether the line was said as written. */
async function hear(pcm, line, checks, wavBlob) {
	const wav = Buffer.from(await wavBlob(pcm.audio, pcm.sampling_rate).arrayBuffer()).toString('base64');
	const script = `A narrator was given this script: "${line}"\n"Feybon" is a product name, said FAY-b'n, and "Esc" is read as "Escape". Listen word by word. Did the narrator say exactly these words? If any word is different, missing, added or unclear, name it. Otherwise answer OK. Answer in under 15 words.`;
	const whole = heardWhole(await ask(script, wav));
	if (!checks.length) return [whole];
	const asked = checks.map((c, i) => `${i + 1}. "${c.word}" must sound like: ${c.sound}`).join('\n');
	const text = `Listen to this recording. Judge only what you hear, not how a word is spelled. For each word below, in the order they are spoken, does it sound as described?\n${asked}\nAnswer with only a JSON array of ${checks.length} strings, each "yes" or "no".`;
	return [...readVerdicts(await ask(text, wav), checks.length), whole];
}

/** One line as an mp3: takes until one is heard right, trimmed and encoded. Throws when none is. */
async function recordLine(line, voice, { wavBlob, speechOnsetMs, compressClip }) {
	const checks = soundsToCheck(line);
	const { audio: a, takes } = await takeThatSoundsRight({ checks: [...checks, WHOLE_LINE], speak: () => geminiSpeak(spokenForm(line), voice), listen: (pcm) => hear(pcm, line, checks, wavBlob), takes: TAKES });
	const pcm = trimSilence(a.audio, a.sampling_rate, speechOnsetMs);
	const mp3 = await compressClip(wavBlob(pcm, a.sampling_rate), KBPS);
	if (!mp3) throw new Error('the mp3 encoder did not load (npm i --no-save @breezystack/lamejs@1.2.7)');
	return { bytes: Buffer.from(await mp3.arrayBuffer()), speechMs: Math.round((pcm.length / a.sampling_rate) * 1000), leadMs: Math.round(mp3.leadMs ?? 0), takes };
}

async function main() {
	const dirs = await plan();
	const voiceOf = () => tourVoice.voice;

	// What each folder needs, what it already has, and what is left over.
	const work = [];
	const problems = [];
	for (const [dir, lines] of Object.entries(dirs)) {
		const have = new Map((readManifest(dir)?.lines ?? []).map((l) => [l.key, l]));
		const want = [...new Set(lines)].map((text) => ({ text, key: lineKey(text, voiceOf(dir)) }));
		const keep = new Set(want.map((w) => `${w.key}.mp3`));
		for (const w of want) {
			const got = have.get(w.key);
			const ok = got && got.text === w.text && fs.existsSync(path.join(OUT, dir, got.file));
			if (!ok) {
				work.push({ dir, ...w });
				problems.push(`${dir}: no clip for "${w.text}"`);
			}
		}
		const present = fs.existsSync(path.join(OUT, dir)) ? fs.readdirSync(path.join(OUT, dir)).filter((f) => f.endsWith('.mp3')) : [];
		for (const f of present) if (!keep.has(f)) problems.push(`${dir}: orphaned clip ${f}`);
	}

	// A folder no lesson owns any more (a lesson removed or renamed). Only a full run can tell.
	const stray = only || !fs.existsSync(OUT) ? [] : fs.readdirSync(OUT).filter((d) => !(d in dirs) && fs.statSync(path.join(OUT, d)).isDirectory());
	for (const d of stray) problems.push(`${d}: folder belongs to no lesson`);

	if (CHECK) {
		for (const p of problems) console.log(`  ✗ ${p}`);
		console.log(problems.length ? `${problems.length} problem(s). Run: node tools/record-lesson-voice.mjs` : 'every lesson line has its clip.');
		process.exit(problems.length ? 1 : 0);
	}

	if (!fs.existsSync(CADENZA)) execFileSync(process.execPath, [path.join(ROOT, 'tools/build-cadenza-lib.js')], { stdio: 'inherit' });
	const { buildTrack } = await import(pathToFileURL(CADENZA).href);
	const { wavBlob, speechOnsetMs } = await import('../lib/core/speech-pcm.mjs');
	const { compressClip } = await import('../lib/core/narration-encode.mjs');

	const todo = work.slice(0, LIMIT ?? Infinity);
	if (todo.length) requireSpendConsent(todo);

	const recorded = new Map();
	// A line that fails is reported at the end and the rest still record: every clip already paid for
	// must reach its manifest. Three failures in a row is the service, not the line, so the run stops.
	const failed = [];
	let inARow = 0;
	for (const [i, w] of todo.entries()) {
		try {
			const { bytes, speechMs, leadMs, takes } = await recordLine(w.text, voiceOf(w.dir), { wavBlob, speechOnsetMs, compressClip });
			fs.mkdirSync(path.join(OUT, w.dir), { recursive: true });
			fs.writeFileSync(path.join(OUT, w.dir, `${w.key}.mp3`), bytes);
			recorded.set(`${w.dir}/${w.key}`, { bytes: bytes.length, speechMs, leadMs });
			console.log(`  ✓ [${i + 1}/${todo.length}] ${w.dir}/${w.key}.mp3  ${(bytes.length / 1024).toFixed(1)} KB  ${speechMs} ms  heard right on take ${takes}  "${w.text}"`);
			inARow = 0;
		} catch (e) {
			failed.push(`${w.dir}: "${w.text}": ${e?.message ?? e}`);
			console.error(`  ✗ [${i + 1}/${todo.length}] ${failed.at(-1)}`);
			if (++inARow === 3) break;
		}
	}

	// Rewrite every manifest from what is on disk now. A folder prunes only once all its lines are recorded.
	let total = 0;
	for (const [dir, lines] of Object.entries(dirs)) {
		fs.mkdirSync(path.join(OUT, dir), { recursive: true });
		const { entries: kept, prune } = keepClips({
			texts: [...new Set(lines)],
			keyOf: (text) => lineKey(text, voiceOf(dir)),
			old: readManifest(dir)?.lines ?? [],
			recorded: new Map([...recorded].filter(([k]) => k.startsWith(`${dir}/`)).map(([k, v]) => [k.slice(dir.length + 1), v])),
			files: fs.readdirSync(path.join(OUT, dir)),
		});
		const entries = kept.map((e) => ({ ...e, track: scaleTrack(buildTrack(e.text, { pace: PACE }), e.speechMs) }));
		for (const f of prune) {
			fs.rmSync(path.join(OUT, dir, f));
			console.log(`  − pruned ${dir}/${f}`);
		}
		const bytes = entries.reduce((n, e) => n + e.bytes, 0);
		total += bytes;
		fs.writeFileSync(path.join(OUT, dir, MANIFEST), `${JSON.stringify({ voice: { ...voiceOf(dir), kbps: KBPS, pace: PACE }, bytes, lines: entries }, null, '\t')}\n`);
		console.log(`  ${dir}: ${entries.length} line(s), ${(bytes / 1024).toFixed(1)} KB`);
	}
	for (const d of stray) {
		fs.rmSync(path.join(OUT, d), { recursive: true });
		console.log(`  − pruned folder ${d}/`);
	}
	console.log(`done — ${recorded.size} recorded, ${(total / 1024).toFixed(1)} KB of lesson voice in all.`);
	if (failed.length) throw new Error(`${todo.length - recorded.size} line(s) not recorded; each keeps the clip it had. Run again for those. What failed:\n  ${failed.join('\n  ')}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	main().catch((e) => {
		console.error(String(e?.message ?? e));
		process.exit(1);
	});
}

// LESSON VOICE — a narrator that plays the clips recorded for each lesson line.
//
// Lessons speak from clips recorded ahead of time by tools/record-lesson-voice.mjs (owner ruling
// 2026-10-05: one voice on every device, no key, no model download, no `speechSynthesis`). Since
// 2026-10-20 that voice is the tour voice, `TOUR_VOICE` (tours/lines.ts), for lessons and tours alike. This is
// the other half: Vetrina's `Narrator` port, playing those clips through Suono.
//
// A LINE IS FOUND BY ITS EXACT TEXT. Each lesson folder's `voice.json` maps text → clip. A line
// whose folder is still loading waits for it (up to LIST_WAIT_MS), so a slow connection delays the first
// line instead of silencing it. A line with no entry (reworded since it was recorded, or a folder that
// failed to load) is narrated by the SILENT rung: the caption still shows, the word clock still runs, and nothing stale is ever played.
// A clip that fails to fetch or decode falls silent the same way inside `voicedNarrator`, and the
// storyboard holds the caption for its full reading time either way.
//
// BUILD ONE PER PAGE, dispose on pagehide (Vetrina README §Narration). It opens an AudioContext,
// and that has to happen inside the gesture that started the lesson, so iOS lets it play.
// Design record: engineering/decisions/2026-10-05-studio-lessons.md §Voice.

import type { CaptionTrack } from '@/lib/cadenza';
import { createStage, type Stage } from '@/lib/suono';
import { cadenzaNarrator, voicedNarrator } from '@/lib/vetrina-narration/cadenza-narrator';
import type { Narrator } from '../../../lib/vetrina/index.js';

export { SHARED_VOICE_DIR } from './lines';

/** Where the recorder writes, as served. */
export const LESSON_VOICE_BASE = '/lesson-voice';
/** The fingerprint of every list, set by the build (src/lib/voice-lists-version.mjs). Absent under test. */
declare const __FEYBON_VOICE_LISTS__: string | undefined;
/** A folder's clip list. The fingerprint gives new recordings a new address, so no saved copy of an old list answers. */
const listUrl = (base: string, dir: string) => `${base}/${dir}/voice.json${typeof __FEYBON_VOICE_LISTS__ === 'undefined' ? '' : `?v=${__FEYBON_VOICE_LISTS__}`}`;
/** Must match the recorder's PACE, or the word track and the estimate time a line differently. */
const PACE = 'moderate';
/** How long after a folder was asked for its lines still wait for the clip list, before they go on as captions. */
const LIST_WAIT_MS = 10_000;

/** One line of a lesson folder's `voice.json`, as tools/record-lesson-voice.mjs writes it. */
export type VoiceLine = { key: string; text: string; file: string; bytes: number; speechMs: number; leadMs: number; track: CaptionTrack };
export type VoiceManifest = { voice: Record<string, unknown>; bytes: number; lines: VoiceLine[] };

export type ClipNarrator = Narrator & {
	/** Fetch one folder's manifest and start fetching its clips. Never rejects: a folder that
	 *  cannot load leaves its lines silent. Resolves once the manifest is read. */
	load(dir: string): Promise<void>;
	/** Re-run the iOS unlock. Call it synchronously inside a user gesture. */
	unlock(): void;
	/** Lean the voice (-1 … 1, before `setPanStrength` scales it). */
	setPan(pan: number, glideMs?: number): void;
	/** True when a recorded clip is loaded for this exact line. */
	has(text: string): boolean;
	/** Scale every pan the host sets (1 = as given, 0.5 = half way to the centre). */
	setPanStrength(strength: number): void;
};

type Fetch = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; json(): Promise<unknown>; arrayBuffer(): Promise<ArrayBuffer> }>;

const readList = (get: Fetch, url: string): Promise<VoiceManifest> =>
	get(url)
		.then((r) => {
			if (!r.ok) throw new Error(`lesson voice: no ${url}`);
			return r.json() as Promise<VoiceManifest>;
		})
		.catch(async (e) => {
			// Offline, or the server has an error, with new recordings out that this browser has not fetched: the list it saved
			// before still speaks, for as long as this page is open.
			const saved = await globalThis.caches?.match(url, { ignoreSearch: true });
			if (!saved) throw e;
			return saved.json() as Promise<VoiceManifest>;
		});

/** Clip lists fetched before anyone pressed start, by url. */
const warmed = new Map<string, Promise<VoiceManifest>>();

/** Fetch a folder's clip list ahead of the press, so the first line has its voice at once. Needs no gesture: it
 *  opens no AudioContext and fetches no clip. Never rejects, and a list that failed is asked for again. */
export function warmVoiceList(dir: string, opts: { base?: string; fetch?: Fetch } = {}): void {
	const url = listUrl(opts.base ?? LESSON_VOICE_BASE, dir);
	if (warmed.has(url)) return;
	const list = readList(opts.fetch ?? ((u, init) => fetch(u, init)), url);
	warmed.set(url, list);
	list.catch(() => warmed.delete(url));
}

export function clipNarrator(opts: { base?: string; fetch?: Fetch; audio?: Stage; panStrength?: number } = {}): ClipNarrator {
	// How far the voice may lean toward what the cursor points at: 0.5 is a lean you can hear on
	// headphones and never one ear, which is also what a laptop's two close speakers can carry.
	let panStrength = opts.panStrength ?? 0.5;
	// The stage is ours unless the host passed one, and only ours is closed on dispose.
	const ownsAudio = opts.audio == null;
	const audio = opts.audio ?? createStage();
	const base = opts.base ?? LESSON_VOICE_BASE;
	const get: Fetch = opts.fetch ?? ((url, init) => fetch(url, init));
	const lines = new Map<string, { url: string; track: CaptionTrack }>();
	const folders = new Map<string, Promise<void>>();
	// The folders whose list has not arrived yet; one leaves when it settles or has had its time.
	const arriving = new Set<Promise<void>>();
	// The folders whose list has been read, and the folder asked for last. Until that one is read, a line with no
	// recording has lost its voice; afterwards it simply has none.
	const read = new Set<string>();
	let wanted = '';
	// Lines waiting for a list: disposing ends the wait, so nothing speaks afterwards.
	const waiting = new Set<() => void>();
	// Clip bytes by url, fetched when the folder loads so a line plays the moment its beat starts.
	const clips = new Map<string, Promise<ArrayBuffer>>();

	const fetchClip = (url: string): Promise<ArrayBuffer> => {
		let p = clips.get(url);
		if (!p) {
			p = get(url).then((r) => {
				if (!r.ok) throw new Error(`lesson voice: ${url} is missing`);
				return r.arrayBuffer();
			});
			// A failed fetch is forgotten, so a flaky network costs one silent line, not the session.
			p.catch(() => clips.delete(url));
			clips.set(url, p);
		}
		return p;
	};

	const silent = cadenzaNarrator({ pace: PACE });
	const voiced = voicedNarrator({
		pace: PACE,
		audio,
		plansClip: true,
		synthesize: async (text) => {
			const line = lines.get(text);
			if (!line) throw new Error('lesson voice: no clip for this line');
			// A copy: Suono's decode detaches the buffer it is given, and a lesson replays.
			return (await fetchClip(line.url)).slice(0);
		},
	});

	const narrator: ClipNarrator = {
		voiced: true,
		unlock() {
			// Building the narrator unlocked once. A later lesson starts from a new gesture, and
			// unlocking there resumes a context iOS suspended while the tab was in the background.
			audio.unlock();
			if (wanted && !read.has(wanted)) void narrator.load(wanted);
		},
		async canSpeak() {
			// A browser that lets the sound go on says so within moments: the context runs and its clock moves.
			audio.unlock();
			const from = audio.clockMs();
			for (let i = 0; i < 20; i++) {
				await new Promise((r) => setTimeout(r, 50));
				if (audio.state() === 'running' && audio.clockMs() > from) return true;
			}
			return false;
		},
		load(dir: string): Promise<void> {
			wanted = dir;
			let p = folders.get(dir);
			if (!p) {
				const url = listUrl(base, dir);
				p = (warmed.get(url)?.catch(() => readList(get, url)) ?? readList(get, url))
					.then((m) => {
						for (const l of m.lines ?? []) {
							const url = `${base}/${dir}/${l.file}`;
							lines.set(l.text, { url, track: l.track });
							fetchClip(url).catch(() => {});
						}
						read.add(dir);
					})
					.catch(() => {
						// Offline, or a deploy without this folder: the lesson runs on captions, and the next
						// lesson asks again.
						folders.delete(dir);
					});
				folders.set(dir, p);
			}
			if (!read.has(dir)) {
				const reading = p;
				let late: ReturnType<typeof setTimeout> | undefined;
				const list = Promise.race([reading, new Promise<void>((done) => (late = setTimeout(done, LIST_WAIT_MS)))]).then(() => {
					clearTimeout(late);
					arriving.delete(list);
				});
				arriving.add(list);
			}
			return p;
		},
		has: (text: string) => lines.has(text),
		setPanStrength(strength: number) {
			panStrength = Math.max(0, Math.min(1, strength));
		},
		setPan(pan: number, glideMs?: number) {
			voiced.setPan?.(pan * panStrength, glideMs);
		},
		plan(text: string): CaptionTrack | null {
			// The recorded track is timed to the clip, so a word cue lands on the clip, not on the
			// estimate. A copy, because a caller may re-time what it is given.
			const line = lines.get(text);
			return line ? structuredClone(line.track) : (silent.plan?.(text) ?? null);
		},
		speak(text, o) {
			const say = () => {
				if (lines.has(text)) return voiced.speak(text, o);
				const quiet = silent.speak(text, o);
				if (wanted && !read.has(wanted)) queueMicrotask(() => o.signal.aborted || o.onUnheard?.());
				return quiet;
			};
			if (lines.has(text) || !arriving.size || o.signal.aborted) return say();
			// The caption is already up; the voice joins it when the list arrives.
			let handle: ReturnType<typeof say> | null = null;
			let over = false;
			let stop: () => void = () => {};
			const stopped = new Promise<void>((resolve) => {
				stop = () => {
					over = true;
					resolve();
				};
			});
			o.signal.addEventListener('abort', stop, { once: true });
			waiting.add(stop);
			const done = (async () => {
				while (!over && !lines.has(text) && arriving.size) await Promise.race([stopped, ...arriving]);
				o.signal.removeEventListener('abort', stop);
				waiting.delete(stop);
				if (over) return;
				handle = say();
				await handle.done;
			})();
			return {
				done,
				cancel() {
					stop();
					handle?.cancel();
				},
			};
		},
		dispose() {
			voiced.dispose?.();
			silent.dispose?.();
			if (ownsAudio) audio.dispose?.();
			lines.clear();
			clips.clear();
			folders.clear();
			arriving.clear();
			for (const stop of waiting) stop();
		},
	};
	return narrator;
}

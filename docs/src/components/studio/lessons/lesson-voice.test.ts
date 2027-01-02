// @vitest-environment jsdom
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { lineKey } from '../../../../../tools/lib/lesson-voice-key.mjs';
import { voiceListsVersion } from '../../../lib/voice-lists-version.mjs';
import { TOUR_FOLDERS, TOUR_VOICE } from '../tours/lines';
import { clipNarrator, type VoiceManifest, warmVoiceList } from './lesson-voice';
import { LESSON_LINES, SHARED_LINES, SHARED_VOICE_DIR } from './lines';

// Lessons speak from recorded clips (2026-10-05-studio-lessons.md §Voice). These pin the two
// promises that make that safe: every line a lesson can say has a CURRENT clip on disk — this is
// the check that fails when a line is added or reworded without re-recording — and the narrator
// plays the silent caption, never a wrong clip, for any line it has no clip for.

const VOICE_DIR = path.resolve(__dirname, '../../../../public/lesson-voice');
const RECORD = 'Run: node tools/record-lesson-voice.mjs';

const folders: Record<string, readonly string[]> = { [SHARED_VOICE_DIR]: Object.values(SHARED_LINES), ...TOUR_FOLDERS };
/** One voice for the whole Studio: every folder, tours and lessons alike, is recorded in the tour voice. */
const voice = TOUR_VOICE;
const voiceOf = (_dir: string) => voice;
for (const [id, lines] of Object.entries(LESSON_LINES)) folders[id] = Object.values(lines);

describe('the recorded lesson voice', () => {
	for (const [dir, lines] of Object.entries(folders)) {
		it(`${dir}: every line has a current clip, and no clip is left over`, () => {
			const file = path.join(VOICE_DIR, dir, 'voice.json');
			expect(fs.existsSync(file), `${dir} has no voice.json. ${RECORD}`).toBe(true);
			const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as VoiceManifest;
			const byText = new Map(manifest.lines.map((l) => [l.text, l]));
			for (const text of lines) {
				const entry = byText.get(text);
				expect(entry, `no clip for "${text}". ${RECORD}`).toBeDefined();
				// The key hashes the text with the voice settings: a mismatch is a clip recorded for
				// other words or another voice.
				expect(entry?.key, `stale clip for "${text}". ${RECORD}`).toBe(lineKey(text, voiceOf(dir) as never));
				expect(fs.existsSync(path.join(VOICE_DIR, dir, entry?.file ?? '')), `${entry?.file} is missing. ${RECORD}`).toBe(true);
			}
			const used = new Set(lines.map((t) => byText.get(t)?.file));
			const extra = fs.readdirSync(path.join(VOICE_DIR, dir)).filter((f) => f.endsWith('.mp3') && !used.has(f));
			expect(extra, `orphaned clips. ${RECORD}`).toEqual([]);
		});
	}

	it('no folder is left over from a lesson that is gone', () => {
		const dirs = fs.readdirSync(VOICE_DIR).filter((d) => fs.statSync(path.join(VOICE_DIR, d)).isDirectory());
		expect(dirs.filter((d) => !(d in folders)), RECORD).toEqual([]);
	});

	it('every track says only lines from lines.ts, so no line can miss its clip', () => {
		// Every lesson script in this folder (the catalog, the kit, the voice, the lines and the tests
		// are not tracks). A line must be a member of a lines.ts table: `say: X.key`. A quoted string,
		// a local variable or a conditional is a line the recorder cannot see.
		const notTracks = new Set(['catalog.ts', 'lesson-kit.ts', 'lesson-voice.ts', 'lines.ts']);
		const tracks = fs.readdirSync(__dirname).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !notTracks.has(f));
		expect(tracks.length).toBeGreaterThan(0);
		for (const f of tracks) {
			const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
			const bad = [...src.matchAll(/\b(say|missing)\s*[:,}]\s*([^,}\n]*)/g)].map((m) => m[0]).filter((m) => !/^(say|missing):\s*[A-Za-z_]\w*\.\w+\s*$/.test(m.trim()));
			expect(bad, `${f} says a line that is not in lines.ts`).toEqual([]);
		}
	});
});

/** A fetch over an in-memory folder, counting what was asked for. */
function fakeFetch(files: Record<string, unknown>) {
	const asked: string[] = [];
	const get = vi.fn(async (url: string) => {
		asked.push(url);
		const body = files[url];
		return {
			ok: body !== undefined,
			json: async () => body,
			arrayBuffer: async () => new ArrayBuffer(8),
		};
	});
	return { get, asked };
}

const TRACK = { duration: 1000, cues: [{ start: 0, end: 1000, words: [{ display: 'Click', spoken: 'Click', start: 0, end: 400 }, { display: 'PDF.', spoken: 'PDF.', start: 400, end: 1000 }] }] };

describe('clipNarrator', () => {
	const manifest = { voice: {}, bytes: 8, lines: [{ key: 'k', text: 'Click PDF.', file: 'k.mp3', bytes: 8, speechMs: 1000, leadMs: 46, track: TRACK }] };

	it('loads a folder, prefetches its clips, and plans a recorded line from its clip-timed track', async () => {
		const { get, asked } = fakeFetch({ '/v/a/voice.json': manifest });
		const n = clipNarrator({ base: '/v', fetch: get });
		await n.load('a');
		expect(asked).toEqual(['/v/a/voice.json', '/v/a/k.mp3']);
		expect(n.plan?.('Click PDF.')).toEqual(TRACK);
		n.dispose?.();
	});

	it('plans an unrecorded line from the estimate, and speaks it without fetching anything', async () => {
		const { get, asked } = fakeFetch({ '/v/a/voice.json': manifest });
		const n = clipNarrator({ base: '/v', fetch: get, audio: undefined });
		await n.load('a');
		asked.length = 0;
		const plan = n.plan?.('Something else entirely.');
		expect(plan?.duration).toBeGreaterThan(0);
		const ac = new AbortController();
		const h = n.speak('Something else entirely.', { signal: ac.signal });
		ac.abort();
		await h.done;
		expect(asked).toEqual([]);
		n.dispose?.();
	});

	it('a folder that fails to load leaves its lines silent and can be retried', async () => {
		const { get, asked } = fakeFetch({});
		const n = clipNarrator({ base: '/v', fetch: get });
		await expect(n.load('gone')).resolves.toBeUndefined();
		expect(n.plan?.('Click PDF.')?.cues[0].words[0].start).toBe(0);
		await n.load('gone');
		expect(asked.filter((u) => u.endsWith('voice.json'))).toHaveLength(2);
		n.dispose?.();
	});

	// The tour starts after 2.5 s whether or not its clip list is here. On a slow connection the list came later
	// (5.3 s on a busy iPhone Simulator, #4909), and the first line, the one that says the product's name, was silent.
	it('a list fetched ahead of the press is used, not fetched again, and one that failed is', async () => {
		const { get, asked } = fakeFetch({ '/w/a/voice.json': manifest });
		warmVoiceList('a', { base: '/w', fetch: get });
		warmVoiceList('a', { base: '/w', fetch: get });
		warmVoiceList('b', { base: '/w', fetch: get });
		const n = clipNarrator({ base: '/w', fetch: get });
		await Promise.all([n.load('a'), n.load('b')]);
		expect(n.has('Click PDF.')).toBe(true);
		expect(asked.filter((u) => u === '/w/a/voice.json')).toHaveLength(1);
		expect(asked.filter((u) => u === '/w/b/voice.json')).toHaveLength(2);
		n.dispose?.();
	});

	it('new recordings are asked for at a new address, which no browser has saved', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-'));
		const write = (file: string) => {
			fs.mkdirSync(path.join(dir, 'a'), { recursive: true });
			fs.writeFileSync(path.join(dir, 'a', 'voice.json'), JSON.stringify({ lines: [{ text: 'Click PDF.', file }] }));
			return voiceListsVersion(dir);
		};
		const first = write('k.mp3');
		expect(write('k.mp3'), 'the same recordings keep their address').toBe(first);
		expect(write('k2.mp3')).not.toBe(first);
		fs.rmSync(dir, { recursive: true });
		vi.stubGlobal('__FEYBON_VOICE_LISTS__', 'abc123');
		const asked: string[] = [];
		const get = async (url: string) => {
			asked.push(url);
			return { ok: true, json: async () => ({ lines: [] }), arrayBuffer: async () => new ArrayBuffer(0) };
		};
		warmVoiceList('c', { base: '/x', fetch: get });
		const n = clipNarrator({ base: '/x', fetch: get });
		await Promise.all([n.load('c'), n.load('d')]);
		vi.unstubAllGlobals();
		expect(asked).toEqual(['/x/c/voice.json?v=abc123', '/x/d/voice.json?v=abc123']);
		n.dispose?.();
	});

	it('offline, a list saved before the last release still speaks', async () => {
		const match = vi.fn(async () => new Response(JSON.stringify({ lines: [{ text: 'Click PDF.', file: 'k.mp3' }] })));
		vi.stubGlobal('caches', { match });
		const offline = async () => Promise.reject(new TypeError('offline'));
		const n = clipNarrator({ base: '/x', fetch: offline });
		await n.load('e');
		expect(n.has('Click PDF.')).toBe(true);
		expect(match).toHaveBeenCalledWith(expect.stringContaining('/x/e/voice.json'), { ignoreSearch: true });
		vi.unstubAllGlobals();
		n.dispose?.();
	});

	/** A sound stage that plays nothing and says each time it would have. */
	const fakeAudio = (onPlay: () => void = () => {}) =>
		({
			unlock: () => {},
			clockMs: () => 0,
			decode: async () => ({ durationMs: 1000 }),
			play: () => {
				onPlay();
				return { done: Promise.resolve({}), stop: () => {}, setPan: () => {} };
			},
		}) as never;
	describe('a line whose clip list is still on its way', () => {
		const setup = () => {
			let arrive: (ok: boolean) => void = () => {};
			const list = new Promise<boolean>((r) => {
				arrive = r;
			});
			const { get } = fakeFetch({ '/v/a/voice.json': manifest, '/v/a/k.mp3': {} });
			const played: number[] = [];
			const audio = fakeAudio(() => played.push(1));
			const slow = async (url: string) => (url.endsWith('voice.json') && !(await list) ? get('/v/missing') : get(url));
			const n = clipNarrator({ base: '/v', audio, fetch: slow });
			void n.load('a');
			return { n, played, arrive };
		};

		it('waits for the list and is then heard', async () => {
			const { n, played, arrive } = setup();
			const h = n.speak('Click PDF.', { signal: new AbortController().signal });
			expect(played).toHaveLength(0);
			arrive(true);
			await h.done;
			expect(played).toHaveLength(1);
			n.dispose?.();
		});

		it('is never heard once the run has stopped', async () => {
			const { n, played, arrive } = setup();
			const ac = new AbortController();
			const h = n.speak('Click PDF.', { signal: ac.signal });
			ac.abort();
			await h.done;
			arrive(true);
			await n.load('a');
			expect(played).toHaveLength(0);
			n.dispose?.();
		});

		it('is never heard once it was cancelled, or the narrator was disposed', async () => {
			for (const end of ['cancel', 'dispose'] as const) {
				const { n, played, arrive } = setup();
				const h = n.speak('Click PDF.', { signal: new AbortController().signal });
				if (end === 'cancel') h.cancel();
				else n.dispose?.();
				arrive(true);
				await h.done;
				expect(played, end).toHaveLength(0);
				n.dispose?.();
			}
		});

		it('a list that failed is reported, and getting ready again reads it and speaks', async () => {
			const files: Record<string, unknown> = { '/v/a/k.mp3': {} };
			const { get } = fakeFetch(files);
			const played: number[] = [];
			const audio = fakeAudio(() => played.push(1));
			const n = clipNarrator({ base: '/v', audio, fetch: get });
			await n.load('a');
			const ac = new AbortController();
			await new Promise<void>((onUnheard) => void n.speak('Click PDF.', { signal: ac.signal, onUnheard }));
			ac.abort();
			files['/v/a/voice.json'] = manifest;
			n.unlock();
			const onUnheard = vi.fn();
			await n.speak('Click PDF.', { signal: new AbortController().signal, onUnheard }).done;
			expect(played).toHaveLength(1);
			expect(onUnheard).not.toHaveBeenCalled();
			n.dispose?.();
		});

		it('of two folders, the first that failed is reported and read again too', async () => {
			const files: Record<string, unknown> = { '/v/a/k.mp3': {}, '/v/b/voice.json': { lines: [] } };
			const { get } = fakeFetch(files);
			const audio = fakeAudio();
			const n = clipNarrator({ base: '/v', audio, fetch: get });
			await Promise.all([n.load('a'), n.load('b')]);
			const ac = new AbortController();
			await new Promise<void>((onUnheard) => void n.speak('Click PDF.', { signal: ac.signal, onUnheard }));
			ac.abort();
			files['/v/a/voice.json'] = manifest;
			n.unlock();
			await vi.waitFor(() => expect(n.has('Click PDF.')).toBe(true));
			n.dispose?.();
		});

		it('a clip that failed is reported; a line that never had one, and a line the run ended, are not', async () => {
			const { get } = fakeFetch({ '/v/a/voice.json': manifest });
			const audio = { unlock: () => {}, clockMs: () => 0 } as never;
			const n = clipNarrator({ base: '/v', audio, fetch: get });
			await n.load('a');
			const onUnheard = vi.fn();
			const ended = new AbortController();
			const h = n.speak('Click PDF.', { signal: ended.signal, onUnheard });
			ended.abort();
			await h.done;
			const ac = new AbortController();
			n.speak('No recording of this.', { signal: ac.signal, onUnheard });
			await Promise.resolve();
			expect(onUnheard).not.toHaveBeenCalled();
			ac.abort();
			await n.speak('Click PDF.', { signal: new AbortController().signal, onUnheard }).done;
			expect(onUnheard).toHaveBeenCalledTimes(1);
			n.dispose?.();
		});

		it('goes on without a voice when the list fails, or takes too long', async () => {
			vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] });
			try {
				for (const fails of [true, false]) {
					const { n, played, arrive } = setup();
					let over = false;
					void n.speak('Click PDF.', { signal: new AbortController().signal }).done.then(() => {
						over = true;
					});
					if (fails) arrive(false);
					await vi.advanceTimersByTimeAsync(fails ? 5_000 : 15_000);
					expect(over).toBe(true);
					expect(played).toHaveLength(0);
					n.dispose?.();
				}
			} finally {
				vi.useRealTimers();
			}
		});
	});
});

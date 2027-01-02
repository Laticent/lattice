// @critical: present: details and narration
// Read-aloud transport-edge regression test (NIGHTLY — real WebAudio, so it can't run per-PR/jsdom).
//
// WHY a bespoke harness and not the real Present UI: these edges exercise the read-aloud HOOK's
// transport STATE MACHINE (pause/resume, barge-in, mute→estimate, slide-nav teardown, synth-failed→
// silent), driving a real Suono stage + sequence over a real AudioContext. The Present UI mutes voice
// by default and gates the clocked path behind an OpenRouter connection — unmute+mock-TTS+deep
// caption selectors would be heavy and flaky and wouldn't test anything more of the hook. So we mount
// the REAL `useReadAloud` hook (bundled with esbuild) with only the byte SOURCE stubbed (a real 220ms
// WAV via `voice-stub.mjs`), and drive it with real <button> clicks (trusted gestures that unlock the
// AudioContext). Everything under test — the hook's RAF/mode logic, Suono's scheduler + decode + play
// + the latency-compensated clock — is production code. Fixtures: docs/e2e/read-aloud-harness/.

import fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HARNESS = path.join(HERE, 'read-aloud-harness');
const REPO = path.resolve(HERE, '..', '..');
const SRC = path.join(REPO, 'docs', 'src');

let server: Server;
let baseURL = '';
let outDir = '';

// Trusted gestures aside, resume the context without a user-gesture gate so estimate/silent paths
// (mute, synth-failed) tick freely in headless CI.
test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

// The hook's transport state machine is viewport-independent — run it once (desktop), not ×3.
// biome-ignore lint/correctness/noEmptyPattern: Playwright's beforeEach requires the fixtures object as the first param; we need none, only testInfo.
test.beforeEach(({}, testInfo) => {
	test.skip(testInfo.project.name !== 'desktop', 'read-aloud hook test is viewport-independent');
});

test.beforeAll(async () => {
	// Bundle the REAL hook + real Suono, aliasing only the byte source to the stub. Built at test time
	// (never committed — HARD RULE #2) so it can't go stale against read-aloud.ts / Suono.
	const esbuild = await import('esbuild');
	outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ra-harness-'));
	const tryExt = (b: string) => {
		for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}.js`, `${b}.mjs`, path.join(b, 'index.ts'), path.join(b, 'index.tsx'), path.join(b, 'index.js')])
			if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
		return null;
	};
	await esbuild.build({
		entryPoints: [path.join(HARNESS, 'harness.tsx')],
		bundle: true, format: 'esm', outfile: path.join(outDir, 'bundle.js'),
		jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, tsconfigRaw: '{}', logLevel: 'error',
		plugins: [{
			name: 'ra-alias', setup(b) {
				// Pin React to docs/node_modules (one copy — else hooks throw "null useRef").
				b.onResolve({ filter: /^(react|react-dom)(\/.*)?$/ }, (a) => {
					const r = tryExt(path.join(REPO, 'docs', 'node_modules', a.path)) || tryExt(path.join(REPO, 'docs', 'node_modules', a.path, 'index'));
					return r ? { path: r } : null;
				});
				b.onResolve({ filter: /^@\// }, (a) => {
					if (a.path === '@/playground/voice-model.js') return { path: path.join(HARNESS, 'voice-stub.mjs') };
					const r = tryExt(path.join(SRC, a.path.replace(/^@\//, '')));
					return r ? { path: r } : null;
				});
			},
		}],
	});
	fs.copyFileSync(path.join(HARNESS, 'index.html'), path.join(outDir, 'index.html'));
	// The harness is exactly two static files (the single esbuild bundle + its host page). Map the
	// request URL through a fixed ALLOWLIST rather than joining it into a path — a request URL is
	// attacker-controlled in the general case, so letting it reach the filesystem is a path-traversal
	// sink (CodeQL js/path-injection). An allowlist means no user data ever becomes a path.
	const FILES: Record<string, { name: string; type: string }> = {
		'/': { name: 'index.html', type: 'text/html' },
		'/index.html': { name: 'index.html', type: 'text/html' },
		'/bundle.js': { name: 'bundle.js', type: 'text/javascript' },
	};
	server = createServer((req, res) => {
		const urlPath = (req.url || '/').split('?')[0];
		const entry = FILES[urlPath];
		if (!entry) {
			res.writeHead(404);
			res.end('nf');
			return;
		}
		fs.readFile(path.join(outDir, entry.name), (e, buf) => {
			if (e) {
				res.writeHead(404);
				res.end('nf');
			} else {
				res.writeHead(200, { 'content-type': entry.type });
				res.end(buf);
			}
		});
	});
	await new Promise<void>((r) => server.listen(0, r));
	baseURL = `http://127.0.0.1:${(server.address() as { port: number }).port}/index.html`;
});

test.afterAll(async () => {
	await new Promise<void>((r) => server?.close(() => r()));
	if (outDir) fs.rmSync(outDir, { recursive: true, force: true });
});

type RA = { playing: boolean; rung: string | null; cue: number; word: number; progress: number; cues: number; finished: number; mode: 'audio' | 'silent' | null };
const ra = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as { __RA: () => RA }).__RA());
/**
 * Wait for the page to paint `n` animation frames. The hook's highlight tick is a requestAnimationFrame loop, so
 * "the cue did not move across 24 frames" means the tick had 24 chances to move it and did not. Frames, not
 * milliseconds: a loaded box paints them slower, which only makes the absence check stricter.
 */
const frames = (page: import('@playwright/test').Page, n: number) =>
	page.evaluate((count) => new Promise<void>((done) => {
		let left = count;
		const step = () => (--left <= 0 ? done() : requestAnimationFrame(step));
		requestAnimationFrame(step);
	}), n);

/**
 * Press Pause in the frame the highlight first reaches cue `n` while playing, from inside the page, and return the
 * state it was pressed on. A cue lasts one clip (~13 frames, ~220 ms), shorter than `expect.poll`'s later intervals,
 * so polling for "playing on cue n" from the test can step over the whole cue and see only the finished read (nightly
 * 50039821874); and a pause sent from the test lands wherever the read has got to by then, the last cue included.
 * Checked every frame, the cue cannot be missed and the pause lands on it.
 */
async function pauseAtCue(page: import('@playwright/test').Page, n: number, timeoutMs = 4000): Promise<RA> {
	return page.evaluate(
		([cue, ms]) =>
			new Promise<RA>((done, fail) => {
				// Looked up every frame: the harness reassigns `__RA` on each render, so a held copy reads a stale one.
				const probe = () => (window as unknown as { __RA: () => RA }).__RA();
				const deadline = performance.now() + ms;
				const step = () => {
					const s = probe();
					if (s.playing && s.cue >= cue) {
						(document.getElementById('pause') as HTMLButtonElement).click();
						done(s);
					} else if (performance.now() > deadline) fail(new Error(`never playing on cue ${cue} in ${ms} ms; last: ${JSON.stringify(s)}`));
					else requestAnimationFrame(step);
				};
				step();
			}),
		[n, timeoutMs] as const,
	);
}

/** Every AudioContext the page makes, so a failure can say what the audio clock was doing. */
function keepAudioContexts() {
	const Native = window.AudioContext;
	if (!Native) return;
	const all: AudioContext[] = [];
	(window as unknown as { __actx: AudioContext[] }).__actx = all;
	window.AudioContext = class extends Native {
		constructor(...args: ConstructorParameters<typeof AudioContext>) {
			super(...args);
			all.push(this);
		}
	};
}
const audioState = (page: import('@playwright/test').Page) =>
	page
		.evaluate(() => ((window as unknown as { __actx?: AudioContext[] }).__actx ?? []).map((c) => `${c.state}@${c.currentTime.toFixed(2)}s`).join(', ') || 'none made')
		.catch((e) => `unreadable (${(e as Error).message})`);

async function open(page: import('@playwright/test').Page, fail = false) {
	await page.addInitScript(keepAudioContexts);
	await page.addInitScript((f) => { (globalThis as unknown as { __FAIL: boolean }).__FAIL = f; }, fail);
	await page.goto(baseURL);
	await page.waitForFunction(() => typeof (window as unknown as { __RA?: unknown }).__RA === 'function');
}
/** Poll until `pred(state)` holds and return THAT state; fails with the last state seen if it never does.
 *  The message is built AFTER the poll gives up: as an `expect.poll` message it was built before the first poll, so
 *  nightly run 47452132610 printed the state just after Resume as "last" and hid what the clock did for 4 s. It also
 *  names each AudioContext's state and time, to tell a stalled audio clock from a slow one. */
async function until(page: import('@playwright/test').Page, pred: (s: RA) => boolean, timeoutMs = 9000): Promise<RA> {
	let s = await ra(page);
	const first = s;
	try {
		await expect.poll(async () => pred((s = await ra(page))), { timeout: timeoutMs }).toBe(true);
	} catch (e) {
		// The poll's own error first: a timeout reads as one, and a page that crashed or navigated mid-poll is named as
		// itself rather than as a timeout.
		throw new Error(`${(e as Error).message}\nread-aloud state in ${timeoutMs} ms: first: ${JSON.stringify(first)}; last: ${JSON.stringify(s)}; audio contexts: ${await audioState(page)}`, { cause: e });
	}
	return s;
}

test('read-aloud: resolves the clocked path and reads to onFinish', async ({ page }) => {
	await open(page);
	await page.click('#play');
	expect((await ra(page)).rung).toBe('openrouter-tts'); // Suono clocked path engaged
	const done = await until(page, (s) => s.finished >= 1);
	expect(done.finished).toBe(1);
	expect(done.cues).toBe(4);
});

test('read-aloud: pause halts the highlight, resume RE-ARMS and reads to the end', async ({ page }) => {
	// Guards the two device bugs (IMG_2978): the highlight must FREEZE on pause (no pop-inducing
	// context state churn) and, crucially, RESUME must play on — Suono re-arms a fresh source from the
	// paused offset rather than leaning on the context to un-freeze a suspended clip (which silently
	// drops audio on iOS/Safari: "captions resume but the audio doesn't"). Headless has no audible
	// output, so we prove resume via the clock advancing past the paused cue and the read completing
	// exactly once — the audible pop/again is device-only (verified separately on the #950 preview).
	await open(page);
	await page.click('#play');
	await pauseAtCue(page, 1); // into the read, with cues left to move past
	const a = await ra(page);
	expect(a.playing).toBe(false);
	expect(a.cue).toBeLessThan(a.cues - 1);
	await frames(page, 24); // a running clock moves the cue inside one clip (~13 frames); 24 is two clips' worth
	const b = await ra(page);
	expect(b.cue).toBe(a.cue); // frozen — the clock is paused while stopped
	expect(b.word).toBe(a.word);
	// Resume → the highlight must move PAST where it froze (the re-armed source is driving the clock). Watched
	// every frame and paused in the frame it gets there, which is also the SECOND pause/resume cycle mid-read:
	// the paused offset must accrue, not reset (multi-cycle).
	await page.click('#play');
	const moved = await pauseAtCue(page, a.cue + 1);
	expect(moved.cue).toBeGreaterThan(a.cue);
	const c = await ra(page);
	expect(c.playing).toBe(false);
	await frames(page, 24);
	expect((await ra(page)).cue).toBe(c.cue); // frozen again
	await page.click('#play');
	// …and it still reaches the end exactly once (no double-fire from a stale re-armed run).
	expect((await until(page, (s) => s.finished >= 1)).finished).toBe(1);
});

test('read-aloud: barge-in (re-play mid-read) restarts cleanly and completes once', async ({ page }) => {
	await open(page);
	await page.click('#play');
	await until(page, (s) => s.cue >= 2); // deep into the first read
	await page.click('#play'); // barge-in
	// It must restart: within a moment the highlight is back at cue 0…
	const restarted = await until(page, (s) => s.cue === 0 && s.playing, 2000);
	expect(restarted.cue).toBe(0);
	// …and the fresh run completes (exactly one more onFinish, no double-fire from a stale run).
	expect((await until(page, (s) => s.finished >= 1)).finished).toBe(1);
});

test('read-aloud: mute mid-slide falls to the silent estimate and still completes', async ({ page }) => {
	await open(page);
	await page.click('#play');
	await until(page, (s) => s.cue >= 1);
	await page.click('#mute'); // mid-read → stop audio, continue captions on the wall-clock estimate
	// Estimate mode is slower than the clips, so allow a longer window; it must reach the end.
	expect((await until(page, (s) => s.finished >= 1, 12000)).finished).toBe(1);
});

test('read-aloud: UNMUTE mid-slide resumes the clocked audio on THIS slide (not the next)', async ({ page }) => {
	// The device expectation (IMG_2982): "i unmute, i press play, the slide is read, i mute then
	// unmute — i expect the sound to return and be heard." So an unmute mid-read must flip the loop
	// back to the CLOCKED audio path on the current slide, not stay on the silent estimate until the
	// next slide. (Audible output is device-only; here we prove the path via mode: audio → silent → audio.)
	await open(page);
	await page.click('#play');
	expect((await until(page, (s) => s.mode === 'audio')).mode).toBe('audio'); // clocked read engaged
	await until(page, (s) => s.cue >= 1); // into the read
	await page.click('#mute'); // → silent estimate (paid TTS stopped)
	expect((await until(page, (s) => s.mode === 'silent')).mode).toBe('silent');
	await page.click('#unmute'); // → must RESUME clocked audio on this slide
	expect((await until(page, (s) => s.mode === 'audio', 4000)).mode).toBe('audio');
	// …and it still reaches the end exactly once (the resumed run completes; no double-fire).
	expect((await until(page, (s) => s.finished >= 1)).finished).toBe(1);
});

test('read-aloud: mute → pause → UNMUTE (deferred) → resume brings the audio back on this slide', async ({ page }) => {
	// The unmute lands while PAUSED, so it can't resume immediately — it must DEFER to the next play(),
	// which re-engages the clocked audio (else the slide stays silent on the estimate — checker Finding A).
	await open(page);
	await page.click('#play');
	await until(page, (s) => s.mode === 'audio');
	await until(page, (s) => s.cue >= 1);
	await page.click('#mute'); // → silent estimate
	await until(page, (s) => s.mode === 'silent');
	await page.click('#pause'); // pause the estimate
	expect((await ra(page)).playing).toBe(false);
	await page.click('#unmute'); // unmute WHILE PAUSED — deferred, not immediate
	await page.click('#play'); // resume → must re-engage clocked audio
	expect((await until(page, (s) => s.mode === 'audio', 4000)).mode).toBe('audio');
	expect((await until(page, (s) => s.finished >= 1)).finished).toBe(1);
});

test('read-aloud: pause → MUTE (while paused) → play stays SILENT (no audible resume while muted)', async ({ page }) => {
	// Muting while PAUSED must suppress the paused-but-live audio — else play() resumes it audibly while
	// the UI shows muted (checker finding). After the mute the mode must stay 'silent' through resume.
	await open(page);
	await page.click('#play');
	await until(page, (s) => s.mode === 'audio');
	await until(page, (s) => s.cue >= 1);
	await page.click('#pause');
	expect((await ra(page)).playing).toBe(false);
	await page.click('#mute'); // mute WHILE PAUSED (the RAF probe is frozen while paused, so assert after resume)
	const paused = await ra(page);
	await page.click('#play'); // resume — must come back on the silent estimate, NOT re-engage clocked audio
	// The signal that the resumed tick has run: it moved the highlight past where the pause froze it. An audible
	// resume flips the mode on its first tick, long before the estimate reaches the next sentence.
	const resumed = await until(page, (s) => s.playing && s.cue > paused.cue);
	expect(resumed.mode).toBe('silent'); // an audible resume would have flipped mode back to 'audio'
	expect((await until(page, (s) => s.finished >= 1)).finished).toBe(1);
});

test('read-aloud: play while MUTED (Present default), then unmute mid-slide, engages audio here', async ({ page }) => {
	// Present opens Voice muted by default, so "play muted → unmute" is the common path (checker
	// Finding B). Starting muted must still let a later unmute engage the clocked audio on THIS slide.
	await open(page);
	await page.click('#mute'); // mute BEFORE play → the slide starts on the silent estimate
	await page.click('#play');
	await until(page, (s) => s.cue >= 1); // estimate running (arming resolved)
	expect((await ra(page)).mode).toBe('silent'); // not audio yet — muted
	await page.click('#unmute'); // → engage clocked audio on this slide
	expect((await until(page, (s) => s.mode === 'audio', 4000)).mode).toBe('audio');
	expect((await until(page, (s) => s.finished >= 1)).finished).toBe(1);
});

test('read-aloud: slide-nav mid-read tears down cleanly (new track, no ghost highlight)', async ({ page }) => {
	await open(page);
	await page.click('#play');
	await until(page, (s) => s.cue >= 1);
	await page.click('#nav'); // change the text → new slide
	// Poll for the SETTLED post-nav state: the new track loaded AND playback torn down. (The track
	// swap and the active-reset land on separate React commits, so an intermediate frame can show the
	// new cues with the old active still briefly set — wait for both before asserting no-ghost.)
	const after = await until(page, (s) => s.cues === 2 && !s.playing, 2000);
	expect(after.cues).toBe(2); // the new 2-sentence track loaded
	expect(after.playing).toBe(false); // nav stops playback
	expect(after.cue).toBe(-1); // no ghost highlight from the old slide
});

test('read-aloud: every synth failing falls to the silent estimate (highlight never hangs)', async ({ page }) => {
	await open(page, /* fail */ true); // synthOne returns null bytes for every sentence
	await page.click('#play');
	// No audio ever lands (audioBase stays null) → the run's terminal flips mode to the estimate,
	// which drives the highlight to the end. It must NOT hang.
	const done = await until(page, (s) => s.finished >= 1, 12000);
	expect(done.finished).toBe(1);
});

test('read-aloud: the voice is pinned for the whole read — a mid-read pref change does not switch it', async ({ page }) => {
	// The reported symptom was a slide read in English and then in another language. `synthOne`
	// re-resolved the rung AND the voice pref per SENTENCE, and the two rungs read different prefs,
	// so anything that changed the pref mid-read (the on-device model finishing its download, a key
	// arriving, a second tab writing the pref) switched the speaking voice between one sentence and
	// the next. The hook now resolves the voice once per read and passes it down.
	//
	// Measured on the real Studio against `main`'s modules: one slide's read put `af_heart` AND
	// `if_sara` on the wire, `if_sara` five times, interleaved. Here the stub records the `voice` it
	// is handed for each sentence, and the pref is flipped while the read is in flight.
	await open(page);
	// The stub flips the pref from inside its FIRST synth call, so the change is guaranteed to
	// land between sentence 1 and sentence 2 of this read. Flipping from the test on `cue >= 1`
	// does not: at 220ms a clip, Suono produces every sentence before the first cue ends, and
	// the test then passes against the regression it exists for — measured, it did.
	await page.evaluate(() => {
		(globalThis as unknown as { __VOICE_FLIP_AFTER: number }).__VOICE_FLIP_AFTER = 1;
	});
	await page.click('#play');
	const done = await until(page, (s) => s.finished >= 1, 12000);
	expect(done.finished).toBe(1);

	const calls = await page.evaluate(() => (globalThis as unknown as { __SYNTH_CALLS?: { voice: string | null }[] }).__SYNTH_CALLS ?? []);
	expect(calls.length).toBeGreaterThan(1); // the read has to have spanned the flip to prove anything
	expect([...new Set(calls.map((c) => c.voice))]).toEqual(['v']); // one identity, start to finish
});

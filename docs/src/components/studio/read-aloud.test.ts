import { act, renderHook } from '@testing-library/react';
import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTrack } from '@/lib/cadenza';
import { loadCalibration, recordObservation, resetCalibration } from '@/playground/readaloud-calibration';
import { bakeClipKeys, GUIDE_LEAD_MAX_MS, GUIDE_LEAD_MS, GUIDE_SETTLE_MS, guideCueFor, guideLeadFor, PREPARE_WAIT_MS, previewTtsVoice, SYNC_LEAD_MS, setRoomClipSource, slideToSpeech, synthBakeClip, useReadAloud } from './read-aloud';

// The audio backend is now a Suono stage + sequence (not voice.speak). Two stubs:
//   • the voice model — SYNTHESIZES bytes (synthOne, fed to the sequence's produce, never invoked
//     here) and exposes the label/pref getters play() reads. Default rung 'silent' → the wall-clock
//     estimate carries the highlight, no clocked audio path.
//   • the Suono stage — spies its unlock (the iOS gesture handshake), exposes a controllable
//     clockMs(), and has sequence() CAPTURE the onItemStart/onState callbacks so a test can drive a
//     measured onset (the re-anchor + calibration fold) and returns inert transport spies.
const { unlockSpy, synthSampleSpy, voiceState, stageCtl } = vi.hoisted(() => ({
	unlockSpy: vi.fn(),
	// Typed with its real parameter (not `async () => ...`, a zero-arg
	// signature) so `synthSampleSpy.mock.calls[0][0]` below has a real
	// element type — a bare `vi.fn(async () => ...)` infers `mock.calls` as
	// `[][]`, and indexing a length-0 tuple is a `tsc --noEmit` error the
	// esbuild-transformed `vitest run` never catches (caught live in CI).
	// voice-model is byte-source-only now: the Voice-tab preview SYNTHESIZES bytes here; read-aloud
	// plays them on the (mocked) Suono stage. So the speed-clamp assertions read synthSample's args.
	synthSampleSpy: vi.fn(async (_o: { rung: 'openrouter' | 'kokoro'; voice?: string; model?: string; speed?: number }) => ({ ok: true, bytes: {} as unknown as Blob, key: 'sample-key' })),
	// `gate` and `created` exist for the arming-window test below; every other test
	// leaves `gate` null and the stub behaves exactly as it always did.
	//   · gate    — when set, `createVoiceModel` returns a promise that resolves to the
	//               model only once the gate does, so a test can hold the voice load in
	//               flight for as long as it needs.
	//   · created — how many times `createVoiceModel` has been called, so a test can
	//               assert the voice load has actually STARTED rather than infer it from
	//               elapsed time (see the arming-window test for why that matters).
	voiceState: { rung: 'silent' as string, gate: null as Promise<void> | null, created: 0, synthCalls: 0, prepare: null as Promise<boolean> | null },
	stageCtl: {
		clockMs: 0,
		state: 'running' as 'none' | 'suspended' | 'running',
		onItemStart: null as null | ((e: { index: number; onsetMs: number; durationMs: number }) => void),
		onState: null as null | ((e: { playing: boolean; index: number; error?: string; aborted?: boolean }) => void),
		onStarve: null as null | ((starving: boolean) => void),
		produce: null as null | ((s: string, o: { signal: AbortSignal }) => Promise<unknown>),
		keyOf: null as null | ((s: string) => string),
		produceTimeoutMs: null as null | number,
		play: vi.fn(),
		pause: vi.fn(),
		resume: vi.fn(),
		stop: vi.fn(),
	},
}));
vi.mock('@/lib/suono', () => ({
	createStage: () => ({
		unlock: unlockSpy,
		clockMs: () => stageCtl.clockMs,
		state: () => stageCtl.state,
		latencyMs: () => 0,
		suspend() {},
		resume() {},
		stopAll() {},
		dispose() {},
		decode: async () => ({ durationMs: 0, buffer: {} }),
		play: () => ({ stop() {}, done: Promise.resolve({ ok: true }) }),
		sequence: (o: {
			produceTimeoutMs?: number;
			produce?: (s: string, o: { signal: AbortSignal }) => Promise<unknown>;
			keyOf?: (s: string) => string;
			onItemStart?: (e: { index: number; onsetMs: number; durationMs: number }) => void;
			onState?: (e: { playing: boolean; index: number; error?: string; aborted?: boolean }) => void;
			onStarve?: (starving: boolean) => void;
		}) => {
			stageCtl.onStarve = o.onStarve ?? null;
			stageCtl.onItemStart = o.onItemStart ?? null;
			stageCtl.onState = o.onState ?? null;
			stageCtl.produce = o.produce ?? null;
			stageCtl.keyOf = o.keyOf ?? null;
			stageCtl.produceTimeoutMs = o.produceTimeoutMs ?? null;
			return {
				play: stageCtl.play,
				pause: stageCtl.pause,
				resume: stageCtl.resume,
				stop: stageCtl.stop,
				playing: () => true,
				warm() {},
			};
		},
	}),
}));
// The file's voice-model stub, as a NAMED factory rather than an inline arrow.
//
// ONE describe below needs its OWN voice-model for one test (a constructor that
// throws), so it `vi.doMock`s over this one. What it must NOT do is `vi.doUnmock` to
// clean up: `doUnmock` drops the module's mock
// registration ENTIRELY — this hoisted `vi.mock` included — so the next dynamic
// `import('@/playground/voice-model.js')` resolves the REAL module. `read-aloud.ts`
// reaches voice-model only through dynamic imports (its `getVoice()` singleton at
// :203, `listTtsCatalog` at :1211, `listTtsModels` at :1249), so every later test
// that touches the top-level import silently ran against the real voice model.
// In declaration order that describe runs last and nothing observes the aftermath;
// under `--sequence.shuffle.tests` it can run first, which is #1814.
// Naming the factory lets it RESTORE it (`vi.doMock(path, voiceModelStub)`) instead.
//
// A SECOND describe used to `doMock` here too — the voice-arming-window one, which
// needed the model held behind a gate. It does not any more, and the reason is the
// race documented above that describe: parameterizing THIS stub (`voiceState.gate`)
// beats registering a second factory the dynamic import may or may not be served.
// A `function` declaration, so `vi.mock`'s hoisting still finds it.
function voiceModelStub() {
	return {
		createVoiceModel: () => {
			voiceState.created++;
			// A gate, when a test has set one, holds the voice load in flight — the same
			// shape a real `createVoiceModel` has (it resolves a model asynchronously).
			// Null for every other test, which then gets the model synchronously as before.
			return voiceState.gate ? voiceState.gate.then(() => voiceModel()) : voiceModel();
		},
	};
}
/** The stub voice model itself, split out so `voiceModelStub` can hand it back either
 *  synchronously or behind `voiceState.gate`. */
function voiceModel() {
	return {
		synthOne: async () => {
			voiceState.synthCalls++;
			return { rung: voiceState.rung, bytes: null, key: 'test-key' };
		},
		speakThis: () => {},
		warm: () => {},
		stop() {},
		pause() {},
		resume() {},
		rung: () => voiceState.rung,
		// Null: no preparation step (resolves at once, as `undefined`). A pending promise models a selected
		// voice still being made ready — an on-device model download that has not landed.
		prepareSelectedVoice: () => voiceState.prepare ?? Promise.resolve(true),
		orModel: () => 'test/model',
		orVoice: () => 'test-voice',
		// Empty kokoro voice → the resolved calibration key is voiceKeyOf('kokoro · ?') === 'kokoro'
		// (the label's non-alphanumerics collapse away), which the calibration tests below assert on.
		kokoroVoice: () => '',
		speedPref: () => 1,
		synthSample: synthSampleSpy,
		// The two explicit-identity entry points the webpage export bakes through. Recorded
		// rather than stubbed flat, so a test can see EXACTLY what the wrapper passed down.
		clipKeyFor: (o: Record<string, unknown>) => {
			clipKeyForCalls.push(o);
			return JSON.stringify([o.rung, o.model, o.voice, o.speed, o.text]);
		},
		synthFor: async (o: Record<string, unknown>) => {
			synthForCalls.push(o);
			return { ok: true, bytes: { size: 8 }, key: 'k' };
		},
	};
}
vi.mock('@/playground/voice-model.js', voiceModelStub);
const clipKeyForCalls: Record<string, unknown>[] = [];
const synthForCalls: Record<string, unknown>[] = [];

// slideToSpeech is the narration extractor — it turns a slide's Markdown into the
// readable prose the teleprompter highlights and the voice ladder speaks. Pure;
// no engine, no DOM.
describe('slideToSpeech — Markdown → readable narration', () => {
	it('drops the _class directive, keeps the prose', () => {
		const out = slideToSpeech('<!-- @meta{layout=kpi} -->\n\n## Revenue is up\n\nWe grew 40% this quarter.');
		expect(out).toContain('Revenue is up');
		expect(out).toContain('We grew 40% this quarter.');
		expect(out).not.toContain('_class');
		expect(out).not.toContain('##');
	});

	it('strips list markers, emphasis and inline code', () => {
		const out = slideToSpeech('- **Bold** point\n- a `code` token\n- plain item');
		expect(out).toContain('Bold point');
		expect(out).toContain('a code token');
		expect(out).not.toMatch(/[*`]/);
		expect(out).not.toMatch(/(^|\s)-\s/);
	});

	it('keeps the link label, drops the URL', () => {
		const out = slideToSpeech('See [the report](https://example.com/x) for detail.');
		expect(out).toContain('the report');
		expect(out).not.toContain('http');
	});

	it('skips fenced code blocks and background images entirely', () => {
		const out = slideToSpeech('Intro line.\n\n```js\nconst x = 1;\n```\n\n![bg](photo.jpg)\n\nClosing line.');
		expect(out).toContain('Intro line.');
		expect(out).toContain('Closing line.');
		expect(out).not.toContain('const x');
		expect(out).not.toContain('photo.jpg');
	});

	it('returns empty string for image-only / empty slides', () => {
		expect(slideToSpeech('![bg](a.svg)')).toBe('');
		expect(slideToSpeech('')).toBe('');
		expect(slideToSpeech('<!-- @meta{class=cover} -->')).toBe('');
	});

	it('punctuates list items and headings so they read as separate clauses', () => {
		const out = slideToSpeech('## Revenue grew\n\n- First stage\n- Second stage\n- Third stage');
		// Each structural line gets its own terminator — Cadenza's PAUSE_MS then
		// falls between them instead of one breathless run-on.
		expect(out).toBe('Revenue grew. First stage. Second stage. Third stage.');
	});

	it('does not double-punctuate a line that already ends in punctuation', () => {
		const out = slideToSpeech('## Where the flow drops off.\n\n- Grew 12%.\n- Flat, unchanged.');
		expect(out).toBe('Where the flow drops off. Grew 12%. Flat, unchanged.');
	});

	it('leaves plain paragraph continuations alone (no invented mid-sentence break)', () => {
		const out = slideToSpeech('We shipped the feature\nahead of schedule and under budget.');
		expect(out).toBe('We shipped the feature ahead of schedule and under budget.');
	});
});

// onFinish is the natural-end signal Present's autoplay chains on — it must fire when
// the word cursor walks off the end of the track, and NOT on a manual stop. Fake timers
// drive the requestAnimationFrame loop; rung 'silent' → the estimate clock runs it.
describe('useReadAloud — onFinish (autoplay chain signal)', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	/** Playing now, then, with the RAF clock walked well past the track's estimated duration, finished once. */
	async function expectReadToTheEnd(result: { current: ReturnType<typeof useReadAloud> }, onFinish: ReturnType<typeof vi.fn>) {
		expect(result.current.playing).toBe(true);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(12000);
		});
		expect(onFinish).toHaveBeenCalledTimes(1);
		expect(result.current.playing).toBe(false);
	}

	it('fires once when a slide is read to its natural end', async () => {
		const onFinish = vi.fn();
		const { result } = renderHook(() => useReadAloud('One. Two.', { onFinish }));
		act(() => result.current.play());
		await expectReadToTheEnd(result, onFinish);
	});

	// A Play that lands between a commit that rebuilt the track and that commit's passive effects (Present's
	// projection landing just after it opens, then a tap on Play). A layout effect is that gap, made exact: it runs
	// after the commit and before the effect that rebuilds the engine. The Play used to start the OLD engine,
	// which that effect then tore down: nothing read and the transport sat on Play.
	function usePlayInTheGap(text: string, onFinish: () => void, then?: (r: ReturnType<typeof useReadAloud>) => void) {
		const r = useReadAloud(text, { onFinish });
		const first = React.useRef(true);
		// biome-ignore lint/correctness/useExhaustiveDependencies: fires on the text change only, like the tap it stands for.
		React.useLayoutEffect(() => {
			if (first.current) {
				first.current = false;
				return;
			}
			r.play();
			then?.(r);
		}, [text]);
		return r;
	}

	it('a Play pressed before the new track\'s engine exists reads the new track to its end', async () => {
		const onFinish = vi.fn();
		const { result, rerender } = renderHook(({ text }) => usePlayInTheGap(text, onFinish), { initialProps: { text: 'One. Two.' } });
		rerender({ text: 'Three. Four.' });
		await expectReadToTheEnd(result, onFinish);
	});

	it('a held Play unlocks the audio inside the tap, before its engine exists', () => {
		let unlocksAtPlay = -1;
		const { rerender } = renderHook(({ text }) => usePlayInTheGap(text, vi.fn(), () => (unlocksAtPlay = unlockSpy.mock.calls.length)), { initialProps: { text: 'One. Two.' } });
		unlockSpy.mockClear();
		rerender({ text: 'Three. Four.' });
		// Counted in the same layout effect as the Play, before the passive effect that builds the engine.
		expect(unlocksAtPlay).toBeGreaterThan(0);
	});

	it('a Pause before that held Play starts forgets it: nothing reads', async () => {
		const onFinish = vi.fn();
		const { result, rerender } = renderHook(({ text }) => usePlayInTheGap(text, onFinish, (r) => r.pause()), { initialProps: { text: 'One. Two.' } });
		rerender({ text: 'Three. Four.' });
		expect(result.current.playing).toBe(false);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(12000);
		});
		expect(onFinish).not.toHaveBeenCalled();
		// And the next Play is a fresh one, not a resume of a read that never started.
		act(() => result.current.play());
		expect(result.current.playing).toBe(true);
	});

	it('does NOT fire on a manual stop mid-read', async () => {
		const onFinish = vi.fn();
		const { result } = renderHook(() => useReadAloud('One. Two. Three.', { onFinish }));
		act(() => result.current.play());
		act(() => result.current.stop());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(12000);
		});
		expect(onFinish).not.toHaveBeenCalled();
	});

	it('highlights word by word — the active cursor advances through the track', async () => {
		const { result } = renderHook(() => useReadAloud('Alpha bravo charlie. Delta.'));
		act(() => result.current.play());
		expect(result.current.active).toBeNull(); // nothing highlighted at t=0 yet
		await act(async () => {
			await vi.advanceTimersByTimeAsync(200);
		});
		const first = result.current.active;
		expect(first).toEqual({ cueIndex: 0, wordIndex: 0 }); // FIRST word, not the whole sentence
		// Advance and the cursor moves to a LATER word (word-level, not block).
		await act(async () => {
			await vi.advanceTimersByTimeAsync(2000);
		});
		const later = result.current.active;
		expect(later && (later.cueIndex > 0 || later.wordIndex > 0)).toBe(true);
	});

	it('a device whose focus paints late gets a longer lead, measured rather than guessed', async () => {
		// Every beat reports its paint 200 ms after the Guide's tick: a busy phone. The lead grows
		// from the 120 ms default to that delay plus the fade's settle.
		const { result } = renderHook(() => useReadAloud('Alpha bravo charlie. Delta echo. Foxtrot golf. Hotel india. Juliet kilo.'));
		act(() => result.current.play());
		const first: { reader: number[]; guide: number[] } = { reader: [], guide: [] };
		let reported = -1;
		for (let t = 0; t < 14000; t += 10) {
			await act(async () => {
				await vi.advanceTimersByTimeAsync(10);
			});
			const r = result.current.active?.cueIndex ?? -1;
			const g = result.current.guideCue;
			if (g >= 0 && g !== reported) {
				reported = g;
				result.current.reportGuidePaint(g, performance.now() + 200);
			}
			if (first.reader[r] === undefined && r >= 0) first.reader[r] = t;
			if (first.guide[g] === undefined && g >= 0) first.guide[g] = t;
		}
		// By the last sentence the lead has been measured: ~270 ms, not 120.
		const k = 4;
		const early = (first.reader[k] as number) - (first.guide[k] as number);
		expect(early).toBeGreaterThanOrEqual(200 + GUIDE_SETTLE_MS - 30);
		expect(early).toBeLessThanOrEqual(GUIDE_LEAD_MAX_MS + 20);
	});

	it('the Guide reaches each sentence GUIDE_LEAD_MS before the reader does, and never falls behind it', async () => {
		// On a phone the focus trailed the voice (owner, 2026-09-28): the Guide leads by a fixed step.
		const { result } = renderHook(() => useReadAloud('Alpha bravo charlie. Delta echo. Foxtrot golf.'));
		act(() => result.current.play());
		const first: { reader: number[]; guide: number[] } = { reader: [], guide: [] };
		for (let t = 0; t < 8000; t += 10) {
			await act(async () => {
				await vi.advanceTimersByTimeAsync(10);
			});
			const r = result.current.active?.cueIndex ?? -1;
			const g = result.current.guideCue;
			if (r >= 0) expect(g).toBeGreaterThanOrEqual(r);
			if (first.reader[r] === undefined && r >= 0) first.reader[r] = t;
			if (first.guide[g] === undefined && g >= 0) first.guide[g] = t;
		}
		for (const k of [1, 2]) {
			const early = (first.reader[k] as number) - (first.guide[k] as number);
			// Absolute bounds: a lead that silently drops to zero must fail here.
			expect(early).toBeGreaterThanOrEqual(80);
			expect(early).toBeLessThanOrEqual(GUIDE_LEAD_MS + 20);
		}
	});
});

// The iOS fix: play() must unlock the Suono stage's audio context SYNCHRONOUSLY in the
// tap — otherwise iPhone Present mode stays silent (the async sequence resumes too late).
// This guards the call (unlockSpy is the stage's unlock); real audio is a device-only check.
// THE CAPTIONS NEVER WAIT ON A VOICE THAT IS NOT COMING (2026-11-20). With the selected voice's
// preparation pending forever, the highlight sat on word one, muted or not, on every surface.
describe('useReadAloud — captions run while the voice is still being prepared', () => {
	// Pending for the whole test, then settled in afterEach: a voice whose preparation stalled is remembered until
	// it settles (F3), and the stub voice is one object for the whole file, so an unsettled stall would leak forward.
	let prepared: (ok: boolean) => void = () => {};
	beforeEach(() => {
		vi.useFakeTimers();
		voiceState.prepare = new Promise<boolean>((res) => {
			prepared = res;
		});
		voiceState.rung = 'kokoro'; // a clocked voice is selected, just not ready
	});
	afterEach(async () => {
		prepared(true);
		await vi.advanceTimersByTimeAsync(0);
		vi.useRealTimers();
		voiceState.prepare = null;
		voiceState.rung = 'silent';
	});
	const moved = (a: { cueIndex: number; wordIndex: number } | null) => !!a && (a.cueIndex > 0 || a.wordIndex > 0);

	it('muted: the highlight advances at once, without waiting for the voice', async () => {
		const { result } = renderHook(() => useReadAloud('Alpha bravo charlie delta. Echo foxtrot golf.', { muted: true }));
		act(() => result.current.play());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1500); // well inside PREPARE_WAIT_MS: muted never waits for it
		});
		expect(moved(result.current.active), 'the muted captions waited on the voice').toBe(true);
	});

	it('unmuted: past the wait, the slide is read on captions alone', async () => {
		const { result } = renderHook(() => useReadAloud('Alpha bravo charlie delta. Echo foxtrot golf.'));
		act(() => result.current.play());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(PREPARE_WAIT_MS - 200);
		});
		expect(moved(result.current.active), 'the estimate started before the voice had its chance').toBe(false);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(2000);
		});
		expect(moved(result.current.active), 'the captions stayed frozen behind a voice that never came').toBe(true);
		expect(result.current.playing).toBe(true);
	});

	// #3333's maker-checker, F1: unmuted at play, muted during the wait. The wait used to end in `await ready` with
	// no estimate, so the highlight sat on word one until a download that might never land.
	it('a mute tapped during the wait still starts the captions', async () => {
		const { result, rerender } = renderHook(({ m }) => useReadAloud('Alpha bravo charlie delta. Echo foxtrot golf.', { muted: m }), { initialProps: { m: false } });
		act(() => result.current.play());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(1000);
		});
		rerender({ m: true });
		await act(async () => {
			await vi.advanceTimersByTimeAsync(PREPARE_WAIT_MS + 1000);
		});
		expect(moved(result.current.active), 'muting during the wait froze the captions').toBe(true);
	});

	// F2: muted play (Present opens muted), unmute mid-slide, then the voice lands. It used to take the fresh-slide
	// path: highlight back to word 0 and the voice from the top. It now joins at the current sentence.
	it('muted play, unmute, then the voice lands: the read keeps its place', async () => {
		const text = 'One. Two. Three. Four. Five. Six. Seven. Eight.';
		const { result, rerender } = renderHook(({ m }) => useReadAloud(text, { muted: m }), { initialProps: { m: true } });
		act(() => result.current.play());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(2000);
		});
		const before = result.current.active;
		expect(before?.cueIndex ?? 0, 'precondition: the estimate is past the first sentence').toBeGreaterThan(0);
		rerender({ m: false });
		prepared(true);
		await act(async () => {
			await vi.advanceTimersByTimeAsync(50);
		});
		const after = result.current.active;
		expect(after?.cueIndex ?? 0, `the read snapped back from ${JSON.stringify(before)} to ${JSON.stringify(after)}`).toBeGreaterThanOrEqual(before?.cueIndex ?? 0);
	});

	// F3: a voice whose preparation already outlasted the wait does not cost the next slide another 2.5 s frozen.
	it('a voice that already stalled does not freeze the next slide', async () => {
		const { result } = renderHook(() => useReadAloud('Alpha bravo charlie delta. Echo foxtrot golf.'));
		act(() => result.current.play());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(PREPARE_WAIT_MS + 200);
		});
		act(() => result.current.stop());
		act(() => result.current.play());
		await act(async () => {
			await vi.advanceTimersByTimeAsync(800); // well inside a second PREPARE_WAIT_MS
		});
		expect(moved(result.current.active), 'the next slide waited out the stall again').toBe(true);
	});
});

describe('useReadAloud — iOS audio unlock in the play gesture', () => {
	beforeEach(() => unlockSpy.mockClear());

	it('play() unlocks the stage synchronously', async () => {
		const { result } = renderHook(() => useReadAloud('One. Two.'));
		// Flush the mount warm-effect so voiceRef is populated before the tap.
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		act(() => result.current.play());
		expect(unlockSpy).toHaveBeenCalled();
	});
});

// Present together: a member who follows a narrated presentation hears the presenter's clips, and never
// calls a voice engine of their own (live-uniform note §6 rule 7).
describe('useReadAloud — the room as the voice', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		voiceState.rung = 'openrouter-tts'; // this member has a key: the room's clips must still be what plays
		voiceState.synthCalls = 0;
		stageCtl.produce = null;
		stageCtl.keyOf = null;
	});
	afterEach(() => {
		setRoomClipSource(null);
		vi.useRealTimers();
		voiceState.rung = 'silent';
		stageCtl.produce = null;
		stageCtl.keyOf = null;
	});

	it("takes each sentence's audio from the room and calls no engine of its own", async () => {
		const asked: string[] = [];
		const clip = new Blob([new Uint8Array(8)], { type: 'audio/mpeg' });
		setRoomClipSource(async (spoken) => {
			asked.push(spoken);
			return clip;
		});
		const { result } = renderHook(() => useReadAloud('Alpha bravo charlie delta. Echo foxtrot.'));
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		act(() => result.current.play());
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		expect(stageCtl.produce).not.toBeNull();
		const got = await stageCtl.produce?.('Alpha bravo charlie delta.', { signal: new AbortController().signal });
		expect(got).toBe(clip);
		expect(asked).toEqual(['Alpha bravo charlie delta.']);
		expect(voiceState.synthCalls).toBe(0);
		// The decoded-clip cache key names the room, so a clip is never replayed as the member's own voice.
		expect(stageCtl.keyOf?.('x')).toMatch(/^room\|/);
		// The presenter's computer makes one clip at a time, so the last of a slide may rightly pass the library's 20 s.
		expect(stageCtl.produceTimeoutMs).toBeGreaterThanOrEqual(60_000);
	});

	it("a member with a key of their own who plays muted and then unmutes into the room's voice spends none of it", async () => {
		const asked: string[] = [];
		const clip = new Blob([new Uint8Array(8)], { type: 'audio/mpeg' });
		const { result, rerender } = renderHook(({ muted }) => useReadAloud('Alpha bravo charlie delta. Echo foxtrot.', { muted }), { initialProps: { muted: true } });
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		// The read began before the room's narration was on this page, so it holds the member's own voice.
		act(() => result.current.play());
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		setRoomClipSource(async (spoken) => {
			asked.push(spoken);
			return clip;
		});
		rerender({ muted: false });
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});
		await stageCtl.produce?.('Alpha bravo charlie delta.', { signal: new AbortController().signal });
		expect(voiceState.synthCalls).toBe(0);
		expect(asked).toEqual(['Alpha bravo charlie delta.']);
	});

	it("a member who paused on their own voice and then gets the room's voice does not resume on their own key", async () => {
		const asked: string[] = [];
		const clip = new Blob([new Uint8Array(8)], { type: 'audio/mpeg' });
		const { result, rerender } = renderHook(({ muted }) => useReadAloud('Alpha bravo charlie delta. Echo foxtrot.', { muted }), { initialProps: { muted: true } });
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		act(() => result.current.play());
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		act(() => result.current.pause());
		setRoomClipSource(async (spoken) => {
			asked.push(spoken);
			return clip;
		});
		rerender({ muted: false });
		act(() => result.current.play());
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});
		await stageCtl.produce?.('Alpha bravo charlie delta.', { signal: new AbortController().signal });
		expect(voiceState.synthCalls).toBe(0);
		expect(asked).toEqual(['Alpha bravo charlie delta.']);
	});

	it("with the room's source off, the member's own voice is back", async () => {
		const { result } = renderHook(() => useReadAloud('Alpha bravo charlie delta. Echo foxtrot.'));
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		act(() => result.current.play());
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		await stageCtl.produce?.('Alpha bravo charlie delta.', { signal: new AbortController().signal });
		expect(voiceState.synthCalls).toBe(1);
		expect(stageCtl.keyOf?.('x')).toMatch(/^openrouter-tts\|/);
	});
});

// The audio path: with a clocked voice (Kokoro/OpenRouter) the highlight must HOLD at
// the first word until the measured onset arrives, then ride the audio clock — not
// race ahead on the estimate and snap back. Drives the mock's audio clock + onset.
describe('useReadAloud — audio-clock sync', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		voiceState.rung = 'kokoro';
		stageCtl.clockMs = 0;
		stageCtl.onItemStart = null;
		stageCtl.onState = null;
	});
	afterEach(() => {
		vi.useRealTimers();
		voiceState.rung = 'silent';
		stageCtl.onItemStart = null;
		stageCtl.onState = null;
	});

	it('holds at word 0 before the first onset (no estimate race), then tracks the onset', async () => {
		const { result } = renderHook(() => useReadAloud('Alpha bravo charlie delta. Echo foxtrot.'));
		await act(async () => {
			await Promise.resolve(); // warm
			await Promise.resolve();
		});
		act(() => result.current.play());
		await act(async () => {
			await Promise.resolve(); // getVoice().then → mode 'audio', stage.sequence() captures onItemStart
			await Promise.resolve();
		});
		// The audio clock has jumped far, but NO onset yet → elapsed must hold at 0, so the
		// cursor stays on word 0 instead of racing off the end on wall-clock time.
		stageCtl.clockMs = 9000;
		await act(async () => {
			await vi.advanceTimersByTimeAsync(3000);
		});
		expect(result.current.active).toEqual({ cueIndex: 0, wordIndex: 0 });
		// Sentence 0's measured onset lands at audio-time 9000 → that becomes t=0.
		act(() => stageCtl.onItemStart?.({ index: 0, onsetMs: 9000, durationMs: 1600 }));
		stageCtl.clockMs = 9000 + 800; // mid sentence 0 (of its re-anchored 1600ms span)
		await act(async () => {
			await vi.advanceTimersByTimeAsync(100);
		});
		const a = result.current.active;
		expect(a && a.cueIndex === 0 && a.wordIndex > 0).toBe(true); // advanced WITHIN sentence 0, on the audio clock
	});

	it('a sentence given up on after a long wait does not end the read: the words go on, and the next clip finds its own', async () => {
		const onFinish = vi.fn();
		const { result } = renderHook(() => useReadAloud('Alpha bravo charlie delta. Echo foxtrot golf hotel. India juliet kilo lima.', { onFinish }));
		const go = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
		await go(0);
		act(() => result.current.play());
		await go(0);
		act(() => stageCtl.onItemStart?.({ index: 0, onsetMs: 1000, durationMs: 1600 }));
		stageCtl.clockMs = 2700;
		await go(50);
		act(() => stageCtl.onStarve?.(true));
		const held = result.current.active;
		for (let i = 0; i < 45; i++) {
			stageCtl.clockMs += 1000;
			await go(50);
		}
		expect(result.current.active, 'the words stand still while the sound is awaited').toEqual(held);
		act(() => stageCtl.onStarve?.(false));
		stageCtl.clockMs += 100;
		await go(50);
		expect(onFinish, 'the wait was counted as reading').not.toHaveBeenCalled();
		expect(result.current.playing).toBe(true);
		act(() => stageCtl.onItemStart?.({ index: 2, onsetMs: stageCtl.clockMs, durationMs: 1600 }));
		stageCtl.clockMs += 500;
		await go(50);
		expect(result.current.active?.cueIndex).toBe(2);
	});

	// A clip starts before its voice: Kokoro leads each sentence with ~300 ms of near-silence. The
	// caption must start where the SPEECH does, measured on the decoded clip (followups.d/2372-p3).
	it("starts a cue at the voice's first word, not at the clip's silent head", async () => {
		const rate = 24000;
		const clipWithLead = (leadMs: number, totalMs: number) => {
			const pcm = new Float32Array(Math.round((totalMs / 1000) * rate));
			pcm.fill(0.5, Math.round((leadMs / 1000) * rate));
			return { durationMs: totalMs, buffer: { sampleRate: rate, getChannelData: () => pcm } };
		};
		const at = async (withLead: boolean, clockMs: number) => {
			const { result, unmount } = renderHook(() => useReadAloud('Alpha bravo charlie delta. Echo foxtrot.'));
			await act(async () => {
				await Promise.resolve();
				await Promise.resolve();
			});
			act(() => result.current.play());
			await act(async () => {
				await Promise.resolve();
				await Promise.resolve();
			});
			const clip = withLead ? clipWithLead(600, 2200) : undefined;
			act(() => (stageCtl.onItemStart as unknown as (e: object) => void)?.({ index: 0, onsetMs: 9000, durationMs: 2200, clip }));
			stageCtl.clockMs = 9000 + clockMs;
			await act(async () => {
				await vi.advanceTimersByTimeAsync(100);
			});
			const a = result.current.active;
			unmount();
			return a;
		};
		// 500 ms into the clip: the voice is still silent, so the first word is not yet lit…
		expect((await at(false, 900))?.wordIndex).toBeGreaterThan(0); // (anchored on the clip, it was)
		expect(await at(true, 500)).toEqual({ cueIndex: 0, wordIndex: 0 });
		// …and once the voice is 800 ms in, the crawl is inside the sentence, on the speech's clock.
		const a = await at(true, 600 + 800);
		expect(a && a.cueIndex === 0 && a.wordIndex > 0).toBe(true);
	});

	// Between one clip ending and the next reporting its start, the next caption must not light: its
	// clip has started, but its voice has not (measured live, it flashed for a frame, ~300 ms early).
	it('keeps the caption on the sentence being spoken until the next voice begins', async () => {
		const rate = 24000;
		const pcm = new Float32Array(Math.round(2.2 * rate));
		pcm.fill(0.5, Math.round(0.3 * rate));
		const clip = { durationMs: 2200, buffer: { sampleRate: rate, getChannelData: () => pcm } };
		const { result, unmount } = renderHook(() => useReadAloud('Alpha bravo charlie delta. Echo foxtrot golf.'));
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		act(() => result.current.play());
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		act(() => (stageCtl.onItemStart as unknown as (e: object) => void)?.({ index: 0, onsetMs: 9000, durationMs: 2200, clip }));
		// Where the next clip starts (this clip's end plus the estimate's own gap), 50 ms in: its voice
		// is still 250 ms away. SYNC_LEAD_MS is backed out so the hook's clock lands exactly there.
		const t = result.current.track.cues;
		const gap = (t[1]?.start ?? 0) - (t[0]?.end ?? 0);
		stageCtl.clockMs = 9000 + 2200 + gap + 50 - SYNC_LEAD_MS;
		await act(async () => {
			await vi.advanceTimersByTimeAsync(100);
		});
		expect(result.current.active?.cueIndex).toBe(0);
		unmount();
	});

	// Per-voice pace calibration (2026-07-12-per-voice-pace-calibration.md) — slice 1 is
	// MEASURE-ONLY: collect samples, but never let the fitted k rescale the played track yet.
	it('records a calibration sample on each measured onset (the collection tap)', async () => {
		resetCalibration();
		const { result } = renderHook(() => useReadAloud('Alpha bravo charlie delta. Echo foxtrot.'));
		await act(async () => {
			await Promise.resolve(); // warm
			await Promise.resolve();
		});
		act(() => result.current.play());
		await act(async () => {
			await Promise.resolve(); // getVoice().then → resolves the 'kokoro' voice key, captures onItemStart
			await Promise.resolve();
		});
		expect(loadCalibration('kokoro').n).toBe(0); // nothing recorded before the first onset
		act(() => stageCtl.onItemStart?.({ index: 0, onsetMs: 1000, durationMs: 1600 }));
		act(() => stageCtl.onItemStart?.({ index: 1, onsetMs: 3000, durationMs: 1600 }));
		expect(loadCalibration('kokoro').n).toBe(2); // one clean sample per measured onset
	});

	it('measure-only: an existing per-voice calibration does NOT rescale the played track', async () => {
		resetCalibration();
		// Seed a strong calibration for the voice this test resolves to ('kokoro'): k would be
		// 1.5× if it were ever applied to the estimate.
		for (let i = 0; i < 10; i++) recordObservation('kokoro', 100, 150, 1);
		const text = 'Alpha bravo charlie delta. Echo foxtrot.';
		const baseline = buildTrack(text); // the unscaled (rateScale 1) prediction
		const { result } = renderHook(() => useReadAloud(text));
		await act(async () => {
			await Promise.resolve();
			await Promise.resolve();
		});
		// The track the reader plays matches the UNSCALED baseline, not 1.5× — proving the
		// fitted k never reaches buildTrack in this slice (the guard the apply-slice must keep).
		const played = result.current.track.cues[0];
		const base = baseline.cues[0];
		expect(played.end - played.start).toBe(base.end - base.start);
	});
});

// play() defers its FIRST tick to getVoice().then() (see
// engineering/decisions/2026-07-09-cadenza-narration-quality.md §3.3) so the highlight
// loop never runs a frame before the mode is known. That moved the "always runs" floor
// out of play()'s synchronous body — this guards the fallback that keeps it true when
// the voice model fails to load entirely. Uses its own module instance (resetModules)
// because `read-aloud.ts`'s voice-model promise is a file-wide singleton, which any
// case that plays resolves for the whole file — so this one cannot reuse the top-level
// import and still see a FAILING load. That singleton is why the reset is here; it is
// NOT what used to leak between cases. The leak was the `vi.doUnmock` this afterEach
// used to call (#1814) — see voiceModelStub.
describe('useReadAloud — resilience when the voice model fails to load', () => {
	afterEach(async () => {
		// RESTORE the file's stub, never `vi.doUnmock` — see voiceModelStub above (#1814).
		vi.doMock('@/playground/voice-model.js', voiceModelStub);
		vi.resetModules();
	});

	it('still runs the estimate-driven read-along instead of hanging silently', async () => {
		vi.resetModules();
		vi.doMock('@/playground/voice-model.js', () => ({
			createVoiceModel: () => {
				throw new Error('voice model unavailable');
			},
		}));
		const { useReadAloud: useReadAloudFresh } = await import('./read-aloud');
		vi.useFakeTimers();
		try {
			const onFinish = vi.fn();
			const { result } = renderHook(() => useReadAloudFresh('One. Two.', { onFinish }));
			act(() => result.current.play());
			expect(result.current.playing).toBe(true);
			await act(async () => {
				await vi.advanceTimersByTimeAsync(12000);
			});
			expect(onFinish).toHaveBeenCalledTimes(1);
			expect(result.current.playing).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});
});

// A maker-checker finding: pausing DURING the arming window (voice load still in
// flight) and resuming before it resolves must not restart the loop on the stale
// default mode — that reproduces the exact race-then-rewind this file exists to
// fix, just reached via pause/resume instead of a fresh play(). armedRef gates
// this: the loop only starts once the mode is actually decided, whichever of
// resume() or the pending getVoice().then() callback gets there second.
// WHY THIS TEST HOLDS THE VOICE ON `voiceState.gate` RATHER THAN ON ITS OWN `doMock`.
//
// It used to `vi.doMock` a private voice-model whose `createVoiceModel` resolved on a
// local promise. That lost a race about 1 run in 6 under CPU contention (5/30 measured,
// 6 hogs on 4 cores): `read-aloud.ts` reaches voice-model only through a DYNAMIC import
// inside `getVoice()`, and intermittently that import was served the file's hoisted
// `vi.mock` stub instead of the `doMock` registered moments earlier. The hoisted stub
// hands back a model SYNCHRONOUSLY, so the voice never was in flight: the hook armed at
// once, the estimate advanced, and `active` was `{cueIndex: 0, wordIndex: 1}` where the
// test demanded null — a report of the exact product regression this test guards, from a
// run in which the product did nothing wrong.
//
// It reads as a timing flake and is not one. The tell is `rung`: on a failing run it was
// `'silent'`, the hoisted stub's value, and not the `'kokoro'` the private mock returns.
// (Nor was it `null`, which is what a REJECTED import would have left — that was the
// other candidate, and this ruled it out.)
//
// Gating the file's own stub removes the race by construction: whichever registration
// wins, both are `voiceModelStub`, and both honor the gate. Nothing here depends on a
// `doMock` having landed.
describe('useReadAloud — pause/resume during the voice-arming window', () => {
	afterEach(async () => {
		voiceState.gate = null;
		voiceState.rung = 'silent';
		voiceState.created = 0;
		vi.resetModules();
	});

	it('resuming before the voice resolves does not race the loop into a stale mode', async () => {
		vi.resetModules();
		let resolveVoice: () => void = () => {};
		voiceState.gate = new Promise<void>((res) => {
			resolveVoice = () => res();
		});
		voiceState.rung = 'kokoro'; // a CLOCKED rung, so arming lands in 'audio' mode
		voiceState.created = 0;
		const { useReadAloud: useReadAloudFresh } = await import('./read-aloud');
		vi.useFakeTimers();
		try {
			const { result } = renderHook(() => useReadAloudFresh('Alpha bravo charlie. Delta echo.'));
			act(() => result.current.play()); // cold start — arming begins, voice still pending
			act(() => result.current.pause()); // paused while still arming
			act(() => result.current.play()); // resumed — still before the voice resolves
			// Not yet armed (the voice hasn't resolved): the loop must not be running
			// on the stale default mode, so nothing has advanced.
			await act(async () => {
				await vi.advanceTimersByTimeAsync(500);
			});
			// The PREMISE, asserted rather than assumed: the voice load has actually
			// started and is being held by the gate. Without this, an environment that
			// never got as far as loading a voice would satisfy the null below for the
			// wrong reason, and the test would certify a window it never opened.
			expect(voiceState.created, 'the voice load never started — the window under test never opened').toBeGreaterThan(0);
			expect(result.current.active).toBeNull();
			// The voice resolves now — arming completes. Since we're not paused, the
			// pending callback starts the loop itself, already in 'audio' mode.
			resolveVoice();
			// Wait for the loop to START on an OBSERVABLE signal (`active` turns non-null),
			// not on a fixed number of microtask ticks — the arming chain is several promise
			// adoptions long and its exact tick count is not the contract. Microtasks alone
			// never get there (measured): the first highlight comes from a rAF tick, so the
			// clock has to move. Step it in small slices rather than one 500ms jump, so the
			// wait costs only as much fake time as arming actually needs.
			// (`vi.waitFor` is not usable here — under fake timers it expires without ever
			// seeing the state change.)
			for (let i = 0; i < 50 && result.current.active === null; i++) {
				await act(async () => {
					await vi.advanceTimersByTimeAsync(20);
				});
			}
			expect(result.current.active, 'the loop never started after the voice resolved').not.toBeNull();
			// THEN advance the clock, so "held at word 0" is measured over a full 500ms in
			// which a loop running on the estimate would have moved on.
			await act(async () => {
				await vi.advanceTimersByTimeAsync(500);
			});
			// Held at word 0 (audio mode, no onset yet) — never raced ahead on the
			// estimate first.
			expect(result.current.active).toEqual({ cueIndex: 0, wordIndex: 0 });
		} finally {
			vi.useRealTimers();
		}
	});
});

// Munger-inversion finding (2026-07-11, see the decision doc's TTS follow-up):
// `speed` is a single cross-model preference — unlike voice, it's never reset
// when the active model changes (TtsSettings.tsx's pickOrModel only resets
// voice). Before this fix, Playing a model whose `speed` param is verified to
// do nothing (speedSupported — tts-voice-catalog.ts) with a stale non-1 speed
// left over from a DIFFERENT, speed-supporting model silently forced a live,
// billed OpenRouter call: cachedSampleUrl only serves the free, committed local
// sample at speed === 1. previewTtsVoice now clamps to 1 for a non-speed-
// supporting model before either the cache lookup or the live fallback.
describe('previewTtsVoice — clamps a stale cross-model speed for a model that cannot use it', () => {
	beforeEach(() => synthSampleSpy.mockClear());

	it('clamps to speed 1 before the live fallback when the model does not support speed', async () => {
		// Voxtral is speedSupport:false; 'gb_oliver_neutral' is a real live voice OUTSIDE
		// its cached subset (only en_paul_* are cached), so cachedSampleUrl deterministically
		// misses at any speed and this always reaches the live fallback — no jsdom
		// Audio-element ambiguity. (Gemini can't play this role anymore: its whole roster
		// is now sample-cached, so every default-speed Gemini voice is a cache HIT.)
		await previewTtsVoice({ rung: 'openrouter', model: 'mistralai/voxtral-mini-tts-2603', voice: 'gb_oliver_neutral', speed: 1.3 });
		expect(synthSampleSpy).toHaveBeenCalledTimes(1);
		expect(synthSampleSpy.mock.calls[0][0]).toMatchObject({ speed: 1 });
	});

	it('passes a real speed through unchanged for a model that DOES support it', async () => {
		// Kokoro is speedSupport:true, so 1.3 passes through unclamped — and at a
		// non-default speed cachedSampleUrl always misses (only 1x is pre-generated),
		// so this deterministically reaches the live fallback even though the roster
		// is now sample-cached.
		await previewTtsVoice({ rung: 'openrouter', model: 'hexgrad/kokoro-82m', voice: 'af_heart', speed: 1.3 });
		expect(synthSampleSpy).toHaveBeenCalledTimes(1);
		expect(synthSampleSpy.mock.calls[0][0]).toMatchObject({ speed: 1.3 });
	});

	it('defaults an omitted speed to 1 regardless of speed support', async () => {
		await previewTtsVoice({ rung: 'openrouter', model: 'mistralai/voxtral-mini-tts-2603', voice: 'gb_oliver_neutral' });
		expect(synthSampleSpy.mock.calls[0][0]).toMatchObject({ speed: 1 });
	});
});


// ── the bake seam ────────────────────────────────────────────────────────────────────────
//
// `bakeClipKeys` and `synthBakeClip` are three lines each, which is exactly why they get
// edited casually — and they are the ONLY path between the webpage export and the voice
// model's key builder. A checker demonstrated the hole: swapping `model` and `voice` in
// `bakeClipKeys` — a 100% cache miss and a full re-bill on every export, in a browser — left
// every existing test green, because the bake's own suite replaces this wrapper with a
// stand-in. These assert the real wrapper, field by field.
describe('the bake seam hands the voice model exactly the identity it was given', () => {
	beforeEach(() => {
		clipKeyForCalls.length = 0;
		synthForCalls.length = 0;
	});

	it('bakeClipKeys passes rung/model/voice/speed/text through unswapped', async () => {
		const keys = await bakeClipKeys([['One sentence.'], ['Two.', 'Three.']], { rung: 'openrouter', model: 'the-model', voice: 'the-voice', speed: 1.25 });
		expect(clipKeyForCalls).toHaveLength(3);
		expect(clipKeyForCalls[0]).toEqual({ rung: 'openrouter', model: 'the-model', voice: 'the-voice', speed: 1.25, text: 'One sentence.' });
		// Index-aligned to the input, so a key can never bind to the wrong slide.
		expect(keys.map((row) => row.length)).toEqual([1, 2]);
		expect(keys[1][1]).toContain('Three.');
	});

	it('bakeClipKeys carries the ON-DEVICE rung when that is the identity', async () => {
		await bakeClipKeys([['One.']], { rung: 'kokoro', model: 'hexgrad/kokoro-82m', voice: 'af_heart', speed: 1 });
		expect(clipKeyForCalls[0].rung).toBe('kokoro');
	});

	it('synthBakeClip synthesizes on the cloud rung, unswapped', async () => {
		const res = await synthBakeClip('Say this.', { rung: 'openrouter', model: 'the-model', voice: 'the-voice', speed: 0.9 });
		expect(res.ok).toBe(true);
		expect(synthForCalls[0]).toMatchObject({ rung: 'openrouter', model: 'the-model', voice: 'the-voice', speed: 0.9, text: 'Say this.' });
	});

	it('synthBakeClip REFUSES to synthesize for the on-device rung — it can only ship what is stored', async () => {
		// An on-device bake is a cache read by construction: the Kokoro rung needs an ~80 MB
		// model resident, is desktop-only, and returns WAV. Quietly synthesizing one sentence
		// there would put a different codec — several times the bytes — into a file whose size
		// the author already consented to.
		const res = await synthBakeClip('Say this.', { rung: 'kokoro', model: 'hexgrad/kokoro-82m', voice: 'af_heart', speed: 1 });
		expect(res.ok).toBe(false);
		expect(synthForCalls).toHaveLength(0);
		expect(res.error).toMatch(/on-device/);
	});
});

describe('guideLeadFor — the lead from measured paint delays', () => {
	it('starts at the default, and keeps it until three sentences are measured', () => {
		expect(guideLeadFor([])).toBe(GUIDE_LEAD_MS);
		// One cold first frame must not set the lead outright.
		expect(guideLeadFor([250])).toBe(GUIDE_LEAD_MS);
		expect(guideLeadFor([250, 250])).toBe(GUIDE_LEAD_MS);
		expect(guideLeadFor([250, 250, 250])).toBe(GUIDE_LEAD_MAX_MS);
	});
	it('is the median delay plus the fade\'s settle, so one slow frame does not swing it', () => {
		expect(guideLeadFor([20, 20, 20, 400])).toBe(20 + GUIDE_SETTLE_MS);
		expect(guideLeadFor([30, 50, 70])).toBe(50 + GUIDE_SETTLE_MS);
	});
	it('never drops under the settle, and is capped above', () => {
		expect(guideLeadFor([0, 0, 0])).toBe(GUIDE_SETTLE_MS);
		expect(guideLeadFor([900, 900, 900])).toBe(GUIDE_LEAD_MAX_MS);
	});
});

describe('guideCueFor — the sentence the Guide is on', () => {
	const cues = [{ start: 0 }, { start: 1000 }, { start: 2000 }];
	it('is the reader\'s cue, or the next once its start is within the lead', () => {
		expect(guideCueFor(0, -1, cues, 500, 120)).toBe(0);
		expect(guideCueFor(0, 0, cues, 890, 120)).toBe(1);
		expect(guideCueFor(-1, 1, cues, 890, 120)).toBe(-1);
	});
	it('does not step back when a late onset moves the next cue\'s start later', () => {
		// The Guide went to cue 1 on its estimate; the real onset landed later, and cue 1 now starts at 1200.
		const late = [{ start: 0 }, { start: 1200 }, { start: 2200 }];
		expect(guideCueFor(0, 1, late, 900, 120)).toBe(1);
	});
	it('follows the reader back on a real seek', () => {
		expect(guideCueFor(0, 2, cues, 100, 120)).toBe(0);
	});
});

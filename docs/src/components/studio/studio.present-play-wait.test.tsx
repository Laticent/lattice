import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PresentOverlay } from './PresentOverlay';
import { PLAY_WAIT_MS } from './present-play-wait';
import type { ReadAloudState } from './read-aloud';
import { type PlayWaitDeck, usePlayWait, usePlayWaitRelease } from './use-play-wait';

// PLAY WAITS FOR THE FULL READING (present-play-wait.ts), on the silent rung and a fake clock. The full reading is held
// here and let in, failed or left out by each test. The Guide's side of it is in e2e/present-play-wait.spec.ts.

vi.mock('@/components/DeckPreview', () => ({ default: () => <div data-testid="dp" /> }));
vi.mock('@/playground/voice-model.js', async () => (await import('./test-silent-voice')).silentVoice);
vi.mock('./studio-stage', () => ({ buildStageDocument: vi.fn(async () => ({ doc: '', total: 0 })) }));
const reading = vi.hoisted(() => ({ asks: [] as { ok: (scripts: unknown[]) => void; fail: () => void }[] }));
vi.mock('./narration-projection', () => ({
	projectDeckScript: () => new Promise((ok, no) => { reading.asks.push({ ok, fail: () => no(new Error('no')) }); }),
}));
// Whether the reader is out of sound is Suono's to tell (sequence.test.ts, onStarve). One test here says it is.
const sound = vi.hoisted(() => {
	const s = { out: false, heard: new Set<() => void>(), set: (out: boolean) => { s.out = out; for (const f of s.heard) f(); } };
	return s;
});
vi.mock('./read-aloud', async (real) => {
	const mod = await real<typeof import('./read-aloud')>();
	const { useSyncExternalStore } = await import('react');
	const onSound = (f: () => void) => { sound.heard.add(f); return () => sound.heard.delete(f); };
	return {
		...mod,
		useReadAloud: (...a: Parameters<typeof mod.useReadAloud>) => {
			const out = useSyncExternalStore(onSound, () => sound.out);
			return { ...mod.useReadAloud(...a), ...(out ? { buffering: true } : {}) };
		},
	};
});

const options = { themeBase: '', runtimeUrl: '', engineUrl: '' };
const SLIDES = ['# One\n\nQuick words here.', '# Two\n\nQuick second slide.'];
const FULL = [{ text: 'Full words of the first slide.', emphasis: [], refs: [] }, { text: 'Full words of the second slide.', emphasis: [], refs: [] }];

const tick = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** The newest reading asked for (a set or theme change asks again). The ask sits behind a real `import()`, which the fake clock does not run, so wait for it. */
let answered = 0;
const asked = async () => {
	await act(() => vi.waitFor(() => { if (reading.asks.length <= answered) throw new Error('the full reading was never asked for'); }, { timeout: 5000 }));
	answered = reading.asks.length;
	return reading.asks[answered - 1];
};
const land = async (scripts: unknown[] = FULL) => { const ask = await asked(); await act(async () => ask.ok(scripts)); await tick(50); };
const dialog = () => document.querySelector<HTMLElement>('[data-narration]');
const waits = () => dialog()?.getAttribute('data-play-wait') ?? null;
const press = async (name: string) => { fireEvent.click(screen.getByRole('button', { name })); await tick(); };
const play = () => press('Play the presentation');
const speaking = () => document.querySelector('[data-cue][data-state="now"]')?.textContent ?? '';

/** Read on until this line is the one being said. */
const readTo = async (line: string) => {
	for (let i = 0; i < 100 && !speaking().includes(line); i++) await tick(100);
	expect(speaking()).toContain(line);
};

function show(over: Record<string, unknown> = {}) {
	const props = { open: true, onClose: vi.fn(), slides: SLIDES, startIndex: 0, options, notify: vi.fn(), ...over };
	const view = render(<PresentOverlay {...(props as unknown as Parameters<typeof PresentOverlay>[0])} />);
	return { ...view, props };
}

beforeEach(() => {
	reading.asks.length = 0;
	answered = 0;
	sound.out = false;
	localStorage.setItem('feybon-present-pace', 'brisk');
	localStorage.setItem('feybon-present-slide-beat', '0');
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] });
});
afterEach(() => {
	vi.useRealTimers();
	localStorage.clear();
});

it('a Play pressed early shows at once, waits, and reads the slide once from its start on the full reading', async () => {
	show();
	await tick();
	expect(dialog()).toHaveAttribute('data-narration', 'flatten');
	await play();
	expect(waits()).toBe('press');
	expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
	const told = () => screen.getAllByRole('status').map((e) => e.textContent).filter(Boolean);
	expect(told(), 'a screen reader is told of the wait, and not yet the opening line').toEqual(['Getting the slide ready']);
	await tick(5000);
	expect(speaking(), 'the opening line stands ready').toContain('One');
	expect(waits()).toBe('press');
	await land();
	expect(waits()).toBeNull();
	expect(screen.queryByText('Getting the slide ready')).toBeNull();
	await tick(200);
	expect(told()).toEqual(['Full words of the first slide.']);
	expect(speaking()).toContain('Full words of the first slide.');
	expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
});

it.each([
	['the button', () => press('Pause')],
	['Escape', async () => { fireEvent.keyDown(window, { key: 'Escape' }); await tick(); }],
	['Rehearse', () => press('Rehearse')],
])('%s takes a waiting Play back, and nothing plays later', async (_name, back) => {
	const { props } = show();
	await tick();
	await play();
	await back();
	expect(waits()).toBeNull();
	expect(props.onClose).not.toHaveBeenCalled();
	await land();
	await tick(PLAY_WAIT_MS);
	await tick(1000);
	expect(speaking()).toBe('');
	expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
});

it('closing Present takes it back too', async () => {
	const { rerender, props } = show();
	await tick();
	await play();
	rerender(<PresentOverlay {...(props as unknown as Parameters<typeof PresentOverlay>[0])} open={false} />);
	await tick(50);
	rerender(<PresentOverlay {...(props as unknown as Parameters<typeof PresentOverlay>[0])} />);
	await tick(50);
	expect(waits()).toBeNull();
	await land();
	await tick(PLAY_WAIT_MS);
	await tick(1000);
	expect(speaking()).toBe('');
});

it('after 6 s it plays the quick reading, and the full one landing later moves nothing, playing or paused', async () => {
	show();
	await tick();
	await play();
	await tick(PLAY_WAIT_MS - 100);
	expect(waits()).toBe('press');
	await tick(300);
	expect(waits()).toBeNull();
	expect(speaking()).toContain('One');
	await readTo('Quick words');
	const at = speaking();
	await land();
	await tick(20);
	expect(speaking()).toBe(at);
	await press('Pause');
	await tick(100);
	expect(dialog(), 'landed, and not taken for this slide').toHaveAttribute('data-narration', 'landed');
	await play();
	await tick(100);
	expect(waits()).toBeNull();
	expect(speaking()).toBe(at);
});

it('a slide paused partway is not started over by a reading that lands during the pause', async () => {
	show();
	await tick();
	await play();
	await readTo('Quick words');
	const at = speaking();
	await press('Pause');
	await land();
	await play();
	await tick(100);
	expect(speaking()).toBe(at);
});

it.each([
	['fails', async () => { const ask = await asked(); await act(async () => ask.fail()); await tick(50); }],
	['has another number of slides', () => land([FULL[0]])],
])('when the full reading %s, Play does not wait for it', async (_name, lose) => {
	show();
	await tick();
	await play();
	await lose();
	expect(waits()).toBeNull();
	await tick(200);
	expect(speaking()).toContain('One');
});

it('a slide with a line of its own does not wait', async () => {
	show({ slides: ['# One\n\n<!-- @say{Its own line.} -->', SLIDES[1]] });
	await tick();
	await play();
	expect(waits()).toBeNull();
	await tick(200);
	expect(speaking()).toContain('Its own line.');
});

it('with a greeting to come it waits for the deck, greets once, and a Play taken back does not use the greeting up', async () => {
	show({ frontMatter: '---\ngreeting: "Hello, everyone."\n---\n' });
	await tick();
	await play();
	expect(waits()).toBe('press');
	await press('Pause');
	await play();
	await land();
	await tick(200);
	expect(speaking()).toContain('Hello, everyone.');
	await readTo('Full words of the first slide.');
});

it('a move while waiting keeps the Play, for the slide that is up', async () => {
	show();
	await tick();
	await play();
	fireEvent.keyDown(window, { key: 'ArrowRight' });
	await tick(50);
	expect(waits()).toBe('press');
	await land();
	await tick(200);
	expect(speaking()).toContain('Full words of the second slide.');
});

it('once the reading is in, Play starts at once', async () => {
	show();
	await tick();
	await land();
	expect(dialog()).toHaveAttribute('data-narration', 'projected');
	await play();
	expect(waits()).toBeNull();
	await tick(200);
	expect(speaking()).toContain('Full words of the first slide.');
});

it('a change of deck during play waits for its full reading and goes on with it', async () => {
	const { rerender, props } = show();
	await tick();
	await land();
	await play();
	await tick(200);
	const slides = ['# One\n\nQuick words, changed.', SLIDES[1]];
	rerender(<PresentOverlay {...(props as unknown as Parameters<typeof PresentOverlay>[0])} slides={slides} />);
	await tick(50);
	fireEvent.keyDown(window, { key: 'ArrowRight' });
	await tick(100);
	expect(waits()).toBe('slide');
	expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
	await land();
	await tick(200);
	expect(waits()).toBeNull();
	expect(speaking()).toContain('Full words of the second slide.');
});

it('a change of colors on a slide paused partway does not start it over', async () => {
	const { rerender, props } = show();
	await tick();
	const two = [{ ...FULL[0], text: 'Full words first. Then the second line.' }, FULL[1]];
	await land(two);
	await play();
	await readTo('Then the second line.');
	await press('Pause');
	rerender(<PresentOverlay {...(props as unknown as Parameters<typeof PresentOverlay>[0])} options={{ ...options, themeBase: '/other' }} />);
	await tick(50);
	await land(two);
	await play();
	expect(waits()).toBeNull();
	await tick(100);
	expect(speaking()).toContain('Then the second line.');
});

const LAST = [FULL[0], { ...FULL[1], text: 'Gamma line. Delta line.' }];
/** A member listening on the last slide, with a Play of their own pressed during the wait. `heard` lists each line as it starts. */
async function memberPlays() {
	const clips = async () => null;
	show({ live: { follow: { idx: 1, page: 0, lens: 'full', by: 'Sam' }, inertKeys: true, clips } });
	await tick();
	await press('Narration off — turn on to hear it spoken');
	await play();
	expect(waits()).toBe('press');
	return async (ms: number) => {
		const heard: string[] = [];
		for (let t = 0; t < ms; t += 50) {
			await tick(50);
			const line = document.querySelector('[data-cue][data-state="now"]:has([data-spoken="1"])')?.textContent?.trim() ?? '';
			if (line && line !== heard.at(-1)) heard.push(line);
		}
		return heard;
	};
}

it('a member who presses Play during the wait hears the slide once', async () => {
	const listen = await memberPlays();
	await land(LAST);
	expect(await listen(15_000)).toEqual(['Gamma line.', 'Delta line.']);
	expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
});

it('a member who presses Play during the wait can pause it', async () => {
	const listen = await memberPlays();
	await land(LAST);
	await readTo('Gamma line.');
	await press('Pause');
	expect(await listen(15_000)).not.toContain('Delta line.');
	expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
});

it('a member who takes their waiting Play back does not hear the slide when its reading lands', async () => {
	await memberPlays();
	await press('Pause');
	await land(LAST);
	await tick(1000);
	expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
});

it.each([['the presenter', false], ['a listening member', true]])('for %s, the quick reading never said is not kept above the full one', async (_who, member) => {
	const clips = async () => null;
	show(member ? { live: { follow: { idx: 0, page: 0, lens: 'full', by: 'Sam' }, inertKeys: true, clips } } : {});
	await tick();
	if (member) await press('Narration off — turn on to hear it spoken');
	else await play();
	await tick(1000);
	await land();
	await readTo('Full words of the first slide.');
	expect([...document.querySelectorAll('[data-past]')].map((e) => e.textContent)).toEqual([]);
});

it('a Play that waits through a change of slides still starts by itself', async () => {
	const { rerender, props } = show();
	await tick();
	await play();
	await tick(PLAY_WAIT_MS - 1);
	const next = <PresentOverlay {...(props as unknown as Parameters<typeof PresentOverlay>[0])} slides={['# One\n\nOther quick words.', SLIDES[1]]} />;
	await act(async () => {
		vi.advanceTimersByTime(1); // the 6 s end in the same commit as the new slides
		rerender(next);
	});
	await tick(PLAY_WAIT_MS + 100);
	expect(waits()).toBeNull();
	await readTo('Other quick words.');
});

it('a member listening to the presenter hears a slide once its full reading is in, or after 6 s, and sees no waiting button', async () => {
	const clips = async () => null;
	const live = (idx: number) => ({ follow: { idx, page: 0, lens: 'full', by: 'Sam' }, inertKeys: true, clips });
	const { rerender, props } = show({ live: live(0) });
	await tick();
	await press('Narration off — turn on to hear it spoken');
	await tick(3000);
	expect(speaking()).not.toContain('Quick words');
	expect(screen.queryByRole('button', { name: 'Play the presentation' })).toBeInTheDocument();
	expect(waits()).toBeNull();
	await land();
	await readTo('Full words of the first slide.');
	// A new set of slides, whose full reading never comes: the member still hears it.
	rerender(<PresentOverlay {...(props as unknown as Parameters<typeof PresentOverlay>[0])} slides={['# One\n\nFresh quick words.', SLIDES[1]]} live={live(1)} />);
	await tick(PLAY_WAIT_MS - 500);
	expect(speaking()).not.toContain('Quick second slide');
	await tick(600);
	await readTo('Quick second slide');
});

it('a listener who waits for the next sentence sees the ring and is told, until its sound comes', async () => {
	show({ live: { follow: { idx: 0, page: 0, lens: 'full', by: 'Sam' }, inertKeys: true, clips: async () => null } });
	await tick();
	await press('Narration off — turn on to hear it spoken');
	await land();
	await readTo('Full words of the first slide.');
	const ring = () => [document.querySelectorAll('[data-play-ring]').length, screen.queryByText('Waiting for the sound') !== null];
	expect(ring(), 'witness: sound is flowing').toEqual([0, false]);
	act(() => sound.set(true));
	await tick(100);
	expect(ring()).toEqual([1, true]);
	act(() => sound.set(false));
	await tick(100);
	expect(ring()).toEqual([0, false]);
});

it('on a full screen the controls fade, and a wait for sound brings them back until the sound comes', async () => {
	show({ live: { follow: { idx: 0, page: 0, lens: 'full', by: 'Sam' }, inertKeys: true, clips: async () => null } });
	await tick();
	await press('Narration off — turn on to hear it spoken');
	await land([{ ...FULL[0], text: 'A long line that is still being read while the test looks at it. '.repeat(12).trim() }, FULL[1]]);
	await readTo('A long line');
	await press('Fullscreen');
	const faded = () => document.querySelector('[data-smoke="pill"]')?.classList.contains('opacity-0');
	await tick(3000);
	expect(faded(), 'witness: the controls fade').toBe(true);
	act(() => sound.set(true));
	await tick(1000);
	expect(faded(), 'a short wait shows nothing').toBe(true);
	for (let i = 0; i < 4; i++) {
		await tick(2000);
		expect(faded()).toBe(false);
	}
	act(() => sound.set(false));
	await tick(3100);
	expect(faded()).toBe(true);
});

it('a press landing just as the held start goes, before the page has redrawn, stops it', () => {
	const calls: string[] = [];
	const reader = { playing: false, play: () => calls.push('play'), pause: () => calls.push('pause'), prime() {}, paused: () => false } as unknown as ReadAloudState;
	const set = ['# One'];
	const full = { text: 'Full words.', ownWords: false };
	const view = renderHook(
		({ projectedSet }: { projectedSet: string[] | null }) => {
			let press = () => false;
			const start = () => {
				reader.play();
				calls.push(press() ? 'stopped' : 'not stopped'); // the start has gone, and React has not committed it yet
			};
			const deck: PlayWaitDeck = { open: true, slide: 0, resolve: () => full, record: { idx: 0, ...full }, set, projectedSet, unwaitedSet: null, giveUp() {}, reader, bookend: false, greeting: false, greeted: false, listening: false, muted: true, following: false, start, stopDeck: () => calls.push('deck off') };
			const wait = usePlayWait(deck);
			press = wait.verbs.takeBack;
			usePlayWaitRelease(wait, { open: true, slide: 0, record: deck.record, reader, adopt() {}, start, running: () => true });
			return wait;
		},
		{ initialProps: { projectedSet: null as string[] | null } },
	);
	act(() => view.result.current.verbs.press());
	expect(view.result.current.kind).toBe('press');
	view.rerender({ projectedSet: set });
	expect(calls).toEqual(['play', 'pause', 'deck off', 'stopped']);
	expect(view.result.current.verbs.takeBack(), 'once it is drawn, the button is the reader\'s own again').toBe(false);
});

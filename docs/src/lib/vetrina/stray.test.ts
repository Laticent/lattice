// A stray press never ends a walkthrough (`takeover.onStray`). The promise under test: a run ends only when it
// finishes, on Escape, on Stop, or when the host stops it; and no press made while it runs reaches the app.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inputSeam } from './guard.js';
import { type RunContext, type RunHandle, type RunOptions, run } from './index.js';
import type { Narrator } from './narrate.js';

type Ctx = RunContext<Record<string, never>>;
let root: HTMLElement;
let app: HTMLButtonElement;
let field: HTMLTextAreaElement;
let handle: RunHandle | null = null;
let ended: string[] = [];
let appSaw: string[] = [];

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date', 'requestAnimationFrame', 'cancelAnimationFrame'] });
	// jsdom can only send untrusted events; the guard listens to real input alone.
	inputSeam.trusted = () => true;
	Element.prototype.animate ??= (() => ({ cancel() {}, finished: Promise.resolve() })) as never;
	root = document.createElement('div');
	app = document.createElement('button');
	app.textContent = 'App';
	field = document.createElement('textarea');
	root.append(app, field);
	document.body.append(root);
	ended = [];
	appSaw = [];
	for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'keydown', 'keyup', 'beforeinput', 'paste', 'drop']) root.addEventListener(t, (e) => appSaw.push(e.type));
});
afterEach(() => {
	handle?.stop();
	handle = null;
	root.remove();
	inputSeam.reset();
	vi.useRealTimers();
});

const start = (play: (ctx: Ctx) => Promise<void>, more: Partial<RunOptions<Record<string, never>>> = {}) => {
	handle = run({ root, actions: {}, play, intro: false, onStop: (r) => void ended.push(r), ...more });
	return handle;
};
const step = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const mouse = (type: string, x: number, y: number, { detail = 1, button = 0, ...more }: { detail?: number; button?: number; [k: string]: unknown } = {}) =>
	Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, detail, button }), { pointerId: 1, pointerType: 'mouse', isPrimary: true, ...more });
/** One whole press, in the order a browser sends it. Returns the events, so a test can read `defaultPrevented`. */
function tap(el: Element, o: { dx?: number; cancel?: boolean; type?: string } = {}): Record<string, Event> {
	const more = { pointerType: o.type ?? 'mouse' };
	const ev: Record<string, Event> = {};
	const send = (t: string, x: number) => {
		ev[t] = mouse(t, x, 50, more);
		el.dispatchEvent(ev[t]);
	};
	send('pointerdown', 50);
	if (o.dx) send('pointermove', 50 + o.dx);
	if (o.cancel) {
		send('pointercancel', 50 + (o.dx ?? 0));
		return ev;
	}
	send('pointerup', 50 + (o.dx ?? 0));
	send('mousedown', 50);
	send('mouseup', 50);
	send('click', 50);
	return ev;
}
const key = (k: string, el: Element = document.body, more: KeyboardEventInit = {}) => {
	const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, composed: true, ...more });
	el.dispatchEvent(e);
	el.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true, cancelable: true, composed: true, ...more }));
	return e;
};
const cont = () => document.querySelector<HTMLButtonElement>('.vetrina-continue');
const shown = (el: HTMLElement | null) => !!el && !el.hidden;
const forever = (ctx: Ctx) => new Promise<void>((_, no) => ctx.signal.addEventListener('abort', () => no(Object.assign(new Error('x'), { name: 'AbortError' }))));

describe('a stray press while the tour talks', () => {
	it('pauses on release, keeps the press from the app, and goes on from the same place', async () => {
		let arrived = false;
		start(async (ctx) => {
			const { wait } = await import('./stage.js');
			await wait(1000, ctx.signal);
			arrived = true;
			await forever(ctx);
		});
		await step(900); // 400 of settling in, 500 of the play's own second
		app.dispatchEvent(mouse('pointerdown', 50, 50));
		expect(handle?.paused).toBe(false); // decided on release: this could still become a scroll
		app.dispatchEvent(mouse('pointerup', 50, 50));
		const click = mouse('click', 50, 50);
		app.dispatchEvent(click);
		expect(handle?.paused).toBe(true);
		expect(click.defaultPrevented).toBe(true);
		expect(appSaw).toEqual([]);
		expect(ended).toEqual([]);
		expect(shown(cont())).toBe(true);
		await step(60_000); // a pause has no end of its own
		expect(arrived).toBe(false);
		cont()?.click();
		expect(handle?.paused).toBe(false);
		expect(shown(cont())).toBe(false);
		await step(480);
		expect(arrived).toBe(false); // the half second left was kept, not restarted and not spent
		await step(40);
		expect(arrived).toBe(true);
	});

	it.each([
		['a drag that scrolls', { dx: 40 }],
		['a touch the browser took for a scroll', { dx: 4, cancel: true, type: 'touch' }],
	])('%s does not pause it', async (_n, o) => {
		start(forever);
		await step(500);
		tap(app, o);
		expect(handle?.paused).toBe(false);
		expect(ended).toEqual([]);
		expect(appSaw).toEqual([]);
	});

	it('never cancels a pointer or touch event, so the page can still scroll and zoom', async () => {
		start(forever);
		await step(500);
		const ev = tap(app, { type: 'touch' });
		expect(ev.pointerdown.defaultPrevented).toBe(false);
		const wheel = new Event('wheel', { bubbles: true, cancelable: true });
		app.dispatchEvent(wheel);
		expect(wheel.defaultPrevented).toBe(false);
	});

	it('two fingers are a pinch, not a tap', async () => {
		start(forever);
		await step(500);
		app.dispatchEvent(mouse('pointerdown', 50, 50, { pointerType: 'touch' }));
		app.dispatchEvent(mouse('pointerdown', 90, 50, { pointerType: 'touch', pointerId: 2, isPrimary: false }));
		app.dispatchEvent(mouse('pointerup', 50, 50, { pointerType: 'touch' }));
		app.dispatchEvent(mouse('pointerup', 90, 50, { pointerType: 'touch', pointerId: 2, isPrimary: false }));
		expect(handle?.paused).toBe(false);
	});

	it('a click with no pointer behind it (a screen reader) pauses and moves focus to Play', async () => {
		start(forever);
		await step(500);
		app.dispatchEvent(mouse('click', 0, 0, { detail: 0 }));
		expect(handle?.paused).toBe(true);
		expect(document.activeElement).toBe(cont());
		expect(appSaw).toEqual([]);
	});

	it('a key pauses it, focuses Play, and Play gives the focus back', async () => {
		start(forever);
		await step(500);
		app.focus();
		const e = key('a', app);
		expect(e.defaultPrevented).toBe(true);
		expect(handle?.paused).toBe(true);
		expect(document.activeElement).toBe(cont());
		cont()?.click();
		expect(document.activeElement).toBe(app);
		expect(appSaw).toEqual([]);
	});

	it('the app taking the focus after the pause does not get to keep it, so Enter still continues', async () => {
		start(forever);
		await step(400);
		key('j');
		expect(document.activeElement).toBe(cont());
		app.focus(); // a menu that was still closing hands the focus to its button
		expect(document.activeElement).toBe(cont());
		cont()?.click();
		expect(document.activeElement).toBe(app);
	});

	it('takes the focus back twice, for a menu and then the page, and then lets it go', async () => {
		start(forever);
		await step(400);
		key('j');
		app.focus();
		app.focus();
		expect(document.activeElement).toBe(cont());
		app.focus();
		expect(document.activeElement).toBe(app);
	});

	it('Tab leaves Play for the app, and is not pulled back', async () => {
		start(forever);
		await step(400);
		key('j');
		key('Tab', cont() as HTMLElement);
		app.focus();
		expect(document.activeElement).toBe(app);
	});

	it('a key pressed while it is paused finds Play again, if the app took the focus away', async () => {
		start(forever);
		await step(500);
		key('a', app);
		app.focus();
		key('Enter', app);
		expect(document.activeElement).toBe(cont());
		expect(appSaw).toEqual([]);
	});

	it.each([
		['Tab', {}],
		['PageDown', {}],
		['Shift', {}],
		['F5', {}],
		['r', { ctrlKey: true }],
		['+', { metaKey: true }],
	])('%s %o is left to the browser', async (k, mod) => {
		start(forever);
		await step(500);
		expect(key(k, app, mod).defaultPrevented).toBe(false);
		expect(handle?.paused).toBe(false);
		expect(ended).toEqual([]);
	});

	it.each([['z'], ['x'], ['v'], ['s']])('Ctrl+%s never reaches the app', async (k) => {
		start(forever);
		await step(500);
		expect(key(k, field, { ctrlKey: true }).defaultPrevented).toBe(true);
		expect(appSaw).toEqual([]);
	});

	it.each(['beforeinput', 'paste', 'cut', 'drop', 'dragover'])('%s is canceled', async (type) => {
		start(forever);
		await step(500);
		const e = new Event(type, { bubbles: true, cancelable: true });
		field.dispatchEvent(e);
		expect(e.defaultPrevented).toBe(true);
		expect(appSaw).toEqual([]);
	});

	it('input made by code, not by a person, is the host at work', async () => {
		inputSeam.trusted = (e) => e.isTrusted;
		start(forever);
		await step(500);
		tap(app);
		key('Escape', app);
		expect(handle?.paused).toBe(false);
		expect(ended).toEqual([]);
		expect(appSaw).toContain('click');
	});

	it('takes the keyboard away from a field that had it', async () => {
		field.focus();
		start(forever);
		expect(document.activeElement).not.toBe(field);
	});

	it('marks the page while it holds input, and leaves no mark behind', async () => {
		start(forever);
		expect(document.documentElement.hasAttribute('data-vetrina-holding')).toBe(true);
		handle?.stop();
		expect(document.documentElement.hasAttribute('data-vetrina-holding')).toBe(false);
		tap(app);
		expect(appSaw).toContain('click');
	});
});

describe('the ways out', () => {
	it('Escape ends it, while it talks and while it is paused, and does nothing else', async () => {
		start(forever);
		await step(500);
		tap(app);
		const e = key('Escape', app);
		expect(e.defaultPrevented).toBe(true);
		expect(ended).toEqual(['exit']);
		expect(appSaw).toEqual([]);
	});

	it('Stop is a named button, always on screen, paused or not', async () => {
		start(forever);
		await step(500);
		const stop = document.querySelector<HTMLButtonElement>('.vetrina-exit');
		expect(stop?.getAttribute('aria-label')).toBe('Stop');
		expect(stop?.title).toBe('Stop');
		tap(app);
		expect(shown(stop)).toBe(true);
		stop?.click();
		expect(ended).toEqual(['exit']);
	});

	it('one button pauses it and plays it, in the same place, and keeps the keyboard', async () => {
		start(forever);
		await step(500);
		const b = document.querySelector<HTMLButtonElement>('.vetrina-pause');
		expect([b?.getAttribute('aria-label'), b?.title]).toEqual(['Pause', 'Pause']);
		b?.focus();
		b?.click();
		expect(handle?.paused).toBe(true);
		expect(cont()).toBe(b);
		expect([b?.getAttribute('aria-label'), b?.title]).toEqual(['Play', 'Play']);
		expect(document.activeElement).toBe(b);
		expect(document.querySelector('.vetrina-caption')?.textContent).toBe('PausedPlay goes on. Stop ends the tour.');
		b?.click();
		expect(handle?.paused).toBe(false);
		expect(b?.getAttribute('aria-label')).toBe('Pause');
		expect(document.querySelector<HTMLElement>('.vetrina-caption small')?.hidden).toBe(true);
	});
});

describe('onStray', () => {
	it("'ignore' keeps the press from the app and carries on", async () => {
		start(forever, { takeover: { onStray: 'ignore' } });
		await step(500);
		tap(app);
		key('a', app);
		expect(handle?.paused).toBe(false);
		expect(ended).toEqual([]);
		expect(appSaw).toEqual([]);
	});

	it("'end' is the old behavior: the first press ends it and reaches the app", async () => {
		start(forever, { takeover: { onStray: 'end' } });
		await step(500);
		expect(document.querySelector('.vetrina-exit')?.getAttribute('aria-label')).toBe('Exit the demo');
		expect(document.querySelector('.vetrina-pause')).toBeNull();
		tap(app);
		expect(ended).toEqual(['takeover']);
		expect(appSaw).toEqual(['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']);
	});
});

describe('your turn', () => {
	const turn = (ctx: Ctx, more: object = {}) =>
		ctx.awaitUser({ match: (e) => e.target === app, target: () => app, hint: 'Not that one. Press App.', timeout: 5000, onTimeout: 'resume', ...more });

	it('the right press reaches the app first, then the tour goes on', async () => {
		let got = '';
		start(async (ctx) => {
			got = (await turn(ctx)).type;
			appSaw.push('tour');
			await forever(ctx);
		});
		await step(500);
		tap(app);
		await step(200);
		expect(got).toBe('pointerdown');
		expect(appSaw).toEqual(['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'tour']);
		expect(handle?.paused).toBe(false);
	});

	it('a wrong press says where to press, keeps the turn open and restarts its time', async () => {
		let got = '';
		start(async (ctx) => {
			got = (await turn(ctx)).type;
			await forever(ctx);
		});
		await step(400 + 4000);
		tap(field);
		await step(200);
		expect(document.querySelector('.vetrina-narration')?.textContent).toBe('Not that one. Press App.');
		expect(handle?.paused).toBe(false);
		expect(appSaw).toEqual([]);
		await step(4000); // past the first window, inside the restarted one
		expect(got).toBe('');
		await step(1000);
		expect(got).toBe('vetrina:timeout');
		expect(ended).toEqual([]);
	});

	it('wrong presses cannot hold it forever: the time restarts twice at most', async () => {
		let got = '';
		start(async (ctx) => {
			got = (await turn(ctx)).type;
			await forever(ctx);
		});
		await step(400);
		for (let i = 0; i < 8; i++) {
			await step(4000);
			tap(field);
		}
		expect(got).toBe('vetrina:timeout');
	});

	it('a press dragged off the target is not the right press', async () => {
		let got = '';
		start(async (ctx) => {
			got = (await turn(ctx)).type;
			await forever(ctx);
		});
		await step(500);
		tap(app, { dx: 4, cancel: true, type: 'touch' });
		await step(300);
		expect(got).toBe('');
	});

	it('a turn with nothing to point at pauses on a wrong press', async () => {
		start(async (ctx) => {
			await ctx.awaitUser({ match: (e) => e.target === app });
		});
		await step(500);
		tap(field);
		expect(handle?.paused).toBe(true);
	});

	it('says so when the control is gone', async () => {
		let got = '';
		start(async (ctx) => {
			got = (await turn(ctx, { timeout: 60_000, alive: () => app.isConnected })).type;
			await forever(ctx);
		});
		await step(500);
		app.remove();
		await step(2500);
		expect(got).toBe('vetrina:gone');
	});

	it('handOver lets the user work in the app, and the press after it is a stray again', async () => {
		start(async (ctx) => {
			const { wait } = await import('./stage.js');
			await ctx.handOver(() => wait(1000, ctx.signal));
			await forever(ctx);
		});
		await step(500);
		key('a', field);
		expect(appSaw).toEqual(['keydown', 'keyup']);
		expect(handle?.paused).toBe(false);
		await step(1200);
		key('b', field);
		expect(appSaw).toEqual(['keydown', 'keyup']);
		expect(handle?.paused).toBe(true);
	});
});

describe('pausing by the host, a hidden tab, and the voice', () => {
	it('a held pause shows the reason, no Play, and only the host lets go', async () => {
		start(forever);
		await step(500);
		handle?.pause({ note: 'Turn your phone back to go on.', hold: true });
		await step(200);
		expect(document.querySelector('.vetrina-narration')?.textContent).toBe('Turn your phone back to go on.');
		expect(shown(cont())).toBe(false);
		handle?.resume();
		expect(handle?.paused).toBe(false);
	});

	it('a hold that ends does not undo the pause the user made', async () => {
		start(forever);
		await step(500);
		tap(app);
		handle?.pause({ note: 'x', hold: true });
		handle?.resume();
		expect(handle?.paused).toBe(true);
		expect(shown(cont())).toBe(true);
	});

	describe('a voice that did not load', () => {
		/** Speaks each line, or fails it, in the order given. Notes every take. */
		const flaky = (takes: string[], ...ok: boolean[]): Narrator => ({
			voiced: true,
			speak: (text, o) => {
				takes.push(text);
				const heard = ok.shift() ?? true;
				return { done: Promise.resolve().then(() => (heard ? undefined : o.onUnheard?.())), cancel: () => {} };
			},
		});
		const note = () => document.querySelector('.vetrina-narration')?.textContent ?? '';
		const lines = (...all: string[]) => async (ctx: Ctx) => {
			for (const l of all) await ctx.narrator.speak(l, { signal: ctx.signal }).done;
			await forever(ctx);
		};

		it('pauses and says so, and Play speaks the same line again', async () => {
			const takes: string[] = [];
			start(lines('one', 'two'), { narrate: flaky(takes, false) });
			await step(500);
			expect(handle?.paused).toBe(true);
			expect(note()).toContain("The voice didn't load.");
			expect(shown(cont())).toBe(true);
			cont()?.click();
			await step(500);
			expect(handle?.paused).toBe(false);
			expect(note()).not.toContain("didn't load");
			expect(takes).toEqual(['one', 'one', 'two']);
		});

		it('failing again, it says that Play goes on without it, and then does not ask at each line', async () => {
			const takes: string[] = [];
			start(lines('one', 'two', 'three'), { narrate: flaky(takes, false, false, false, false, false) });
			await step(500);
			expect(note()).toBe("The voice didn't load. Press Play to try again.");
			// Play means one thing here, and the line that says "Play goes on" is not under it.
			expect(document.querySelector<HTMLElement>('.vetrina-caption small')?.hidden).toBe(true);
			cont()?.click();
			await step(500);
			expect(handle?.paused).toBe(true);
			expect(note()).toBe("The voice still won't load. Press Play to go on without it.");
			cont()?.click();
			await step(500);
			expect(handle?.paused).toBe(false);
			expect(takes).toEqual(['one', 'one', 'one', 'two', 'three']);
		});

		it('after a line that was heard, a new failure is said again', async () => {
			start(lines('one', 'two', 'three'), { narrate: flaky([], false, true, false) });
			await step(500);
			cont()?.click();
			await step(500);
			expect(handle?.paused).toBe(true);
			expect(note()).toContain("The voice didn't load.");
		});
	});

	describe('a hidden tab', () => {
		const see = async (state: 'hidden' | 'visible') => {
			vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
			document.dispatchEvent(new Event('visibilitychange'));
			await step(0);
		};
		afterEach(() => vi.restoreAllMocks());
		const voice = (canSpeak?: () => Promise<boolean>): Narrator => ({ voiced: true, speak: () => ({ done: Promise.resolve(), cancel: () => {} }), ...(canSpeak ? { canSpeak } : {}) });

		it('pauses it, and it goes on by itself when the page is back', async () => {
			start(forever);
			await step(500);
			await see('hidden');
			expect(handle?.paused).toBe(true);
			await see('visible');
			expect(handle?.paused).toBe(false);
		});

		it('a pause the viewer made outlasts it', async () => {
			start(forever);
			await step(500);
			tap(app);
			await see('hidden');
			await see('visible');
			expect(handle?.paused).toBe(true);
		});

		it('a pause the host asked for outlasts it', async () => {
			start(forever);
			await step(500);
			await see('hidden');
			handle?.pause();
			await see('visible');
			expect(handle?.paused).toBe(true);
		});

		it('a voice that can sound goes on; one that would stay silent waits for Play', async () => {
			for (const [narrate, paused] of [
				[voice(async () => true), false],
				[voice(async () => false), true],
				[voice(() => Promise.reject(new Error('x'))), true],
				[voice(), true],
			] as const) {
				start(forever, { narrate });
				await step(500);
				await see('hidden');
				await see('visible');
				expect(handle?.paused).toBe(paused);
				if (paused) expect(shown(cont())).toBe(true);
				handle?.stop();
			}
		});

		it('hidden again before the voice has answered, it stays paused', async () => {
			let answer: (yes: boolean) => void = () => {};
			start(forever, { narrate: voice(() => new Promise((r) => (answer = r))) });
			await step(500);
			await see('hidden');
			await see('visible');
			await see('hidden');
			answer(true);
			await step(0);
			expect(handle?.paused).toBe(true);
		});

		it('the host still holds it after the page is back', async () => {
			start(forever);
			await step(500);
			await see('hidden');
			handle?.pause({ note: 'x', hold: true });
			await see('visible');
			expect(handle?.paused).toBe(true);
			handle?.resume();
			expect(handle?.paused).toBe(false);
		});
	});

	it('stops the voice at once, and Play repeats the sentence from its start, unlocking audio in the press', async () => {
		const log: string[] = [];
		const word = (display: string, start: number, end: number) => ({ display, start, end });
		const narrator = {
			voiced: true,
			speak: (_t: string, o: Parameters<Narrator['speak']>[1]) => {
				log.push(`speak@${o.fromMs ?? 0}`);
				const t = setTimeout(() => o.onWord?.({ index: 2, text: 'Three', startMs: 1500, endMs: 1900 }), 1500);
				let end: () => void = () => {};
				const done = new Promise<void>((r) => {
					end = r;
				});
				o.signal.addEventListener('abort', () => {
					clearTimeout(t);
					log.push('silent');
					end();
				});
				return { done, cancel: () => end() };
			},
			plan: () => ({ duration: 2000, cues: [{ start: 0, end: 900, words: [word('One', 0, 400)] }, { start: 1000, end: 2000, words: [word('Two', 1000, 1400), word('Three', 1500, 1900)] }] }) as never,
			unlock: () => void log.push('unlock'),
		} satisfies Narrator;
		start(
			async (ctx) => {
				const line = ctx.narrator.speak('One. Two three.', { signal: ctx.signal });
				await line.done;
				log.push('done');
				await forever(ctx);
			},
			{ narrate: narrator },
		);
		await step(400 + 1600);
		tap(app);
		expect(log).toEqual(['speak@0', 'silent']);
		await step(5000);
		expect(log).toEqual(['speak@0', 'silent']); // the line is not over: it is waiting
		cont()?.click();
		expect(log).toEqual(['speak@0', 'silent', 'unlock', 'speak@1000']);
	});
});

describe('what a turn lets through, and for how long', () => {
	/** A turn on `el` that runs on (time 7 s), and everything it ended with. */
	const turn =
		(got: string[], el: HTMLElement = app) =>
		async (ctx: Ctx) => {
			const match = (e: Event) => (e.type === 'keydown' ? document.activeElement === el && ['Enter', ' ', 'a'].includes((e as KeyboardEvent).key) : el.contains(e.target as Node));
			got.push((await ctx.awaitUser({ match, target: el, hint: 'Not that one', timeout: 7000, onTimeout: 'resume' })).type);
			await forever(ctx);
		};
	const edit = (t: string, el: Element) => {
		const e = new Event(t, { bubbles: true, cancelable: true });
		el.dispatchEvent(e);
		return e;
	};
	const down = (k: string, el: Element, more: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }));
	const up = (k: string, el: Element) => el.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true, cancelable: true }));
	const bareClick = (el: Element) => el.dispatchEvent(mouse('click', 0, 0, { detail: 0 }));

	for (const how of ['key', 'pointer'])
		it(`after a turn done by ${how}, nothing more gets in: no typing, paste, drop or screen-reader click`, async () => {
			const got: string[] = [];
			start(turn(got));
			await step(500);
			app.focus();
			if (how === 'key') key('Enter', app);
			else tap(app);
			await step(20);
			expect(got).toHaveLength(1);
			await step(1000);
			appSaw = [];
			for (const t of ['beforeinput', 'paste', 'drop']) edit(t, field);
			bareClick(field);
			expect(appSaw).toEqual([]);
		});

	it('while the key is still down and the turn has landed, an edit is held but the click Space makes on its way up is not', async () => {
		const got: string[] = [];
		start(turn(got));
		await step(500);
		app.focus();
		down(' ', app);
		await step(600);
		expect(got).toEqual(['keydown']);
		appSaw = [];
		edit('drop', field);
		expect(appSaw).toEqual([]);
		up(' ', app);
		bareClick(app);
		expect(appSaw).toEqual(['keyup', 'click']);
		await step(10);
		bareClick(app);
		expect(appSaw).toEqual(['keyup', 'click']);
	});

	it.each([
		['moving the focus from the control to Stop', () => (app.focus(), document.querySelector<HTMLElement>('.vetrina-exit')?.focus())],
		['dragging a file over the control', () => edit('dragover', app)],
		['a key that was already down when the turn began', () => (app.focus(), down('Enter', app, { repeat: true }))],
		['the other mouse button on the control', () => (app.dispatchEvent(mouse('pointerdown', 5, 5, { button: 2 })), app.dispatchEvent(mouse('pointerup', 5, 5, { button: 2 })), edit('contextmenu', app))],
		['a long press, which asks for a menu', () => (app.dispatchEvent(mouse('pointerdown', 5, 5)), edit('contextmenu', app), app.dispatchEvent(mouse('pointerup', 5, 5)))],
	])('%s is not the step, and the turn still runs out', async (_, act) => {
		const got: string[] = [];
		start(turn(got));
		await step(500);
		act();
		await step(3000);
		expect(got).toEqual([]);
		await step(12_000);
		expect(got).toEqual(['vetrina:timeout']);
	});

	it('a key typed the moment after the right press belongs to the app, when the turn hands it over', async () => {
		const got: string[] = [];
		start(async (ctx) => {
			got.push((await ctx.awaitUser({ match: (e) => field.contains(e.target as Node), target: field, hint: 'Not that one', keep: true })).type);
			await forever(ctx);
		});
		await step(500);
		field.dispatchEvent(mouse('pointerdown', 5, 5));
		field.dispatchEvent(mouse('pointerup', 5, 5));
		field.dispatchEvent(mouse('mousedown', 5, 5));
		field.dispatchEvent(mouse('mouseup', 5, 5));
		field.dispatchEvent(mouse('click', 5, 5));
		appSaw = [];
		expect(key('z', document.body).defaultPrevented).toBe(false); // the focus may not have moved yet
		field.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', bubbles: true, cancelable: true }));
		expect(appSaw).toEqual(['keydown']);
		await step(10);
		expect(got).toEqual(['pointerdown']);
		expect(document.querySelector('.vetrina-narration')?.textContent).not.toBe('Not that one');
	});

	describe('what comes late', () => {
		const down = (k: string, el: Element, more: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more }));
		const up = (k: string, el: Element) => el.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true, cancelable: true }));
		const turnOn = (el: HTMLElement, more = {}) => ({ match: (e: Event) => (e.type === 'keydown' ? [' ', 'Enter'].includes((e as KeyboardEvent).key) && e.target === el : el.contains(e.target as Node)), target: el, hint: 'Not that one', ...more });

		it('a click that comes after its press has landed does not do the next turn', async () => {
			const next = document.createElement('button');
			root.append(next);
			const done: string[] = [];
			start(async (ctx) => {
				await ctx.awaitUser(turnOn(app));
				done.push('first');
				await ctx.awaitUser(turnOn(next));
				done.push('second');
				await forever(ctx);
			});
			await step(500);
			app.dispatchEvent(mouse('pointerdown', 5, 5));
			app.dispatchEvent(mouse('pointerup', 5, 5));
			await step(200);
			app.dispatchEvent(mouse('click', 5, 5));
			await step(10);
			expect(done).toEqual(['first']);
			tap(next);
			await step(10);
			expect(done).toEqual(['first', 'second']);
		});

		it('a key whose release never came lets nothing else through', async () => {
			start(async (ctx) => {
				await ctx.awaitUser(turnOn(app));
				await forever(ctx);
			});
			await step(500);
			down('Enter', app); // it opened a window of the system's, which got the release
			await step(1000);
			appSaw = [];
			app.dispatchEvent(mouse('click', 0, 0, { detail: 0 }));
			expect(appSaw).toEqual([]);
		});

		it('an allowed key whose release went to another window lets no edit through', async () => {
			start(async (ctx) => {
				await ctx.awaitUser(turnOn(app, { allow: (e: Event) => (e as KeyboardEvent).key === 'ArrowDown' }));
			});
			await step(500);
			down('ArrowDown', app);
			document.defaultView?.dispatchEvent(new Event('blur'));
			appSaw = [];
			for (const t of ['beforeinput', 'paste', 'drop']) field.dispatchEvent(new Event(t, { bubbles: true, cancelable: true }));
			field.dispatchEvent(mouse('click', 0, 0, { detail: 0 }));
			expect(appSaw).toEqual([]);
		});

		it('Space still presses the control when another key comes before it is let go', async () => {
			start(async (ctx) => {
				await ctx.awaitUser(turnOn(app));
				await forever(ctx);
			});
			await step(500);
			down(' ', app);
			down('a', app);
			up('a', app);
			await step(5);
			appSaw = [];
			up(' ', app);
			app.dispatchEvent(mouse('click', 0, 0, { detail: 0 }));
			expect(appSaw).toContain('click');
			await step(5);
			appSaw = [];
			app.dispatchEvent(mouse('click', 0, 0, { detail: 0 }));
			expect(appSaw).toEqual([]);
		});
	});

	it('dictating or pasting into the field the turn is about is the user doing it', async () => {
		for (const t of ['beforeinput', 'paste']) {
			const got: string[] = [];
			start(turn(got, field));
			await step(500);
			appSaw = [];
			expect(edit(t, field).defaultPrevented).toBe(false);
			expect(appSaw).toEqual([t]);
			await step(20);
			expect(got).toEqual([t]);
			handle?.stop();
		}
	});

	it('Tab, Shift and the arrows are ways to get there, and Enter on the control goes on', async () => {
		const got: string[] = [];
		start(turn(got));
		await step(500);
		for (const k of ['Shift', 'Tab', 'ArrowDown']) key(k);
		expect(ended).toEqual([]);
		app.focus();
		key('Enter', app);
		await step(20);
		expect(got).toEqual(['keydown']);
	});
});

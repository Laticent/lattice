import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunContext } from '../../../lib/vetrina';
import { saveSettings } from '../studio-store';
import { LESSONS, loadLesson } from './catalog';
import { aimsAt, card, type LessonActions, type LessonEnv, TAKEOVER_LINE, visible, yourTurn } from './lesson-kit';
import { LESSON_LINES, SHARED_LINES } from './lines';
import { LessonStopped } from './steps';

// Lessons answer one question each (2026-10-05-studio-lessons.md). These pin the two contracts the
// palette and the user depend on: every catalog row loads a real script, and a "your turn" beat
// resolves the three ways the design promises — the user did it, the lesson did it after they
// waited, or (for a step the lesson must never take, like a download) nobody did.

/** A button jsdom reports as on screen. jsdom lays nothing out, so every box is 0×0 by default. */
function onScreen(attrs: Record<string, string>): HTMLButtonElement {
	const el = document.createElement('button');
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
	el.getBoundingClientRect = () => ({ x: 0, y: 0, width: 40, height: 20, top: 0, left: 0, right: 40, bottom: 20, toJSON: () => ({}) });
	document.body.appendChild(el);
	return el;
}

/** A run context on a still stage that records what it says and does. `user` decides what
 *  `awaitUser` resolves with: a real event (the user acted) or the runner's timeout event. */
function harness(user: 'acts' | 'waits') {
	const log: string[] = [];
	const actions: LessonActions = {
		run: (id) => void log.push(`run:${id}`),
		press: () => void log.push('press'),
		menu: (open) => void log.push(`menu:${open}`),
		setPalette: (n) => void log.push(`palette:${n}`),
		appendSlide: () => void log.push('append'),
		type: (_t, text) => void log.push(`type:${text}`),
	};
	const ctx = {
		stage: {
			say: (t: string) => void log.push(`say:${t}`),
			point: async () => void log.push('point'),
			press: async () => void log.push('click'),
			gesture: async () => {},
			reduced: true,
			still: true,
			pace: 1,
		},
		actions,
		signal: new AbortController().signal,
		type: async () => {},
		awaitUser: vi.fn(async () => new Event(user === 'acts' ? 'pointerdown' : 'vetrina:timeout')),
	} as unknown as RunContext<LessonActions>;
	return { log, ctx };
}

afterEach(() => {
	document.body.innerHTML = '';
	localStorage.clear();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

/** Run one lesson, or one beat, on a fake clock and step the clock to its end. A beat really waits:
 *  the user's seven-second turn (TURN_MS), a settle's poll of up to four seconds. On the real clock
 *  this file spent 53 s sleeping (HARD RULE #32); here the same code runs, the same waits elapse in
 *  order, and the assertions read the same log. vetrina's `wait` and `waitFor` keep time with
 *  setTimeout and performance.now, which the fake clock owns. */
async function onFakeClock<T>(run: () => Promise<T>): Promise<T> {
	vi.useFakeTimers();
	try {
		const done = run();
		done.catch(() => {}); // a rejection is re-thrown by the await below, after the clock has run
		await vi.runAllTimersAsync();
		return await done;
	} finally {
		vi.useRealTimers();
	}
}

describe('the lesson catalog', () => {
	it('has unique kebab ids, a question, and search words for every lesson', () => {
		expect(new Set(LESSONS.map((l) => l.id)).size).toBe(LESSONS.length);
		for (const l of LESSONS) {
			expect(l.id).toMatch(/^[a-z][a-z-]*$/);
			expect(l.question).toMatch(/^How do I .+\?$/);
			expect(l.keywords.length).toBeGreaterThan(0);
		}
	});

	it('loads a script for every lesson, on a phone and on a desktop', async () => {
		for (const l of LESSONS) {
			const build = await loadLesson(l.id);
			expect(build, l.id).not.toBeNull();
			for (const mobile of [true, false]) {
				expect(typeof build?.({ mobile, palette: 'cuoio', palettes: ['cuoio', 'carbone'], can: () => true, ownMode: () => false, blank: () => false, deckId: () => 'a' })).toBe('function');
			}
		}
	});

	it('an unknown id loads nothing rather than throwing', async () => {
		expect(await loadLesson('does-not-exist')).toBeNull();
	});
});

describe('a "your turn" beat', () => {
	it('moves on without acting when the user presses the control', async () => {
		onScreen({ 'data-demo': 'share' });
		const { log, ctx } = harness('acts');
		const who = await onFakeClock(() => yourTurn(ctx, { say: 'Click Share.', target: '[data-demo="share"]', perform: (a) => a.run('share') }));
		expect(who).toBe('user');
		expect(log).not.toContain('run:share');
	});

	it('does the step itself, and says so, when the user waits', async () => {
		onScreen({ 'data-demo': 'share' });
		const { log, ctx } = harness('waits');
		const who = await onFakeClock(() => yourTurn(ctx, { say: 'Click Share.', target: '[data-demo="share"]', perform: (a) => a.run('share') }));
		expect(who).toBe('lesson');
		expect(log).toContain(`say:${TAKEOVER_LINE}`);
		expect(log).toContain('run:share');
	});

	it('never takes a step that has no perform — the download stays the user’s', async () => {
		onScreen({ 'data-demo': 'pdf-download' });
		const { log, ctx } = harness('waits');
		const who = await onFakeClock(() => yourTurn(ctx, { say: 'Click Download PDF.', target: '[data-demo="pdf-download"]' }));
		expect(who).toBe('nobody');
		expect(log).not.toContain(`say:${TAKEOVER_LINE}`);
	});

	it('performs without waiting when the control is not on screen at this width', async () => {
		const { log, ctx } = harness('acts');
		const who = await onFakeClock(() => yourTurn(ctx, { say: 'Click the palette icon.', target: '[data-demo="theme"]', perform: (a) => a.setPalette('carbone'), missing: 'I’ll switch one for you.' }));
		expect(who).toBe('lesson');
		expect(ctx.awaitUser).not.toHaveBeenCalled();
		expect(log).toContain('say:I’ll switch one for you.');
		expect(log).toContain('palette:carbone');
	});
});

describe('a "your turn" beat whose control is missing', () => {
	it('does nothing unless it can say what it is doing instead', async () => {
		// Performing under the beat's own "Click X" line would edit the deck while telling the user it
		// was their turn — what "Write a slide" did at the Read stop before this rule.
		const { log, ctx } = harness('waits');
		const who = await onFakeClock(() => yourTurn(ctx, { say: 'Click at the end of your text.', target: '#nowhere', perform: (a) => a.appendSlide('# x') }));
		expect(who).toBe('nobody');
		expect(log).not.toContain('append');
	});
});

describe('targets', () => {
	it('visible() skips hidden copies and finds the one on screen', () => {
		const hidden = document.createElement('button');
		hidden.setAttribute('aria-label', 'Present');
		document.body.appendChild(hidden);
		const shown = onScreen({ 'data-demo': 'present' });
		expect(visible('[aria-label="Present"]', '[data-demo="present"]')()).toBe(shown);
	});

	it('visible() skips a copy inside an inert layer, even one with a real box', () => {
		// The Studio's pre-paint skeleton keeps an exact copy of the header inside an inert,
		// aria-hidden layer. Aiming at it made the user's click on the real button end the lesson.
		const layer = document.createElement('div');
		layer.setAttribute('inert', '');
		document.body.appendChild(layer);
		const ghost = onScreen({ 'aria-label': 'Present' });
		layer.appendChild(ghost);
		const real = onScreen({ 'aria-label': 'Present' });
		expect(visible('[aria-label="Present"]')()).toBe(real);
	});

	it('a press inside the control, or Enter on it, counts as aiming at it', () => {
		const el = onScreen({});
		const inner = document.createElement('span');
		el.appendChild(inner);
		const press = new Event('pointerdown');
		Object.defineProperty(press, 'target', { value: inner });
		expect(aimsAt(el, press)).toBe(true);
		el.focus();
		expect(aimsAt(el, new KeyboardEvent('keydown', { key: 'Enter' }))).toBe(true);
		expect(aimsAt(el, new KeyboardEvent('keydown', { key: 'a' }))).toBe(false);
	});

	it('an arrow key inside the target’s menu counts, so a keyboard user can finish a two-step lesson', () => {
		const menu = document.createElement('div');
		menu.setAttribute('role', 'menu');
		const first = document.createElement('div');
		first.tabIndex = -1;
		const target = document.createElement('div');
		menu.append(first, target);
		document.body.appendChild(menu);
		first.focus();
		expect(aimsAt(target, new KeyboardEvent('keydown', { key: 'ArrowDown' }))).toBe(true);
		expect(aimsAt(target, new KeyboardEvent('keydown', { key: 'Escape' }))).toBe(false);
	});
});

/** Is this run over, and how? A lesson that returns is done; one that throws is not (the runner's `error` ending). */
const ending = (run: () => Promise<unknown>): Promise<'done' | 'stopped'> =>
	onFakeClock(() =>
		run().then(
			() => 'done' as const,
			(e) => {
				if (e instanceof LessonStopped) return 'stopped' as const;
				throw e;
			},
		),
	);

const env = (over: Partial<LessonEnv> = {}): LessonEnv => ({ mobile: false, palette: 'cuoio', palettes: ['cuoio', 'carbone'], can: () => true, ownMode: () => false, blank: () => false, deckId: () => 'a', ...over });

/** The screen `use-breakpoint` reads. */
function screen(kind: 'phone' | 'phone on its side' | 'desktop'): void {
	vi.stubGlobal('matchMedia', (q: string) => ({
		matches: kind === 'phone' ? /max-width: (699|1099)px/.test(q) : kind === 'phone on its side' ? q.includes('orientation: landscape') : false,
		media: q,
		addEventListener() {},
		removeEventListener() {},
	}));
}

describe('a lesson ends as done only when it was', () => {
	// The pattern behind "Lesson done" for lessons nobody could follow: a missing control returned quietly. With no
	// Studio on the page at all, every lesson must now end unfinished, and say so.
	it.each(LESSONS.map((l) => l.id))('%s: with its controls missing, it stops and says so', async (id) => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const build = await loadLesson(id);
		const { log, ctx } = harness('waits');
		expect(await ending(async () => build?.(env())(ctx))).toBe('stopped');
		expect(log).toContain(`say:${SHARED_LINES.stuck}`);
		expect(log.some((l) => /^(run|press|append|palette)/.test(l)), 'it changes nothing it cannot point at').toBe(false);
	});

	it('a press that changes nothing ends the lesson too', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		onScreen({ 'data-demo': 'present' });
		const build = await loadLesson('present');
		const { log, ctx } = harness('acts');
		expect(await ending(async () => build?.(env())(ctx))).toBe('stopped');
		expect(log).toContain(`say:${SHARED_LINES.stuck}`);
	});

	it('"Fix all" with nothing to fix says so and brings a slide that needs it', async () => {
		vi.spyOn(console, 'warn').mockImplementation(() => {});
		const build = await loadLesson('fix-all');
		const { log, ctx } = harness('waits');
		onScreen({ 'data-assessed-chars': '120' });
		await ending(async () => build?.(env({ can: (id) => id !== 'fix-all' || log.includes('append') }))(ctx));
		expect(log.indexOf(`say:${LESSON_LINES['fix-all'].nothing}`)).toBeGreaterThan(-1);
		expect(log.filter((l) => l === 'append')).toHaveLength(1);
	});

	it('"Fix all" never says there is nothing to fix before the Studio has checked the deck', async () => {
		const build = await loadLesson('fix-all');
		const { log, ctx } = harness('waits');
		expect(await ending(async () => build?.(env({ can: (id) => id !== 'fix-all' }))(ctx))).toBe('stopped');
		expect(log).not.toContain(`say:${LESSON_LINES['fix-all'].nothing}`);
		expect(log).toContain(`say:${SHARED_LINES.stuck}`);
	});
});

describe('a phone held sideways has no controls', () => {
	it.each(LESSONS.map((l) => l.id))('%s: it asks for the phone to be turned before anything else, and waits', async (id) => {
		screen('phone on its side');
		const build = await loadLesson(id);
		const { log, ctx } = harness('waits');
		expect(await ending(async () => build?.(env())(ctx))).toBe('stopped');
		expect(log.filter((l) => l.startsWith('say:'))).toEqual([`say:${SHARED_LINES.upright}`]);
	});

	it('it goes on once the phone is upright', async () => {
		screen('phone on its side');
		onScreen({ 'data-demo': 'present' });
		const build = await loadLesson('present');
		const { log, ctx } = harness('waits');
		ctx.actions.run = (id) => {
			log.push(`run:${id}`);
			const d = onScreen({ role: 'dialog', 'aria-label': 'Present' });
			expect(d).toBeTruthy();
		};
		const say = ctx.stage.say;
		ctx.stage.say = ((t: string, ...rest: unknown[]) => {
			if (t === SHARED_LINES.upright) screen('phone');
			return (say as (...a: unknown[]) => unknown)(t, ...rest);
		}) as typeof say;
		expect(await ending(async () => build?.(env())(ctx))).toBe('done');
		expect(log).toContain('run:present');
		expect(log).toContain(`say:${LESSON_LINES.present.swipe}`);
	});
});

describe('Building and Polish lessons', () => {
	it('"Add a chart" opens the gallery for a user who waits, then types the search for them', async () => {
		onScreen({ 'aria-label': 'New slide' });
		const editor = onScreen({ id: 'studio-pane-editor' });
		saveSettings({ editMode: 'source' });
		const build = await loadLesson('add-chart');
		const { log, ctx } = harness('waits');
		// The gallery appears once the lesson opens it, and closes with the card.
		let gallery: HTMLInputElement | null = null;
		ctx.actions.run = (id) => {
			log.push(`run:${id}`);
			gallery = document.createElement('input');
			gallery.setAttribute('aria-label', 'Search slides');
			gallery.getBoundingClientRect = editor.getBoundingClientRect;
			document.body.appendChild(gallery);
		};
		ctx.actions.type = (_t, text) => {
			log.push(`type:${text}`);
			onScreen({ 'aria-label': 'Insert bar — a chart' });
		};
		ctx.actions.press = () => {
			log.push('press');
			gallery?.remove();
		};
		expect(await ending(async () => build?.(env())(ctx))).toBe('done');
		expect(log).toContain('run:insert');
		expect(log).toContain('type:chart');
		expect(log.filter((l) => l === 'press')).toHaveLength(1);
	});

	it('"Check my deck" with Coach already open does not ask for the toggle that would close it', async () => {
		onScreen({ 'data-demo': 'coach-read' });
		onScreen({ 'aria-label': 'Toggle Coach' });
		const build = await loadLesson('coach');
		const { log, ctx } = harness('waits');
		expect(await ending(async () => build?.(env())(ctx))).toBe('done');
		expect(log).not.toContain(`say:${LESSON_LINES.coach.press}`);
		expect(log.some((l) => l.startsWith('run:'))).toBe(false);
		expect(log).toContain(`say:${LESSON_LINES.coach.list}`);
	});

	it('a gallery card is found under both label shapes, the plain one and the search-ranked one', async () => {
		onScreen({ 'aria-label': 'Insert bar, 87% as close a match as the top result — Use when…' });
		onScreen({ 'aria-label': 'Insert bar-race — not this one' });
		expect(visible(...card('bar'))()?.getAttribute('aria-label')).toMatch(/^Insert bar,/);
	});
});

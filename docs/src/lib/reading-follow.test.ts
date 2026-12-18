import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFocusHub } from './fuoco/hub';
import { READ_LINE } from './fuoco/read';
import { byHeadings, createTextOutliner } from './fuoco/text-outline';
import { markReaderIntent } from './reader-intent';
import { followReader } from './reading-follow';

// THE HUB SIDE OF A READER'S SCROLL (lib/reading-follow.ts). A pane of 14 sections, 120 px each, 400 px tall, reports
// the section at its reading line to a real hub; the preview is the hub's subscriber. jsdom has no layout, so the pane's
// geometry is set by hand and its scroll is a `scroll` event after `scrollTop` moves.

const N = 14;
const TEXT = Array.from({ length: N }, (_, i) => `# Heading ${i + 1}\nbody ${i + 1}\n`).join('');
const SECTION = 120;
const VIEW = 400;

function pane() {
	const el = document.createElement('div');
	document.body.appendChild(el);
	let top = 0;
	Object.defineProperty(el, 'clientHeight', { value: VIEW });
	Object.defineProperty(el, 'scrollHeight', { value: N * SECTION });
	Object.defineProperty(el, 'scrollTop', { get: () => top, set: (v: number) => (top = v) });
	return {
		el,
		/** The reader's own scroll: a wheel on the pane, then the scroll it causes. */
		read(to: number) {
			el.dispatchEvent(new WheelEvent('wheel', { deltaY: to - top }));
			top = to;
			el.dispatchEvent(new Event('scroll'));
		},
		/** The app's scroll (a reveal): no input event. */
		reveal(to: number) {
			top = to;
			el.dispatchEvent(new Event('scroll'));
		},
	};
}

/** A frame for the hub's lanes and the watcher's rAF. */
let frames: Array<() => void> = [];
const tick = () => {
	const run = frames;
	frames = [];
	for (const f of run) f();
};
const scheduler = { frame: (cb: () => void) => void frames.push(cb), idle: (cb: () => void) => void frames.push(cb) };

function setup() {
	const hub = createFocusHub({ outliner: createTextOutliner(byHeadings({ unit: 1 })), scheduler });
	hub.update(TEXT, { by: 'sync' });
	hub.go('boot', { unitIndex: 0 });
	const p = pane();
	const tops = Array.from({ length: N }, (_, i) => i * SECTION);
	const stop = followReader(p.el, () => hub, 'markdown', () => ({ tops, level: 'unit' }));
	const shown: number[] = [];
	hub.subscribe((f) => f.unitIndex, (u) => shown.push(u + 1), { lane: 'sync' });
	return { hub, p, stop, shown };
}

beforeEach(() => {
	frames = [];
	vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(() => cb(0)));
	vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => {
	vi.unstubAllGlobals();
	document.body.innerHTML = '';
});

describe("a reader's scroll moves the focus", () => {
	it('reports the section at the reading line, and the preview follows', () => {
		const { hub, p, shown } = setup();
		p.read(8 * SECTION - READ_LINE + 1);
		tick();
		expect(hub.get().unitIndex).toBe(8);
		expect(hub.get().origin).toBe('markdown');
		expect(shown).toEqual([9]);
	});

	it('changes once per crossing on a slow pass down, never back', () => {
		const { p, shown } = setup();
		for (let s = 0; s <= 6 * SECTION; s += 7) {
			p.read(s);
			tick();
		}
		expect(shown).toEqual([2, 3, 4, 5, 6, 7]);
	});

	it('ignores the app scrolling the pane (a reveal is not the reader)', () => {
		const { hub, p, shown } = setup();
		p.reveal(5 * SECTION);
		tick();
		expect(hub.get().unitIndex).toBe(0);
		expect(shown).toEqual([]);
	});

	it("ends the reader's window when another pane navigates, so its reveal is not read", () => {
		const { hub, p, shown } = setup();
		p.read(2 * SECTION);
		tick();
		expect(hub.get().unitIndex).toBe(2);
		// Within the intent window, another pane navigates; the reveal that follows scrolls this pane to the last screen,
		// where the reading line reads lower than the slide revealed.
		hub.go('preview', { unitIndex: 10 });
		p.reveal(10 * SECTION - 8);
		tick();
		expect(hub.get().unitIndex).toBe(10);
		expect(shown).toEqual([3, 11]);
	});

	it("the author's caret wins again after a read", () => {
		const { hub, p, shown } = setup();
		hub.report('markdown', { head: TEXT.indexOf('body 2') });
		p.read(6 * SECTION);
		tick();
		expect(hub.get().unitIndex).toBe(6);
		hub.report('markdown', { head: TEXT.indexOf('body 2') + 1 });
		expect(hub.get().unitIndex).toBe(1);
		expect(shown).toEqual([2, 7, 2]);
	});

	it("ends the reader's window when the author types, so the caret-follow scroll is not read", () => {
		const { hub, p, shown } = setup();
		p.read(3 * SECTION);
		tick();
		expect(hub.get().unitIndex).toBe(3);
		// An arrow key in the editor, within the intent window; the editor scrolls back to its caret.
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
		p.reveal(SECTION);
		tick();
		expect(shown).toEqual([4]);
	});

	it('keeps the section on a wobble across a boundary (hysteresis around the hub focus)', () => {
		const { p, shown } = setup();
		const on = 5 * SECTION - READ_LINE;
		p.read(on + 2);
		tick();
		for (const d of [-3, 3, -6, 6, -9, 9]) {
			p.read(on + d);
			tick();
		}
		expect(shown).toEqual([6]);
	});

	it('never moves against the scroll: a nudge up after a reveal in the last screen does not step forward', () => {
		const { hub, p, shown } = setup();
		// The preview navigates to slide 12; Source reveals it, clamped at the end of its scroll (the last screen).
		hub.go('preview', { unitIndex: 11 });
		p.reveal(N * SECTION - VIEW);
		tick();
		// The reader nudges UP. At this scroll the ramped line reads a slide below 12; that read must not move the preview.
		p.read(N * SECTION - VIEW - 10);
		tick();
		expect(hub.get().unitIndex).toBe(11);
		expect(shown).toEqual([12]);
	});

	it('a jump the app makes for the reader reads once, where it lands', () => {
		const { hub, p, shown } = setup();
		Object.defineProperty(p.el, 'onscrollend', { value: null });
		markReaderIntent(p.el);
		for (const s of [100, 300, 600, 900, 1200, N * SECTION - VIEW]) {
			p.reveal(s);
			tick();
		}
		expect(shown).toEqual([]);
		p.el.dispatchEvent(new Event('scrollend'));
		tick();
		expect(hub.get().unitIndex).toBe(N - 1);
		expect(shown).toEqual([N]);
	});

	it('stops reporting once stopped', () => {
		const { hub, p, stop } = setup();
		stop();
		p.read(6 * SECTION);
		tick();
		expect(hub.get().unitIndex).toBe(0);
	});
});

describe('failing arms (the same scenario, the guard removed, must go red)', () => {
	it('without the nav cancel, the reveal that follows a navigation is misread and the preview bounces', () => {
		const hub = createFocusHub({ outliner: createTextOutliner(byHeadings({ unit: 1 })), scheduler });
		hub.update(TEXT, { by: 'sync' });
		hub.go('boot', { unitIndex: 0 });
		const p = pane();
		const tops = Array.from({ length: N }, (_, i) => i * SECTION);
		// A follower with no hub to subscribe to for navigation: no cancel. It reads from the real hub.
		let wired = false;
		followReader(p.el, () => (wired ? hub : null), 'markdown', () => ({ tops, level: 'unit' }));
		wired = true;
		const shown: number[] = [];
		hub.subscribe((f) => f.unitIndex, (u) => shown.push(u + 1), { lane: 'sync' });
		p.read(2 * SECTION);
		tick();
		hub.go('preview', { unitIndex: 10 });
		p.reveal(10 * SECTION - 8);
		tick();
		// The reveal was read as the reader: the hub left slide 11 for the one lower on screen.
		expect(shown.length).toBeGreaterThan(2);
		expect(hub.get().unitIndex).not.toBe(10);
	});
});

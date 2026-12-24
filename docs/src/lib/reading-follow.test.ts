import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFocusHub } from './fuoco/hub';
import { READ_LINE } from './fuoco/read';
import { byHeadings, createTextOutliner } from './fuoco/text-outline';
import { JUMP_ATTR } from './quick-scroll';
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
	// Give past the end, as both Studio editors have: the last section's top can reach the pane's top.
	Object.defineProperty(el, 'scrollHeight', { value: (N - 1) * SECTION + VIEW });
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

/** `navCancel: false` is the failing arm's follower: it gets no hub at setup, so it never subscribes to navigation. */
function setup({ navCancel = true } = {}) {
	const hub = createFocusHub({ outliner: createTextOutliner(byHeadings({ unit: 1 })), scheduler });
	hub.update(TEXT, { by: 'sync' });
	hub.go('boot', { unitIndex: 0 });
	const p = pane();
	const tops = Array.from({ length: N }, (_, i) => i * SECTION);
	let wired = navCancel;
	const stop = followReader(p.el, () => (wired ? hub : null), 'markdown', () => ({ tops, level: 'unit' }));
	wired = true;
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
		p.read(8 * SECTION);
		tick();
		expect(hub.get().unitIndex).toBe(8);
		// Within the intent window, another pane picks slide 3; Source centers the pick, so the reveal scrolls UP and leaves
		// slide 3's top half a pane down, with the reading line in slide 1.
		hub.go('preview', { unitIndex: 2 });
		p.reveal(2 * SECTION - VIEW / 2);
		tick();
		expect(hub.get().unitIndex).toBe(2);
		expect(shown).toEqual([9, 3]);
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

	it('never moves against the scroll: a nudge down after a centered reveal does not step back', () => {
		const { hub, p, shown } = setup();
		// The preview picks slide 7; Source centers the picked element, so slide 7's top lands half a pane down and the
		// reading line sits in slide 5.
		hub.go('preview', { unitIndex: 6 });
		p.reveal(6 * SECTION - VIEW / 2);
		tick();
		// The reader nudges DOWN. The line still reads slide 6; that read must not move the preview back.
		p.read(6 * SECTION - VIEW / 2 + 10);
		tick();
		expect(hub.get().unitIndex).toBe(6);
		expect(shown).toEqual([7]);
	});

	it('a jump the app makes for the reader reads once, where it lands', () => {
		const { hub, p, shown } = setup();
		Object.defineProperty(p.el, 'onscrollend', { value: null });
		markReaderIntent(p.el);
		for (const s of [100, 300, 600, 900, 1200, (N - 1) * SECTION]) {
			p.reveal(s);
			tick();
		}
		expect(shown).toEqual([]);
		p.el.dispatchEvent(new Event('scrollend'));
		tick();
		expect(hub.get().unitIndex).toBe(N - 1);
		expect(shown).toEqual([N]);
	});

	// QuickScroll marks the pane for a jump's whole flight (JUMP_ATTR), and once a lazily measured editor grows under it,
	// re-aims: sometimes back UP past slides it already crossed. Each case runs as both engines: WebKit has no `scrollend`
	// (the reader read per frame, and the counter went 1 → 10 → 8 → 14, e2e studio-scroll-sync, 2026-12-24); Chromium
	// fires one at each settle, the first landing included, before the re-aim.
	const ENGINES = ['webkit', 'chromium'] as const;
	const scrollend = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'onscrollend');
	afterEach(() => {
		if (scrollend) Object.defineProperty(HTMLElement.prototype, 'onscrollend', scrollend);
	});
	/** Each leg ends where the scroll settles: the first landing, then each re-aim. */
	const fly = (p: ReturnType<typeof pane>, engine: (typeof ENGINES)[number], legs: number[][]) => {
		if (engine === 'webkit') delete (HTMLElement.prototype as { onscrollend?: unknown }).onscrollend;
		p.el.setAttribute(JUMP_ATTR, 'bottom');
		for (const leg of legs) {
			markReaderIntent(p.el);
			for (const s of leg) {
				p.reveal(s);
				tick();
			}
			if (engine === 'chromium') p.el.dispatchEvent(new Event('scrollend'));
			tick();
		}
	};
	const land = async (p: ReturnType<typeof pane>) => {
		p.el.removeAttribute(JUMP_ATTR);
		await Promise.resolve();
		tick();
	};

	for (const engine of ENGINES) {
		it(`${engine}: a jump's re-aim back up is not read on its way; the flight reads once, where it lands`, async () => {
			const { hub, p, shown } = setup();
			fly(p, engine, [[300, 700, 9 * SECTION], [7 * SECTION], [(N - 1) * SECTION]]);
			expect(shown).toEqual([]);
			await land(p);
			expect(hub.get().unitIndex).toBe(N - 1);
			expect(shown).toEqual([N]);
		});

		it(`${engine}: a jump that lands on a re-aim UP reads where it lands`, async () => {
			const { hub, p, shown } = setup();
			fly(p, engine, [[600, 1200, (N - 1) * SECTION], [(N - 3) * SECTION]]);
			await land(p);
			expect(hub.get().unitIndex).toBe(N - 3);
			expect(shown).toEqual([N - 2]);
		});

		it(`${engine}: the reader's own scroll after a landing reads as usual`, async () => {
			const { hub, p, shown } = setup();
			fly(p, engine, [[600, (N - 1) * SECTION]]);
			await land(p);
			p.read(5 * SECTION);
			tick();
			expect(hub.get().unitIndex).toBe(5);
			expect(shown).toEqual([N, 6]);
		});

		it(`${engine}: a reader who takes over mid-flight is read where the pane stands, then as usual`, async () => {
			const { hub, p, shown } = setup();
			fly(p, engine, [[300, 700, 9 * SECTION]]);
			// A browser's input: QuickScroll's listener clears the flight mark and the observer runs before this watcher's
			// own listener sees the wheel.
			await land(p);
			p.read(11 * SECTION);
			tick();
			expect(hub.get().unitIndex).toBe(11);
			expect(shown).toEqual([10, 12]);
		});

		it(`${engine}: a reader who takes over mid-flight and scrolls back up moves the preview, whichever listener runs first`, async () => {
			const { hub, p, shown } = setup();
			fly(p, engine, [[300, 700, 9 * SECTION]]);
			// A script's event: no microtask between listeners, so this watcher sees the wheel before the observer runs.
			p.el.removeAttribute(JUMP_ATTR);
			p.read(3 * SECTION);
			await Promise.resolve();
			tick();
			expect(hub.get().unitIndex).toBe(3);
			expect(shown).toEqual([4]);
		});
	}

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
		const { hub, p, shown } = setup({ navCancel: false });
		p.read(8 * SECTION);
		tick();
		hub.go('preview', { unitIndex: 2 });
		p.reveal(2 * SECTION - VIEW / 2);
		tick();
		// The reveal was read as the reader scrolling up: the hub left the picked slide 3 for slide 1.
		expect(shown).toEqual([9, 3, 1]);
		expect(hub.get().unitIndex).toBe(0);
	});
});

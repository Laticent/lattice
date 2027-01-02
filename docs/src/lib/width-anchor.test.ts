import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdAcrossWidth, pickAnchor } from './width-anchor';

// A pane of stacked units with a fake layout: each unit's height grows as the pane narrows (text re-wraps), and every
// unit has two child blocks of half its height. jsdom has no layout, so the boxes come from this model.
class FakePane {
	width = 600;
	height = 400;
	scrollTop = 0;
	readonly scroller = document.createElement('div');
	readonly content = document.createElement('div');
	readonly units: HTMLElement[] = [];
	constructor(count: number) {
		document.body.append(this.scroller);
		this.scroller.append(this.content);
		for (let i = 0; i < count; i++) {
			const u = document.createElement('section');
			u.append(document.createElement('p'), document.createElement('p'));
			this.content.append(u);
			this.units.push(u);
		}
		Object.defineProperty(this.scroller, 'clientWidth', { get: () => this.width });
		Object.defineProperty(this.scroller, 'clientHeight', { get: () => this.height });
		Object.defineProperty(this.scroller, 'clientTop', { get: () => 0 });
		Object.defineProperty(this.scroller, 'scrollTop', {
			configurable: true,
			get: () => this.scrollTop,
			set: (v: number) => {
				this.scrollTop = Math.max(0, v);
			},
		});
		this.scroller.getBoundingClientRect = () => new DOMRect(0, 0, this.width, this.height);
		this.units.forEach((u, i) => {
			u.getBoundingClientRect = () => new DOMRect(0, this.unitTop(i) - this.scrollTop, this.width, this.unitHeight());
			[...u.children].forEach((c, k) => {
				(c as HTMLElement).getBoundingClientRect = () => new DOMRect(0, this.unitTop(i) + (k * this.unitHeight()) / 2 - this.scrollTop, this.width, this.unitHeight() / 2);
			});
		});
	}
	unitHeight(): number {
		return Math.round((300 * 600) / this.width);
	}
	unitTop(i: number): number {
		return i * this.unitHeight();
	}
	top(el: Element): number {
		return el.getBoundingClientRect().top;
	}
}

let observers: { cb: ResizeObserverCallback }[] = [];
beforeEach(() => {
	observers = [];
	vi.stubGlobal(
		'ResizeObserver',
		class {
			constructor(cb: ResizeObserverCallback) {
				observers.push({ cb });
			}
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
});
afterEach(() => {
	vi.unstubAllGlobals();
	document.body.innerHTML = '';
});
/** The pane changed size: run the observers, as the browser does after layout. */
const resized = () => {
	for (const o of observers) o.cb([], o as unknown as ResizeObserver);
};

describe('pickAnchor', () => {
	it('holds the focused unit by its top when its top is on screen', () => {
		const p = new FakePane(10);
		p.scrollTop = 300 * 4 - 8;
		expect(pickAnchor(p.scroller, p.units, p.units[4], null)).toBe(p.units[4]);
	});
	it('holds the caret block when the focused unit starts above the pane', () => {
		const p = new FakePane(10);
		p.scrollTop = 300 * 4 + 200;
		const caret = p.units[4].children[1];
		expect(pickAnchor(p.scroller, p.units, p.units[4], caret)).toBe(caret);
	});
	it('holds the first child block still showing when the caret is elsewhere', () => {
		const p = new FakePane(10);
		p.scrollTop = 300 * 4 + 200;
		expect(pickAnchor(p.scroller, p.units, p.units[4], null)).toBe(p.units[4].children[1]);
	});
	it('holds what is at the pane top when the focused unit is off screen', () => {
		const p = new FakePane(10);
		p.scrollTop = 300 * 2;
		expect(pickAnchor(p.scroller, p.units, p.units[8], null)).toBe(p.units[2]);
	});
});

describe('holdAcrossWidth', () => {
	it('keeps the anchor in place through every width of a drag, and on the way back', () => {
		const p = new FakePane(60);
		p.scrollTop = p.unitTop(40) - 8;
		const hold = holdAcrossWidth(p.scroller, () => p.content, () => pickAnchor(p.scroller, p.units, p.units[40], null));
		for (const w of [580, 540, 500, 460, 420, 460, 600]) {
			p.width = w;
			resized();
			expect(p.top(p.units[40]), `at ${w}px`).toBeCloseTo(8, 0);
		}
		hold.stop();
	});
	it('keeps the place through a width it could not reach, and restores it at the next one', () => {
		const p = new FakePane(3);
		p.scrollTop = 50; // unit 1 shows at 250
		const hold = holdAcrossWidth(p.scroller, () => p.content, () => pickAnchor(p.scroller, p.units, p.units[1], null));
		p.width = 1800; // units shrink to 100px: holding unit 1 at 250 would take a scrollTop of -150
		resized();
		expect(p.scrollTop).toBe(0);
		p.width = 600;
		resized();
		expect(p.top(p.units[1])).toBeCloseTo(250, 0);
		hold.stop();
	});
	it('takes the place again after a scroll, and ignores the scroll it caused', () => {
		const p = new FakePane(20);
		p.scrollTop = p.unitTop(5);
		let focused = 5;
		const hold = holdAcrossWidth(p.scroller, () => p.content, () => pickAnchor(p.scroller, p.units, p.units[focused], null));
		p.width = 500;
		resized();
		p.scroller.dispatchEvent(new Event('scroll')); // the scroll this module wrote
		p.width = 600;
		resized();
		expect(p.top(p.units[5])).toBeCloseTo(0, 0);
		// The reader scrolls to unit 9, 20px below the pane's top: that is the new place.
		focused = 9;
		p.scrollTop = p.unitTop(9) - 20;
		p.scroller.dispatchEvent(new Event('scroll'));
		p.width = 450;
		resized();
		expect(p.top(p.units[9])).toBeCloseTo(20, 0);
		hold.stop();
	});
	it('shows a hidden pane again on the place it had, though the browser dropped the scroll position', () => {
		const p = new FakePane(20);
		p.scrollTop = p.unitTop(5) + 40;
		const hold = holdAcrossWidth(p.scroller, () => p.content, () => pickAnchor(p.scroller, p.units, p.units[5], null));
		const before = p.scrollTop;
		p.width = 0;
		p.scrollTop = 0;
		p.scroller.dispatchEvent(new Event('scroll'));
		resized();
		p.width = 600;
		resized();
		expect(p.scrollTop).toBe(before);
		hold.stop();
	});
	it('shows a hidden pane on the place the app named meanwhile, before or after its observer ran', () => {
		for (const observed of [true, false]) {
			const p = new FakePane(20);
			p.scrollTop = p.unitTop(5);
			const hold = holdAcrossWidth(p.scroller, () => p.content, () => pickAnchor(p.scroller, p.units, p.units[5], null));
			p.width = 0;
			p.scrollTop = 0;
			if (observed) resized();
			hold.moved({ el: p.units[12], offset: 8 });
			resized();
			p.width = 600;
			resized();
			expect(p.top(p.units[12])).toBe(8);
			hold.stop();
		}
	});
	it('takes the first place of a pane that starts hidden when it is first shown', () => {
		const p = new FakePane(20);
		p.width = 0;
		const hold = holdAcrossWidth(p.scroller, () => p.content, () => pickAnchor(p.scroller, p.units, p.units[5], null));
		p.width = 600;
		p.scrollTop = p.unitTop(5);
		resized();
		expect(p.top(p.units[5])).toBe(0);
		p.width = 500;
		resized();
		expect(p.top(p.units[5])).toBe(0);
		hold.stop();
	});
	it('keeps a reveal the app made, when a width change lands in the same frame', () => {
		const p = new FakePane(30);
		p.scrollTop = p.unitTop(5);
		let focused = 5;
		const hold = holdAcrossWidth(p.scroller, () => p.content, () => pickAnchor(p.scroller, p.units, p.units[focused], null));
		// Reveal first, then a panel docks (the order Slide settings takes): the reveal is taken at once.
		focused = 12;
		p.scrollTop = p.unitTop(12) - 8;
		hold.moved();
		p.width = 500;
		resized();
		expect(p.top(p.units[12])).toBeCloseTo(8, 0);
		// The panel docks first, then the reveal, both before the observer: the observer takes the reveal.
		focused = 20;
		p.width = 420;
		p.scrollTop = p.unitTop(20) - 8;
		hold.moved();
		resized();
		expect(p.top(p.units[20])).toBeCloseTo(8, 0);
		hold.stop();
	});
	it('tries a hold the pane could not reach again when the content grows at the same width', () => {
		const p = new FakePane(4);
		p.height = 600;
		p.scrollTop = p.unitTop(4) - 600; // the end: unit 3 at 300
		const hold = holdAcrossWidth(p.scroller, () => p.content, () => pickAnchor(p.scroller, p.units, p.units[3], null));
		const max = { v: 600 };
		Object.defineProperty(p.scroller, 'scrollTop', {
			get: () => p.scrollTop,
			set: (v: number) => {
				p.scrollTop = Math.min(Math.max(0, v), max.v);
			},
		});
		p.width = 900; // units shrink to 200: unit 3 would need scrollTop 300, past the end (800 - 600)
		max.v = 200;
		resized();
		expect(p.top(p.units[3])).toBeCloseTo(400, 0);
		max.v = 1000; // the end room grows a frame later, at the same width
		resized();
		expect(p.top(p.units[3])).toBeCloseTo(300, 0);
		hold.stop();
	});
});

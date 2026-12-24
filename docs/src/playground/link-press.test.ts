import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { frameSettled, linkAt } from './link-host.js';
import { attachLinkPress } from './link-press';
import { hideLinkTip, linkTipShown, showLinkTip } from './link-tip.js';

// A tap, a click and a hover on a link in a slide frame that takes no pointer events (the Studio preview, Present).
// GUARDS of the dispatch, not verification: jsdom has no hit-testing, so the frame here is a stand-in whose
// `elementFromPoint` answers from a table. The real browsers are docs/e2e/preview-links.spec.ts (HARD RULE #23).

/** A frame stand-in: scale 0.5 at (100, 50), a link at inner (200..300, 100..120) and plain text elsewhere. */
function fakeFrame(href = 'https://example.com/a') {
	const doc = document.implementation.createHTMLDocument('');
	const a = doc.createElement('a');
	a.setAttribute('href', href);
	const span = doc.createElement('span');
	a.append(span);
	const p = doc.createElement('p');
	doc.body.append(a, p);
	a.getClientRects = () => [new DOMRect(200, 100, 100, 20)] as unknown as DOMRectList;
	const host = document.createElement('div') as HTMLDivElement & { __latticePendingLoad?: boolean; __latticeShownSlide?: { index: number } };
	const frame = {
		style: { opacity: '' },
		parentElement: host,
		offsetWidth: 1280,
		getBoundingClientRect: () => new DOMRect(100, 50, 640, 360),
		contentDocument: {
			elementFromPoint: (x: number, y: number) => (x >= 200 && x <= 300 && y >= 100 && y <= 120 ? span : p),
		},
	} as unknown as HTMLIFrameElement;
	// Inner (250, 110) is the link's middle: parent = 100 + 250*0.5, 50 + 110*0.5.
	return { frame, host, at: { x: 225, y: 105 }, off: { x: 300, y: 300 } };
}

let opened: unknown[][];
beforeEach(() => {
	opened = [];
	vi.spyOn(window, 'open').mockImplementation((...a: unknown[]) => {
		opened.push(a);
		return null;
	});
});
afterEach(() => {
	vi.restoreAllMocks();
	hideLinkTip();
	document.body.replaceChildren();
});

const bubble = () => document.querySelector<HTMLElement>('[data-lat-link-tip]');
const openButton = () => document.querySelector<HTMLButtonElement>('[data-link-open]');

describe('link-host', () => {
	it('maps a viewport point through the frame scale onto the link', () => {
		const f = fakeFrame();
		const hit = linkAt(f.frame, f.at.x, f.at.y);
		expect(hit?.href).toBe('https://example.com/a');
		expect(hit?.kind).toBe('https');
		expect(hit?.rect.left).toBe(200);
		expect(linkAt(f.frame, f.off.x, f.off.y)).toBeNull();
	});

	it('hits nothing while the next slide loads, or while the frame shows another slide', () => {
		const f = fakeFrame();
		f.host.__latticePendingLoad = true;
		expect(frameSettled(f.frame)).toBe(false);
		expect(linkAt(f.frame, f.at.x, f.at.y)).toBeNull();
		f.host.__latticePendingLoad = false;
		f.host.__latticeShownSlide = { index: 4 };
		expect(linkAt(f.frame, f.at.x, f.at.y, 5)).toBeNull();
		expect(linkAt(f.frame, f.at.x, f.at.y, 4)?.href).toBe('https://example.com/a');
	});
});

describe('link-press', () => {
	let surface: HTMLDivElement;
	beforeEach(() => {
		surface = document.createElement('div');
		document.body.append(surface);
	});
	const press = (el: Element, x: number, y: number, pointerType = 'touch') => {
		const e = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x, clientY: y });
		Object.assign(e, { pointerType, isPrimary: true, pointerId: 1 });
		el.dispatchEvent(e);
	};
	const click = (el: Element, x: number, y: number, init: MouseEventInit = {}) => {
		const e = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, detail: 1, ...init });
		el.dispatchEvent(e);
		return e;
	};
	const tap = (el: Element, x: number, y: number, init: MouseEventInit = {}) => {
		press(el, x, y);
		return click(el, x, y, init);
	};

	it('show (the preview being written): a tap shows the address with Open, opens nothing, and Open opens it', () => {
		const f = fakeFrame();
		attachLinkPress(surface, { frame: () => f.frame, mode: 'show' });
		expect(tap(surface, f.at.x, f.at.y).defaultPrevented).toBe(true);
		expect(opened).toEqual([]);
		expect(bubble()?.textContent).toContain('https://example.com/a');
		openButton()?.click();
		expect(opened).toEqual([['https://example.com/a', '_blank', 'noopener,noreferrer']]);
		expect(bubble()).toBeNull();
	});

	it('show: a Ctrl-, Cmd-, Shift- or Alt-click opens at once; a click no finger made does nothing', () => {
		const f = fakeFrame();
		attachLinkPress(surface, { frame: () => f.frame, mode: 'show' });
		for (const mod of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey']) tap(surface, f.at.x, f.at.y, { [mod]: true });
		expect(opened.length).toBe(4);
		expect(openButton()).toBeNull();
		expect(click(surface, f.at.x, f.at.y, { detail: 0 }).defaultPrevented).toBe(false);
		expect(bubble()).toBeNull();
	});

	it('open (Present): a tap opens at once, with no bubble', () => {
		const f = fakeFrame();
		attachLinkPress(surface, { frame: () => f.frame, mode: 'open' });
		expect(tap(surface, f.at.x, f.at.y).defaultPrevented).toBe(true);
		expect(opened).toEqual([['https://example.com/a', '_blank', 'noopener,noreferrer']]);
		expect(openButton()).toBeNull();
	});

	it('a slide link moves the deck at once in both modes: it never leaves the deck', () => {
		for (const mode of ['show', 'open'] as const) {
			const f = fakeFrame('#3');
			const slides: string[] = [];
			const h = attachLinkPress(surface, { frame: () => f.frame, mode, onSlide: (id) => slides.push(id) });
			tap(surface, f.at.x, f.at.y);
			expect(slides, mode).toEqual(['3']);
			expect(openButton(), mode).toBeNull();
			h.dispose();
		}
	});

	it('a refused address is taken and opens nothing; plain text is left alone', () => {
		const f = fakeFrame('javascript:alert(1)');
		attachLinkPress(surface, { frame: () => f.frame, mode: 'open' });
		expect(tap(surface, f.at.x, f.at.y).defaultPrevented).toBe(true);
		expect(tap(surface, f.off.x, f.off.y).defaultPrevented).toBe(false);
		expect(opened).toEqual([]);
	});

	it('a click on a panel over the slide is the panel\'s, never the hidden link\'s', () => {
		const f = fakeFrame();
		const box = document.createElement('div');
		const apply = document.createElement('button');
		surface.append(box, apply);
		const h = attachLinkPress(surface, { frame: () => f.frame, mode: 'open', slideArea: () => box });
		tap(apply, f.at.x, f.at.y);
		expect(opened).toEqual([]);
		expect(h.onSlide(apply)).toBe(false);
		expect(h.onSlide(box)).toBe(true);
		expect(h.onSlide(surface)).toBe(true);
		tap(box, f.at.x, f.at.y);
		expect(opened.length).toBe(1);
	});

	it('the end of a drag is not a tap, a click another handler took is left alone, and inert does nothing', () => {
		const f = fakeFrame();
		const took = (e: Event) => e.preventDefault();
		const h = attachLinkPress(surface, { frame: () => f.frame, mode: 'open' });
		press(surface, f.at.x - 40, f.at.y, 'mouse');
		click(surface, f.at.x, f.at.y);
		surface.addEventListener('click', took, true);
		tap(surface, f.at.x, f.at.y);
		surface.removeEventListener('click', took, true);
		h.dispose();
		attachLinkPress(surface, { frame: () => f.frame, mode: 'open', inert: () => true });
		tap(surface, f.at.x, f.at.y);
		expect(opened).toEqual([]);
	});

	it('hover shows the address without Open, never replaces a tap\'s bubble, and dispose puts it away', () => {
		const f = fakeFrame();
		const h = attachLinkPress(surface, { frame: () => f.frame, mode: 'show' });
		expect(h.hoverAt(f.at.x, f.at.y)).toBe(true);
		expect(bubble()?.textContent).toBe('https://example.com/a');
		expect(openButton()).toBeNull();
		expect(h.hoverAt(f.off.x, f.off.y)).toBe(false);
		expect(bubble()).toBeNull();
		tap(surface, f.at.x, f.at.y);
		expect(openButton()).not.toBeNull();
		h.hoverAt(f.at.x, f.at.y);
		h.hoverAt(f.off.x, f.off.y);
		expect(openButton(), 'a hover took the tap bubble away').not.toBeNull();
		h.dispose();
		expect(bubble()).toBeNull();
	});
});

describe('link-tip: the bubble with Open', () => {
	afterEach(() => {
		hideLinkTip();
		document.body.innerHTML = '';
	});

	it('takes focus on Open, names the address for a screen reader, and Escape puts it away and gives focus back', () => {
		const before = document.createElement('button');
		document.body.appendChild(before);
		before.focus();
		const open = vi.fn();
		showLinkTip('https://example.com/docs', 100, 100, { open });
		const tip = document.querySelector('[data-lat-link-tip]') as HTMLElement;
		expect(tip.getAttribute('aria-label')).toBe('Link: https://example.com/docs');
		expect(document.activeElement?.hasAttribute('data-link-open')).toBe(true);
		document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
		expect(linkTipShown()).toBe(true);
		document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		expect(linkTipShown()).toBe(false);
		expect(document.activeElement).toBe(before);
		expect(open).not.toHaveBeenCalled();
	});

	it('any other key (an arrow moves the slide) puts it away; a bubble without Open takes no focus', () => {
		showLinkTip('https://example.com/docs', 100, 100, { open: () => {} });
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
		expect(linkTipShown()).toBe(true);
		document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
		expect(linkTipShown()).toBe(false);
		showLinkTip('https://example.com/docs', 100, 100);
		expect(document.activeElement).toBe(document.body);
	});

	it('a frame\'s bubble names the address itself, escaped, not the frame\'s raw label', () => {
		(window as unknown as { __latLinkTip: { show: (l: string, x: number, y: number, o: { href: string }) => void } }).__latLinkTip.show('raw', 10, 10, { href: 'https://example.com/a\u202Eb' });
		const text = document.querySelector('[data-lat-link-tip] span')?.textContent ?? '';
		expect(text).not.toBe('raw');
		expect(text).not.toContain('\u202E');
	});
});

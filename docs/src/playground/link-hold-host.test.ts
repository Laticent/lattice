// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachLinkHold, linkAt } from './link-hold-host.js';

// The Studio's press-and-hold on a deck link (link-hold-host.js), driven event by event on a fake clock. jsdom has
// no layout, so the frame's rect and scale are stubbed and `elementFromPoint` answers with the link; the real
// surfaces are docs/e2e/link-safety.spec.ts (Studio preview and Present) and the iOS Simulator probe
// (docs/scripts/ios-safari, PROBE=link-tap).

const WEB = 'https://example.com/docs';

function buildFrame(href = WEB) {
	const frame = document.createElement('iframe');
	document.body.appendChild(frame);
	const doc = frame.contentDocument;
	if (!doc) throw new Error('no contentDocument');
	doc.body.innerHTML = `<section data-lattice-slide><a id="l" href="${href}" title="${href}">the docs</a> plain</section><a id="out" href="${WEB}">outside</a>`;
	// A slide drawn at half size: the frame's outer rect is 400 wide over a 800-wide layout.
	frame.getBoundingClientRect = () => ({ left: 100, top: 50, width: 400, height: 225, right: 500, bottom: 275, x: 100, y: 50, toJSON: () => ({}) }) as DOMRect;
	Object.defineProperty(frame, 'offsetWidth', { value: 800 });
	let hit: Element | null = doc.getElementById('l');
	const asked: Array<[number, number]> = [];
	doc.elementFromPoint = (x: number, y: number) => {
		asked.push([x, y]);
		return hit;
	};
	return { frame, doc, asked, aim: (el: Element | null) => (hit = el) };
}

function pointer(el: Element, type: string, x = 150, y = 100, pointerType = 'touch', pointerId = 1, isPrimary = true) {
	const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
	Object.defineProperty(ev, 'pointerType', { value: pointerType });
	Object.defineProperty(ev, 'pointerId', { value: pointerId });
	Object.defineProperty(ev, 'isPrimary', { value: isPrimary });
	el.dispatchEvent(ev);
	return ev;
}

describe('linkAt', () => {
	afterEach(() => {
		document.body.innerHTML = '';
	});

	it('maps the point through the frame scale and returns the link address', () => {
		const f = buildFrame();
		expect(linkAt(f.frame, 150, 100)).toEqual({ label: WEB });
		expect(f.asked[0]).toEqual([100, 100]); // (150 - 100) / 0.5, (100 - 50) / 0.5
	});

	it('returns null for a refused address, a link outside the slides, plain text, or a hidden frame', () => {
		expect(linkAt(buildFrame('javascript:alert(1)').frame, 150, 100)).toBeNull();
		const out = buildFrame();
		out.aim(out.doc.getElementById('out'));
		expect(linkAt(out.frame, 150, 100)).toBeNull();
		const text = buildFrame();
		text.aim(text.doc.querySelector('section'));
		expect(linkAt(text.frame, 150, 100)).toBeNull();
		const hidden = buildFrame();
		hidden.frame.style.opacity = '0';
		expect(linkAt(hidden.frame, 150, 100)).toBeNull();
	});
});

describe('attachLinkHold', () => {
	let holder: HTMLDivElement;
	let f: ReturnType<typeof buildFrame>;
	let off: () => void;
	let taps: number;
	const tip = () => document.querySelector('[data-lat-link-tip]');

	beforeEach(() => {
		vi.useFakeTimers();
		f = buildFrame();
		holder = document.createElement('div');
		document.body.appendChild(holder);
		taps = 0;
		holder.addEventListener('click', () => taps++);
		off = attachLinkHold(holder, () => f.frame);
	});
	afterEach(() => {
		off();
		vi.useRealTimers();
		document.body.innerHTML = '';
	});

	it('a touch held still on a link shows its address, and the lift click is not a tap', () => {
		pointer(holder, 'pointerdown');
		vi.advanceTimersByTime(499);
		expect(tip()).toBeNull();
		vi.advanceTimersByTime(1);
		expect(tip()?.textContent).toBe(WEB);
		expect(tip()?.getAttribute('role')).toBe('tooltip');
		pointer(holder, 'pointerup');
		const click = pointer(holder, 'click');
		expect(click.defaultPrevented).toBe(true);
		expect(taps).toBe(0);
		vi.advanceTimersByTime(4000);
		expect(tip()).toBeNull();
	});

	it('the next tap is the holder\'s again, after a lift with no click or after a cancel', () => {
		for (const end of ['pointerup', 'pointercancel']) {
			pointer(holder, 'pointerdown');
			vi.advanceTimersByTime(500);
			pointer(holder, end);
			vi.advanceTimersByTime(700);
			pointer(holder, 'click');
		}
		expect(taps).toBe(2);
		// A new press clears the mark at once.
		pointer(holder, 'pointerdown');
		vi.advanceTimersByTime(500);
		pointer(holder, 'pointercancel');
		pointer(holder, 'pointerdown');
		pointer(holder, 'pointerup');
		pointer(holder, 'click');
		expect(taps).toBe(3);
	});

	it('a moving finger, a second finger (a pinch), a mouse and plain text show nothing', () => {
		pointer(holder, 'pointerdown');
		pointer(holder, 'pointermove', 150, 140);
		vi.advanceTimersByTime(600);
		expect(tip()).toBeNull();
		pointer(holder, 'pointerup');
		pointer(holder, 'pointerdown');
		pointer(holder, 'pointerdown', 200, 120, 'touch', 2, false);
		vi.advanceTimersByTime(600);
		expect(tip()).toBeNull();
		pointer(holder, 'pointerup');
		pointer(holder, 'pointerup', 200, 120, 'touch', 2, false);
		pointer(holder, 'pointerdown', 150, 100, 'mouse');
		vi.advanceTimersByTime(600);
		expect(tip()).toBeNull();
		pointer(holder, 'pointerup', 150, 100, 'mouse');
		f.aim(f.doc.querySelector('section'));
		pointer(holder, 'pointerdown');
		vi.advanceTimersByTime(600);
		expect(tip()).toBeNull();
	});

	it('a press whose lift the surface never saw does not switch the hold off', () => {
		// A mouse or trackpad press released outside the holder, and a touch whose up was lost.
		pointer(holder, 'pointerdown', 150, 100, 'mouse', 7);
		pointer(holder, 'pointerdown', 150, 100, 'touch', 8);
		pointer(holder, 'pointerdown', 150, 100, 'touch', 9);
		vi.advanceTimersByTime(500);
		expect(tip()?.textContent).toBe(WEB);
	});

	it('a press elsewhere on the page puts the bubble away', () => {
		pointer(holder, 'pointerdown');
		vi.advanceTimersByTime(500);
		pointer(holder, 'pointerup');
		expect(tip()).not.toBeNull();
		const elsewhere = document.createElement('button');
		document.body.appendChild(elsewhere);
		pointer(elsewhere, 'pointerdown', 10, 10, 'mouse');
		expect(tip()).toBeNull();
	});

	it('the whole page refuses a selection while a finger is down, and selects again after the lift', () => {
		// iOS selects the nearest text ANYWHERE on a long press: the status bar's "Live" (owner, event cd7cd6da).
		const root = document.documentElement;
		const rule = () => (root.classList.contains('select-none') && root.classList.contains('[-webkit-touch-callout:none]') ? 'none' : '');
		pointer(holder, 'pointerdown', 150, 100, 'mouse');
		expect(rule()).toBe(''); // a mouse selects as it always did
		pointer(holder, 'pointerup', 150, 100, 'mouse');
		pointer(holder, 'pointerdown');
		expect(rule()).toBe('none');
		// A selection that starts anyway, outside a text field, is dropped; one in a text field is the reader's.
		const bar = document.createElement('span');
		bar.textContent = 'Live';
		document.body.appendChild(bar);
		const sel = document.getSelection();
		sel?.selectAllChildren(bar);
		document.dispatchEvent(new Event('selectionchange'));
		expect(sel?.rangeCount).toBe(0);
		const field = document.createElement('textarea');
		const kept = document.createElement('div');
		kept.setAttribute('contenteditable', 'true');
		kept.textContent = 'notes';
		document.body.append(field, kept);
		sel?.selectAllChildren(kept);
		document.dispatchEvent(new Event('selectionchange'));
		expect(sel?.rangeCount).toBe(1);
		// A focused text field keeps its selection even when the document's anchor is its parent.
		field.focus();
		sel?.selectAllChildren(document.body);
		document.dispatchEvent(new Event('selectionchange'));
		expect(sel?.rangeCount).toBe(1);
		field.blur();
		// iOS can cancel the press with its own long press, the moment it would select: that cancel is not a lift, so
		// the hold runs its time and the rule holds a while past it.
		pointer(holder, 'pointercancel');
		vi.advanceTimersByTime(500 + 600);
		expect(rule()).toBe('none');
		vi.advanceTimersByTime(200);
		expect(rule()).toBe('');
		sel?.selectAllChildren(bar);
		document.dispatchEvent(new Event('selectionchange'));
		expect(sel?.rangeCount).toBe(1); // between presses the page selects as before
		// Detaching mid-press puts the rule back too.
		pointer(holder, 'pointerdown');
		off();
		expect(rule()).toBe('');
		off = () => {};
	});

	it('a lift the surface never saw still lets the page select again', () => {
		pointer(holder, 'pointerdown');
		expect(document.documentElement.classList.contains('select-none')).toBe(true);
		pointer(document.body, 'pointerup'); // the finger left the surface before it lifted
		vi.advanceTimersByTime(700);
		expect(document.documentElement.classList.contains('select-none')).toBe(false);
	});

	it('iOS taking the touch before the hold is done still shows the address, and the next tap is free', () => {
		// A real iPhone's own long press can cancel the page's pointer at about HOLD_MS (owner's recording, 2026-12-24).
		pointer(holder, 'pointerdown');
		vi.advanceTimersByTime(300);
		pointer(holder, 'pointercancel');
		expect(tip()).toBeNull();
		vi.advanceTimersByTime(200);
		expect(tip()?.textContent).toBe(WEB);
		pointer(holder, 'click');
		expect(taps).toBe(0); // the click a cancelled hold can still bring is no tap
		vi.advanceTimersByTime(700);
		pointer(holder, 'pointerdown');
		pointer(holder, 'pointerup');
		pointer(holder, 'click');
		expect(taps).toBe(1);
		// A finger that moved before the cancel was a pan: nothing shows.
		pointer(holder, 'pointerdown');
		pointer(holder, 'pointermove', 150, 140);
		pointer(holder, 'pointercancel');
		vi.advanceTimersByTime(600);
		expect(tip()).toBeNull();
	});

	it('the slide frame\'s own document refuses a selection too, and no selection starts outside a text field', () => {
		// iOS's text search reaches into the frame: a real iPhone selected the whole zoomed slide (2026-12-24).
		const froot = f.doc.documentElement;
		pointer(holder, 'pointerdown');
		expect(froot.style.getPropertyValue('user-select') || froot.getAttribute('style') || '').toContain('none');
		const start = (target: Node) => {
			const ev = new Event('selectstart', { bubbles: true, cancelable: true });
			target.dispatchEvent(ev);
			return ev.defaultPrevented;
		};
		expect(start(f.doc.getElementById('l') as Node)).toBe(true);
		const bar = document.createElement('span');
		document.body.appendChild(bar);
		expect(start(bar)).toBe(true);
		const field = document.createElement('textarea');
		document.body.appendChild(field);
		expect(start(field)).toBe(false);
		pointer(holder, 'pointerup');
		vi.advanceTimersByTime(700);
		expect(froot.getAttribute('style') || '').not.toContain('none');
		expect(start(bar)).toBe(false); // between presses a selection starts as before
	});

	it('another pointer moving never strands a cancelled hold\'s guard', () => {
		const guarded = () => document.documentElement.classList.contains('select-none');
		pointer(holder, 'pointerdown');
		vi.advanceTimersByTime(100);
		pointer(holder, 'pointercancel');
		pointer(holder, 'pointermove', 300, 300, 'mouse', 7); // a trackpad or a hovering Pencil, far from the press
		vi.advanceTimersByTime(500 + 700);
		expect(guarded()).toBe(false);
	});

	it('two holds on the same frame share its guard and leave nothing behind', () => {
		// Present's gesture layer and its card each carry a hold on the one presented frame.
		const card = document.createElement('div');
		document.body.appendChild(card);
		const offCard = attachLinkHold(card, () => f.frame);
		const froot = f.doc.documentElement;
		const frameRule = () => froot.getAttribute('style') || '';
		pointer(holder, 'pointerdown');
		pointer(holder, 'pointerup');
		vi.advanceTimersByTime(200); // inside the first hold's tail
		pointer(card, 'pointerdown');
		pointer(card, 'pointerup');
		vi.advanceTimersByTime(5000);
		expect(frameRule()).not.toContain('none');
		expect(document.documentElement.classList.contains('select-none')).toBe(false);
		offCard();
		expect(frameRule()).not.toContain('none');
	});

	it('detaching removes the bubble and stops listening', () => {
		pointer(holder, 'pointerdown');
		vi.advanceTimersByTime(500);
		expect(tip()).not.toBeNull();
		off();
		expect(tip()).toBeNull();
		pointer(holder, 'pointerdown');
		vi.advanceTimersByTime(600);
		expect(tip()).toBeNull();
		off = () => {};
	});
});

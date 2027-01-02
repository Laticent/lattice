import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installEarlyPress, pressEarly } from './early-press';

// The browser behavior is e2e/present-early-press.spec.ts. Here: what a press is, and that `end` leaves nothing behind.
const box = { left: 10, right: 60, top: 10, bottom: 50, width: 50, height: 40, x: 10, y: 10, toJSON: () => ({}) };
const none = { ...box, right: 10, width: 0 };
const fire = (type: string, x = 20, y = 20, init: PointerEventInit & { at?: number } = {}, on: Element | Window = document.body) => {
	const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, ...init });
	Object.defineProperty(e, 'isPrimary', { value: init.isPrimary ?? true });
	Object.defineProperty(e, 'pointerType', { value: init.pointerType ?? 'touch' });
	Object.defineProperty(e, 'timeStamp', { value: init.at ?? 0 });
	on.dispatchEvent(e);
};
const press = (x?: number, y?: number, init?: PointerEventInit) => {
	fire('pointerdown', x, y, init);
	fire('pointerup', x, y, init);
};
const cover = () => document.getElementById('studio-early');
const shell = () => document.getElementById('studio-ssr-shell') as HTMLElement;

describe('installEarlyPress', () => {
	beforeEach(() => {
		// As in studio.astro: the script runs before the loading screen's own markup has arrived.
		document.body.innerHTML = '<div role="status"><div id="studio-early" style="display:none"><button>Cancel</button></div></div>';
		installEarlyPress(['Reshape slide'], ['live-key']);
		document.body.insertAdjacentHTML('beforeend', '<div id="studio-ssr-shell"><button aria-label="Present"></button><button aria-label="Present"></button></div>');
		const [hidden, shown] = shell().querySelectorAll('button');
		hidden.getBoundingClientRect = () => none;
		shown.getBoundingClientRect = () => box;
	});
	afterEach(() => {
		window.__studioEarly?.end();
		sessionStorage.clear();
		history.replaceState(null, '', '/');
	});

	it('keeps the name of the visible button pressed, and shows the cover', () => {
		press();
		expect(window.__studioEarly?.name).toBe('Present');
		expect(cover()?.style.display).toBe('');
	});
	it('ignores a press beside it, a second finger, another mouse button, and one that ends elsewhere', () => {
		press(200, 200);
		press(20, 20, { isPrimary: false });
		press(20, 20, { button: 2 });
		fire('pointerdown');
		fire('pointerup', 20, 300);
		expect(window.__studioEarly?.name).toBe('');
		expect(cover()?.style.display).toBe('none');
	});
	it('keeps a tap that Safari ends with a cancel on the spot', () => {
		fire('pointerdown');
		fire('pointermove', 22, 20);
		fire('pointercancel', 28, 20, { at: 187 });
		expect(window.__studioEarly?.name).toBe('Present');
		expect(cover()?.style.display).toBe('');
		fire('blur', 0, 0, { at: 5000 }, window);
		expect(window.__studioEarly?.name).toBe('Present');
	});
	it('keeps a press that moved about on the button and lifted there', () => {
		fire('pointerdown', 20, 20);
		fire('pointermove', 45, 20);
		fire('pointerup', 45, 20);
		expect(window.__studioEarly?.name).toBe('Present');
	});
	it('keeps a press that takes the focus from something else on the page', () => {
		const link = document.body.appendChild(document.createElement('button'));
		link.focus();
		fire('pointerdown');
		link.blur();
		fire('pointerup');
		expect(window.__studioEarly?.name).toBe('Present');
	});
	it('takes a cancel that names no mouse button, as a browser may send it', () => {
		fire('pointerdown');
		fire('pointercancel', 20, 20, { button: -1, at: 187 });
		expect(window.__studioEarly?.name).toBe('Present');
	});
	it.each<[string, () => void]>([
		['a finger that ended elsewhere', () => fire('pointercancel', 20, 29)],
		['a cancel that names no place', () => fire('pointercancel', 0, 0)],
		['a finger that moved and came back', () => { fire('pointermove', 20, 40); fire('pointercancel'); }],
		['a long press', () => fire('pointercancel', 20, 20, { at: 500 })],
		['a pinch', () => { fire('pointerdown', 22, 22, { isPrimary: false }); fire('pointercancel'); }],
		['a system panel that takes the focus after the cancel', () => { fire('pointercancel', 20, 20, { at: 100 }); fire('blur', 0, 0, { at: 300 }, window); }],
		['a system panel that takes the focus before the cancel', () => { fire('blur', 0, 0, {}, window); fire('pointercancel'); }],
		['another app in front after the cancel', () => {
			fire('pointercancel');
			Object.defineProperty(document, 'hidden', { value: true, configurable: true });
			document.dispatchEvent(new Event('visibilitychange'));
			Reflect.deleteProperty(document, 'hidden');
		}],
	])('does not keep a canceled press: %s', (_what, end) => {
		fire('pointerdown');
		end();
		fire('pointerup');
		expect(window.__studioEarly?.name).toBe('');
		expect(cover()?.style.display).toBe('none');
	});
	it('ignores a press once the app has taken over, or on something above the loading screen', () => {
		const above = document.body.appendChild(document.createElement('div'));
		fire('pointerdown', 20, 20, {}, above);
		fire('pointerup', 20, 20, {}, above);
		expect(window.__studioEarly?.name).toBe('');
		shell().dataset.handoff = 'chrome';
		press();
		expect(window.__studioEarly?.name).toBe('');
	});
	it.each([['a live link', () => history.replaceState(null, '', '/#live=x')], ['a live session to resume', () => sessionStorage.setItem('live-key', '1')], ['a lesson link', () => history.replaceState(null, '', '/?lesson=x')]])('keeps nothing with %s', (_what, set) => {
		set();
		press();
		expect(window.__studioEarly?.name).toBe('');
	});
	it('Cancel forgets the press as the finger lands, and hides the cover as it lifts', () => {
		press();
		const cancel = cover()?.querySelector('button') as HTMLElement;
		fire('pointerdown', 0, 0, {}, cancel);
		expect(window.__studioEarly?.name).toBe('');
		expect(cover()?.style.display).toBe('');
		fire('pointerup', 0, 0, {}, cancel);
		expect(cover()?.style.display).toBe('none');
	});
	it('a failed start drops the press, and the page can be pressed again', () => {
		press();
		document.dispatchEvent(new Event('astro:hydration-error'));
		expect(window.__studioEarly?.name).toBe('');
		press();
		expect(window.__studioEarly?.name).toBe('Present');
	});
	it('end takes the cover away and stops listening', () => {
		const early = window.__studioEarly;
		early?.end();
		expect(cover()).toBeNull();
		expect(window.__studioEarly).toBeUndefined();
		press();
		expect(early?.name).toBe('');
	});
	it('runs as page text, closing over nothing', () => {
		window.__studioEarly?.end();
		document.body.innerHTML = '<div id="studio-ssr-shell"></div><div><div id="studio-early"><button></button></div></div>';
		new Function(`(${installEarlyPress.toString()})([],[])`)();
		expect(window.__studioEarly?.name).toBe('');
	});
	it('counts a press on the layer that catches taps while a press waits', () => {
		window.__studioEarly?.end();
		document.body.innerHTML = '<div id="studio-ssr-shell"><button aria-label="Share"></button></div><div><div id="studio-early"><button></button></div><span></span></div>';
		(shell().firstElementChild as HTMLElement).getBoundingClientRect = () => box;
		installEarlyPress([], []);
		press();
		const on = document.querySelector('span') as HTMLElement;
		for (const type of ['pointerdown', 'pointerup']) fire(type, 20, 20, {}, on);
		expect(window.__studioEarly?.name).toBe('Share');
	});
});

describe('pressEarly', () => {
	it('presses the button on screen, also where the browser has no checkVisibility', () => {
		vi.stubGlobal('PointerEvent', MouseEvent);
		document.body.innerHTML = '<button aria-label="Share"></button><button aria-label="Share"></button>';
		const [hidden, shown] = document.querySelectorAll('button');
		expect(shown.checkVisibility).toBeUndefined();
		shown.getClientRects = () => [box] as unknown as DOMRectList;
		const clicked: Element[] = [];
		for (const b of [hidden, shown]) b.addEventListener('click', () => clicked.push(b));
		pressEarly('Share');
		expect(clicked).toEqual([shown]);
		vi.unstubAllGlobals();
	});
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installEarlyPress } from './early-press';

// The browser behavior is e2e/present-early-press.spec.ts. Here: what a press is, and that `end` leaves nothing behind.
const box = { left: 10, right: 60, top: 10, bottom: 50, width: 50, height: 40, x: 10, y: 10, toJSON: () => ({}) };
const none = { ...box, right: 10, width: 0 };
const fire = (type: string, x = 20, y = 20, init: PointerEventInit = {}, on: Element = document.body) => {
	const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, ...init });
	Object.defineProperty(e, 'isPrimary', { value: init.isPrimary ?? true });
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
		document.body.innerHTML = '<div id="studio-ssr-shell"><button aria-label="Present"></button><button aria-label="Present"></button></div><div role="status"><div id="studio-early" style="display:none"><button>Cancel</button></div></div>';
		const [hidden, shown] = shell().querySelectorAll('button');
		hidden.getBoundingClientRect = () => none;
		shown.getBoundingClientRect = () => box;
		installEarlyPress(['Present'], ['live-key']);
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
});

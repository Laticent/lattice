import type { Locator } from '@playwright/test';

/** One finger down in the middle of `el`, then that many pixels lower at each place: for each move, whether the page stopped
 *  it. Safari on iOS sends no click after a stopped move, and no browser on Linux shows that, so this reads the cause. The
 *  events are made up, as WebKit here has no touch input. */
export async function stopped(el: Locator, ...places: number[]): Promise<boolean[]> {
	return el.evaluate((node, downs) => {
		const r = node.getBoundingClientRect();
		const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
		const send = (type: string, dy: number) => {
			const touch = [{ identifier: 1, target: node, clientX: x, clientY: y + dy }];
			const e = Object.assign(new Event(type, { bubbles: true, cancelable: true, composed: true }), { touches: type === 'touchend' ? [] : touch, changedTouches: touch });
			node.dispatchEvent(e);
			return e.defaultPrevented;
		};
		send('touchstart', 0);
		const out = downs.map((dy) => send('touchmove', dy));
		send('touchend', downs[downs.length - 1]);
		return out;
	}, places);
}

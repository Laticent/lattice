import type { Locator } from '@playwright/test';
import { connectMockModel, routeMockModel, say } from './mock-model';
import { expect, gotoStudio, isPhone, openChatAtWidth, test } from './studio-fixture';

// A FINGER THAT MOVES A LITTLE IS STILL TAPPING (ui/tap-wobble.ts). An open sheet locks the page's scroll by stopping touch
// moves, and Safari on an iPhone sends no click for a tap whose move was stopped. Only an iPhone drops that click: here the
// browsers show whether the move is stopped, which is its cause. The events are made up, as WebKit here has no touch input.
async function stopped(el: Locator, ...places: number[]): Promise<boolean[]> {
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

test('@webkit-phone @phone-smoke a tap that wobbles is left alone in the chat sheet and in a panel opened from it', async ({ page }) => {
	test.skip(!isPhone(page), 'a phone only: the chat is a sheet there');
	await connectMockModel(page);
	await routeMockModel(page, () => say('ok'));
	await gotoStudio(page);
	await openChatAtWidth(page, page.viewportSize()?.width ?? 390);
	const library = page.getByRole('button', { name: 'Attach from your Library' });
	await expect(page.locator('body')).toHaveAttribute('data-scroll-locked');
	expect(await stopped(library, 1, 5)).toEqual([false, false]);
	await library.click();
	const videos = page.getByTestId('chat-attach').getByRole('tab', { name: 'Videos' });
	expect(await stopped(videos, 1, 5)).toEqual([false, false]);
	// A drag still belongs to the lock, or the page behind would scroll.
	expect(await stopped(videos, 2, 30, 90)).toEqual([false, true, true]);
});

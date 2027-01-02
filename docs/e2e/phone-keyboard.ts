import type { Page } from '@playwright/test';

// A PHONE HELD SIDEWAYS, AND ITS KEYBOARD. The keyboard is the visual viewport set by hand, as in sheet-phone-fit.spec.ts:
// a phone's window and touch, NOT an iPhone.

/** An iPhone 17 Pro held sideways, as Safari sizes the page. */
export const SIDEWAYS = { width: 874, height: 292 };

/** With two tabs open 16 px are visible, but Safari's bar starts about 9 px below them, so one line of text still fits above it. */
export const ONE_LINE = 24;

/** The keyboard comes up and leaves `height` px visible; `null` takes it away. */
export const setVisible = (page: Page, height: number | null): Promise<void> =>
	page.evaluate((h) => {
		const vv = window.visualViewport as VisualViewport;
		Object.defineProperty(vv, 'height', { configurable: true, get: () => h ?? window.innerHeight });
		vv.dispatchEvent(new Event('resize'));
	}, height);

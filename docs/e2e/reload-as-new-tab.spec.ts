import type { Page } from '@playwright/test';
import { deckEditorText, expect, gotoStudio, reloadAsNewTab, test } from './studio-fixture';

// RELOAD AS A NEW TAB SEEDS A PAGE THAT HAS LOADED (#4657). `gotoStudio` returns at the first slide, which can paint
// before the page's `load` event. When `load` lands, `pageshow` fires and the Studio points the address back at the deck
// it has open (`reassert` in components/studio/studio-store.ts). A seed that cleared `?deck=` before that is undone, and
// the reload opens the welcome deck instead of the seeded one. So `reloadAsNewTab` waits for `load` before it seeds.
//
// The test holds the first image the page asks for, so `load` cannot land on its own, then calls the helper. The check
// that follows reaches the page behind the helper's first call into it: a helper that seeds at once has seeded by then,
// on a page that has not loaded. Only then is the image let go. Every wait is a signal (#32).

const DECK = { id: 'seeded-after-load', title: 'Seeded after load', text: '# Seeded after load\n\n- opened by the reload\n' };

/** Hold the first image request until `release()`. `held` settles once one is held. */
async function holdFirstImage(page: Page): Promise<{ held: Promise<void>; release: () => void }> {
	let release!: () => void;
	const gate = new Promise<void>((r) => {
		release = r;
	});
	let seen!: () => void;
	const held = new Promise<void>((r) => {
		seen = r;
	});
	let first = true;
	await page.route('**/*', async (route) => {
		if (first && route.request().resourceType() === 'image') {
			first = false;
			seen();
			await gate;
		}
		// The reload can end the held request's document first; a route the page dropped has nothing to continue.
		await route.continue().catch(() => {});
	});
	return { held, release };
}

test('reloadAsNewTab waits for the page to load before it seeds, so the reload opens the seeded deck (#4657) @gecko', async ({ page }) => {
	const image = await holdFirstImage(page);
	await gotoStudio(page);
	await image.held;
	expect(await page.evaluate(() => document.readyState), 'the held image did not keep the page from loading').not.toBe('complete');
	await page.evaluate((d) => {
		const index = JSON.parse(localStorage.getItem('feybon-studio-deck-index') || '[]');
		index.push({ id: d.id, title: d.title, builtin: false });
		localStorage.setItem('feybon-studio-deck-index', JSON.stringify(index));
		localStorage.setItem(`feybon-studio-src-${d.id}`, JSON.stringify(d.text));
	}, DECK);

	const reloading = reloadAsNewTab(page, DECK.id);
	const early = await page.evaluate(() => ({
		loaded: document.readyState === 'complete',
		active: (JSON.parse(localStorage.getItem('feybon-studio-active') || 'null') as { deckId?: string } | null)?.deckId,
	}));
	image.release();
	await reloading;
	expect(early, 'the helper seeded a page that had not loaded, so pageshow can put the open deck back in the address').not.toEqual({
		loaded: false,
		active: DECK.id,
	});
	await expect.poll(() => deckEditorText(page), { message: 'the reload opened another deck than the seeded one' }).toContain('opened by the reload');
});

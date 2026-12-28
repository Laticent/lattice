import type { Page } from '@playwright/test';
import { expect, gotoStudio, railButtons, setEditorContent, test } from './studio-fixture';

// OPENING COMPOSE ON A PHONE RESTYLES NO SLIDE.
//
// The phone keeps both panes mounted and swaps them. The hidden editor was off with `visibility: hidden` and
// `pointer-events: none`, which every element inside inherits, and Compose wrote its keyboard height on <html>, which
// everything inherits too. So one tap restyled the whole deck, once for each. The oracle is the cause, not a time: what a
// slide computes with the pane hidden is what it computes with the pane shown.

// Touch is what makes this a phone to Compose: with a mouse it never listens for a keyboard, and half of this test could not fail.
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

const PREVIEW = 'Preview';
const COMPOSE = 'Compose — rich editor';
const tap = (page: Page, name: string) => page.locator(`button[aria-label="${name}"]:visible`).first().click();

const read = (page: Page) =>
	page.evaluate(() => {
		const text = document.querySelector('#studio-pane-editor .cs-slide-content > *') as HTMLElement;
		const { visibility, pointerEvents } = getComputedStyle(text);
		return { inherited: { visibility, pointerEvents }, drawn: text.checkVisibility({ visibilityProperty: true }), inert: !!text.closest('[inert]') };
	});

test('the hidden phone Compose is hidden without a style its slides inherit @mobile @webkit-phone @gecko', async ({ page }) => {
	await gotoStudio(page);
	expect(await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches), 'Compose listens for a keyboard').toBe(false);
	await tap(page, COMPOSE);
	const editor = page.locator('#studio-pane-editor .cs-host .ProseMirror');
	await expect(editor).toBeVisible();
	const shown = await read(page);
	expect(shown).toMatchObject({ drawn: true, inert: false });

	// The author was writing: leaving takes the caret out of the pane, which is what puts a phone's keyboard down.
	await editor.focus();
	await tap(page, PREVIEW);
	await expect(editor).toBeHidden();
	const hidden = await read(page);
	expect(hidden).toMatchObject({ drawn: false, inert: true });
	expect(hidden.inherited).toEqual(shown.inherited);
	await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('#studio-pane-editor'))).toBe(false);

	// Nothing about the keyboard reaches <html> while none is up.
	await page.evaluate(() => {
		const w = window as unknown as { __kb: string[] };
		w.__kb = [];
		new MutationObserver(() => {
			const v = document.documentElement.style.getPropertyValue('--cs-kb-inset');
			if (v) w.__kb.push(v);
		}).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
	});
	await tap(page, COMPOSE);
	await expect(editor).toBeVisible();
	await editor.focus();
	await expect(editor).toBeFocused();
	expect(await page.evaluate(() => (window as unknown as { __kb: string[] }).__kb)).toEqual([]);
});

// The space under the last slide is measured by an observer, and a hidden pane's observers are silent. A phone turned or
// resized behind the Preview left it stale, and Compose opened short of the last slide.
test('Compose opens on the last slide picked behind a resized Preview @mobile @webkit-phone @gecko', async ({ page }) => {
	const slides = 12;
	await gotoStudio(page);
	await tap(page, 'Markdown source');
	await setEditorContent(page, Array.from({ length: slides }, (_, i) => `## Slide ${i + 1}\n\nOne short line.\n`).join('\n---\n\n'));
	await tap(page, COMPOSE);
	const boxes = page.locator('#studio-pane-editor .cs-slide');
	await expect(boxes).toHaveCount(slides);
	await tap(page, PREVIEW);
	// From the first slide, so the pick below has to move the hidden pane.
	await railButtons(page).first().click();
	const host = page.locator('#studio-pane-editor .cs-host');
	await expect.poll(() => host.evaluate((el) => el.scrollTop)).toBeLessThan(20);
	await page.setViewportSize({ width: 430, height: 1000 });
	await railButtons(page).nth(slides - 1).click();
	await expect.poll(() => host.evaluate((el) => el.scrollTop), { message: 'the pick scrolled the hidden pane' }).toBeGreaterThan(500);

	// Where the last slide sits on each frame that shows the pane, the first one included.
	await page.evaluate(() => {
		const w = window as unknown as { __tops: number[] };
		w.__tops = [];
		const pane = document.querySelector('#studio-pane-editor .cs-host') as HTMLElement;
		const read = () => {
			const last = pane.querySelector('.ProseMirror')?.lastElementChild;
			if (last && !pane.closest('[inert]')) w.__tops.push(Math.round(last.getBoundingClientRect().top - pane.getBoundingClientRect().top));
			if (w.__tops.length < 20) requestAnimationFrame(read);
		};
		requestAnimationFrame(read);
	});
	await tap(page, COMPOSE);
	const tops = () => page.evaluate(() => (window as unknown as { __tops: number[] }).__tops);
	await expect.poll(async () => (await tops()).length).toBe(20);
	expect([...new Set(await tops())]).toEqual([8]);
});

// THE LAYOUT BUTTON — Compose names each slide's layout on its bar and changes it from a menu
// (engineering/decisions/2026-11-15-compose-layout-button.md). Driven on the real Studio: the button
// on every slide, a look applied live, a layout that keeps the text, one that asks before replacing
// it, one Undo for the whole visit, and nothing on the page moving when a slide is focused.
import type { Page } from '@playwright/test';
import { expect, gotoStudio, persistedSource, pressNotice, setEditorContent, test } from './studio-fixture';

const COMPOSE = 'Compose — rich editor';

const DECK = [
	'---', 'marp: true', 'theme: indaco', '---', '',
	'<!-- @meta{layout=big-number} -->', '', '`The whole idea`', '', '- 0', '  - boxes to drag: you write Markdown, the engine designs the slide.', '',
	'---', '',
	'<!-- @meta{layout=cards-grid, class=three} -->', '', '## Three ways in.', '', '- Write', '  - Plain Markdown in any editor.', '- Compose', '  - Point and click in the Studio.', '- Ask', '  - Describe the slide to the assistant.', '',
	'---', '',
	'<!-- @meta{layout=stats} -->', '', '## By the numbers.', '', '1. 80', '   - components', '2. 12', '   - themes', '',
].join('\n');

/** The persisted deck source, JSON-decoded (see compose-fenced-code.spec.ts). */
async function deckSource(page: Page): Promise<string> {
	const raw = await persistedSource(page);
	try {
		const v = JSON.parse(raw);
		return typeof v === 'string' ? v : raw;
	} catch {
		return raw;
	}
}

async function openDeck(page: Page): Promise<void> {
	await gotoStudio(page);
	const sourceTab = page.getByRole('button', { name: 'Markdown source', exact: true }).first();
	if (await sourceTab.isVisible().catch(() => false)) await sourceTab.click();
	await setEditorContent(page, DECK);
	await page.getByRole('button', { name: COMPOSE, exact: true }).first().click();
	await page.locator('.cs-host .ProseMirror').waitFor();
	await expect(page.locator('.cs-slide')).toHaveCount(3);
}

/** The quiet button on slide `i` (shown while that slide is not the active one). */
const ghost = (page: Page, i: number) => page.locator('.cs-slide').nth(i).locator('.cs-sb-ghost');
/** The pill's button on the active slide. */
const pillButton = (page: Page) => page.locator('.cs-slide-active .cs-sb-pill .cs-sb-layout');
const menu = (page: Page) => page.getByRole('dialog', { name: /^Layout of slide \d+$/ });
const freshRows = (page: Page) => menu(page).getByRole('group', { name: 'Starts from an example' });
/** A layout row, in either list: an option where it keeps the text, a button where it starts from an example (it asks
 *  first, and a listbox may hold nothing but options). */
const layoutRow = (page: Page, name: RegExp) => menu(page).getByRole('option', { name }).or(freshRows(page).getByRole('button', { name }));

test('@crosswidth @webkit-phone @gecko every slide names its layout, and the quiet copy opens the menu on its own slide', async ({ page }) => {
	await openDeck(page);
	// Compose opens on the last slide: its pill names it, and the other two carry the quiet copy.
	await expect(pillButton(page).locator('.cs-lb-name')).toHaveText('stats');
	await expect(ghost(page, 0).locator('.cs-lb-name')).toHaveText('big-number');
	await expect(ghost(page, 1).locator('.cs-lb-name')).toHaveText('cards-grid');
	await ghost(page, 0).click();
	await expect(menu(page)).toBeVisible();
	await expect(menu(page)).toHaveAccessibleName('Layout of slide 1');
	await expect(page.locator('.cs-slide').nth(0)).toHaveClass(/cs-slide-active/);
	// The layout in effect is the selected row, and the manifest's alternatives follow with their reasons.
	await expect(menu(page).getByRole('option', { name: /^big-number/, selected: true })).toBeVisible();
	await expect(layoutRow(page, /^stats.*row of 2-3 metrics/i)).toBeVisible();
	await expect(pillButton(page)).toHaveAttribute('aria-expanded', 'true');
});

test('@crosswidth @webkit-phone @webkit-tablet @gecko a look applies at once, the menu stays open, and Done keeps it with one Undo', async ({ page }) => {
	await openDeck(page);
	await ghost(page, 1).click();
	const look = menu(page).getByRole('button', { name: 'four', exact: true });
	await look.click();
	await expect(look).toHaveAttribute('aria-pressed', 'true');
	// Written as the record, in the old comment's place (record note §15): the Studio writes `@meta` only.
	await expect.poll(() => deckSource(page)).toContain('<!-- @meta{layout=cards-grid, class=four} -->');
	expect(await deckSource(page)).not.toContain('<!-- _class: cards-grid');
	// `numbered` is written as an ordered list, not a class: the menu does not offer it as a look.
	await expect(menu(page).getByRole('button', { name: 'numbered', exact: true })).toHaveCount(0);
	await menu(page).getByRole('button', { name: 'Done' }).click();
	await expect(menu(page)).toBeHidden();
	await expect(pillButton(page)).toBeFocused();
	// Undo gives the slide back exactly as the author wrote it, old comment included.
	await pressNotice(page, /^Slide \d+ is now /);
	await expect.poll(() => deckSource(page)).toContain('<!-- @meta{layout=cards-grid, class=three} -->');
});

test('@crosswidth @webkit-phone @webkit-tablet @gecko a layout that reads the text keeps it; one that cannot asks before replacing it', async ({ page }) => {
	await openDeck(page);
	await pillButton(page).click();
	await layoutRow(page, /^big-number/).click();
	await expect.poll(() => deckSource(page)).toContain('<!-- @meta{big-number} -->\n\n## By the numbers.');
	expect(await deckSource(page)).toContain('   - components');
	// The family stays the one the slide started with, so `stats` is still on offer to go back to.
	await layoutRow(page, /^stats/).click();
	// A new layout is written as its bare word (LFM §2.3); the Undo below restores the deck's own `layout=stats`.
	await expect.poll(() => deckSource(page)).toContain('<!-- @meta{stats} -->\n\n## By the numbers.');
	// A stats slide's text does not fit every layout, so the second list is there: a row in it asks before it replaces.
	const first = freshRows(page).getByRole('button').first();
	await expect(first).toBeVisible();
	const name = ((await first.locator('.font-mono').textContent()) || '').trim();
	await first.click();
	await menu(page).getByRole('button', { name: 'Keep my text' }).click();
	expect(await deckSource(page)).toContain('   - components');
	await first.click();
	await menu(page).getByRole('button', { name: 'Replace text' }).click();
	// Starting from an example writes the example's settings as one record, and only one: the skeleton's own record never
	// rides into the body.
	await expect.poll(() => deckSource(page)).toContain(`<!-- @meta{${name}`);
	const third = (await deckSource(page)).split(/\n---\n/).at(-1) ?? '';
	expect(third.match(/<!--\s*(?:@meta\{|_class:)/g)).toHaveLength(1);
	expect(await deckSource(page)).toContain('## By the numbers.');
	expect(await deckSource(page)).not.toContain('   - components');
	await page.keyboard.press('Escape');
	await expect(menu(page)).toBeHidden();
	// One Undo takes back the whole visit, however many picks it held.
	await pressNotice(page, /^Slide \d+ is now /);
	await expect.poll(() => deckSource(page)).toContain('<!-- @meta{layout=stats} -->\n\n## By the numbers.\n\n1. 80\n   - components');
});

test('@crosswidth @webkit-phone @gecko focusing a slide or opening its menu moves nothing on the page', async ({ page }) => {
	await openDeck(page);
	// The page may scroll to bring the chosen slide into view; what must not change is the LAYOUT: where each slide's text
	// sits relative to the first slide's. Every slide is measured, not just the two ends: a bar that grew on one slide and
	// shrank on another would cancel out between the ends (the first draft of this test did exactly that, and stayed green
	// with the quiet button turned into a row of its own).
	const tops = page.locator('.cs-slide .cs-slide-content > :first-child');
	const layout = async () => {
		const ys = await tops.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().y));
		return ys.map((y) => y - ys[0]);
	};
	const close = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.1);
	const before = await layout();
	// To a tenth of a pixel: Gecko reports the same box as 474.90000915 and 474.89997864 across a re-layout.
	await ghost(page, 1).click();
	await expect(menu(page)).toBeVisible();
	expect(close(await layout(), before), `slide offsets ${JSON.stringify(await layout())} vs ${JSON.stringify(before)}`).toBe(true);
	await page.keyboard.press('Escape');
	await expect(menu(page)).toBeHidden();
	expect(close(await layout(), before), `slide offsets ${JSON.stringify(await layout())} vs ${JSON.stringify(before)}`).toBe(true);
});

test('@crosswidth @webkit-phone @gecko the menu keeps its preview frames between opens', async ({ page }) => {
	// WebKit never frees a preview frame's document once the frame is destroyed (preview-pool.tsx), so a menu of live
	// previews that rebuilt its frames on every open would strand memory on an iPhone each time. Counted, not timed: every
	// frame the page ever creates, after the first open and after three more on other slides.
	await page.addInitScript(() => {
		const w = window as unknown as { __framesMade: number };
		w.__framesMade = 0;
		new MutationObserver((records) => {
			for (const r of records)
				for (const n of r.addedNodes) {
					if (n instanceof HTMLIFrameElement) w.__framesMade++;
					else if (n instanceof Element) w.__framesMade += n.querySelectorAll('iframe').length;
				}
		}).observe(document, { childList: true, subtree: true });
	});
	await openDeck(page);
	const made = () => page.evaluate(() => (window as unknown as { __framesMade: number }).__framesMade);
	const visit = async (i: number) => {
		await ghost(page, i).click();
		await expect(menu(page)).toBeVisible();
		// The pool has given the previews their frames (LayoutMenu's `data-pool-held`, from PreviewPool's own report), so any
		// frame this open was going to make has been made.
		await expect(menu(page).locator('[data-pool-held]')).not.toHaveAttribute('data-pool-held', '0');
		await page.keyboard.press('Escape');
		await expect(menu(page)).toBeHidden();
	};
	const before = await made();
	await visit(0);
	const afterFirst = await made();
	expect(afterFirst, 'the first open makes the pool its frames').toBeGreaterThan(before);
	await visit(1);
	await visit(0);
	await visit(1);
	expect(await made(), 'frames made by three more opens (the pool re-points the frames it has)').toBe(afterFirst);
});

// EVERY PREVIEW FITS ITS FRAME. A row's preview column is 64px and its frame's 1px border leaves 62px inside, so a preview
// sized to 64px lost its right edge to the frame's clip, in every engine; the owner saw it on an iPhone (2026-12-07).
test('@crosswidth @webkit-phone @gecko each layout preview fits inside its frame, edge to edge', async ({ page }) => {
	await openDeck(page);
	await ghost(page, 0).click();
	await expect(menu(page)).toBeVisible();
	// The pool has given the previews their frames, so the rows are laid out as they will be drawn.
	await expect(menu(page).locator('[data-pool-held]')).not.toHaveAttribute('data-pool-held', '0');
	const overflow = await page.evaluate(() =>
		[...document.querySelectorAll('[role="dialog"] button > span.overflow-hidden')].map((f) => (f.firstElementChild as HTMLElement).getBoundingClientRect().width - (f as HTMLElement).clientWidth),
	);
	expect(overflow.length, 'the menu lists layouts with previews').toBeGreaterThan(0);
	for (const [i, px] of overflow.entries()) expect(px, `preview ${i + 1} is wider than its frame`).toBeLessThanOrEqual(0.5);
});

// THE TITLE FIELD (lente §3.4; moved into this menu from a row on each slide's top edge, owner 2026-12-13). Slide 1 has no
// heading, so the menu offers a title: the guess, tagged, written only when the author confirms it, into the slide's record.
test('@crosswidth @webkit-phone @gecko a slide with no heading names itself in the menu, and a close keeps typed words', async ({ page }) => {
	await openDeck(page);
	await ghost(page, 0).click();
	const field = menu(page).getByRole('textbox', { name: 'Title' });
	// The guess comes from the lint core, loaded on demand; nothing is written for it.
	await expect(field).not.toHaveValue('', { timeout: 20_000 });
	await expect(menu(page).getByText('Guess', { exact: true })).toBeVisible();
	expect(await deckSource(page)).not.toContain('title=');
	await field.fill('The whole idea');
	await field.press('Enter');
	await expect.poll(() => deckSource(page)).toContain('title=The whole idea');
	expect(await deckSource(page)).toContain('layout=big-number');
	await expect(menu(page).getByText('Guess', { exact: true })).toHaveCount(0);
	// Typed, then closed with Done: the close writes the words and says so, with one Undo.
	await field.fill('One idea');
	await menu(page).getByRole('button', { name: 'Done' }).click();
	await expect(menu(page)).toBeHidden();
	await expect.poll(() => deckSource(page)).toContain('title=One idea');
	await pressNotice(page, /^Slide 1 is titled “One idea”\.$/);
	await expect.poll(() => deckSource(page)).not.toContain('title=');
	// A slide with a heading shows no field: its heading is its title.
	await ghost(page, 2).click();
	await expect(menu(page).getByRole('button', { name: 'Done' })).toBeVisible();
	await expect(menu(page).getByRole('textbox', { name: 'Title' })).toHaveCount(0);
});

// THE TITLE FIELD WITH A KEYBOARD UP, on a phone. The menu is the Studio's standard sheet, which lifts and shortens itself by
// the keyboard (`--kb`, `--vvh`, ui/panel.tsx) while a text field in it has focus. No runner raises iOS's software keyboard
// (engineering/gotchas/studio-playground.md, "The iOS Simulator's WebDriver taps never raise the software keyboard"), so the
// keyboard's height is set by hand, as export-filenames.spec.ts does: the field and Done stay above it.
test('@mobile @webkit-phone a phone typing a title keeps the field and Done above the keyboard', async ({ page }) => {
	await openDeck(page);
	await ghost(page, 0).click();
	const field = menu(page).getByRole('textbox', { name: 'Title' });
	await expect(field).not.toHaveValue('', { timeout: 20_000 });
	await field.click();
	await expect(field).toBeFocused();
	const kb = 320;
	await page.evaluate((k) => {
		document.documentElement.style.setProperty('--kb', `${k}px`);
		document.documentElement.style.setProperty('--vvh', `${window.innerHeight - k}px`);
	}, kb);
	const visibleBottom = (page.viewportSize()?.height ?? 0) - kb;
	const done = menu(page).getByRole('button', { name: 'Done' });
	// The sheet answers to the focused field: it is lifted to the keyboard's top, not left underneath it.
	await expect.poll(async () => { const b = await menu(page).boundingBox(); return b ? Math.round(b.y + b.height) : Number.POSITIVE_INFINITY; }, { message: 'the sheet stayed under the keyboard' }).toBeLessThanOrEqual(visibleBottom + 1);
	for (const [name, el] of [['the Title field', field], ['Done', done]] as const) {
		await expect.poll(async () => (await el.boundingBox())?.y ?? -1, { message: `${name} is above the top of the screen` }).toBeGreaterThanOrEqual(0);
		await expect.poll(async () => { const b = await el.boundingBox(); return b ? b.y + b.height : Number.POSITIVE_INFINITY; }, { message: `${name} is under the keyboard` }).toBeLessThanOrEqual(visibleBottom);
	}
	// Typed with the keyboard up: it lands live, before any close.
	await field.fill('A whole new idea');
	await expect.poll(() => deckSource(page)).toContain('title=A whole new idea');
});

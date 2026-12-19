import { expect, type Page, test } from '@playwright/test';
import { isPhone, persistedSource, waitForStudioPaint } from './studio-fixture';

// COMPOSE WRITES BACK WHAT THE AUTHOR WROTE, on the real save path (engineering/decisions/2026-11-10-compose-first.md §6).
// deck-fidelity.test.ts proves it on every example deck at unit level; this drives the Studio as a visitor does (no stored
// mode, so Compose), types one character, and reads the bytes the Studio saved. Each line below is spelled the way the
// serializer does NOT write it: `_em_`, `*` bullets, `1)` numbers, a padded table with a `:--:` row, a tight `\n---\n`
// separator, a `_class` under an eyebrow line, and the deck's trailing newline.
const DECK = [
	'---',
	'theme: indaco',
	'---',
	'',
	'`Q3 review`',
	'<!-- @meta{layout=content} -->',
	'',
	'# The quarter',
	'',
	'An _em_ word and __strong__ text, about ~8% of it.',
	'',
	'* first point',
	'* second point',
	'',
	'---',
	'# Numbers',
	'',
	'1) one',
	'2) two',
	'',
	'| Item | Value |',
	'|:--:|--:|',
	'| a    | 1     |',
	'',
].join('\n');

async function openSeeded(page: Page): Promise<void> {
	await page.addInitScript((deck) => localStorage.setItem('lattice-studio-src-welcome', JSON.stringify(deck)), DECK);
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
	if (isPhone(page)) await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
	await expect(page.locator('#studio-pane-editor .cs-host .ProseMirror')).toBeVisible();
}

/** Click into `el`, then put the caret at the end of its last text: a DOM selection, which ProseMirror reads (`End`
 *  stops at the end of a WRAPPED visual line, not of the block). */
async function caretAtEnd(el: import('@playwright/test').Locator): Promise<void> {
	await el.click();
	await el.evaluate((node) => {
		const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
		let last: Text | null = null;
		for (let t = walker.nextNode(); t; t = walker.nextNode()) if ((t as Text).data.length) last = t as Text;
		if (!last) return;
		const r = document.createRange();
		r.setStart(last, last.data.length);
		r.collapse(true);
		getSelection()?.removeAllRanges();
		getSelection()?.addRange(r);
	});
}

/** The deck the Studio saved, once it differs from the seed. */
const saved = (page: Page) => persistedSource(page).then((v) => (v ? (JSON.parse(v) as string) : ''));

test('@crosswidth @gecko @webkit-tablet @webkit-phone typing one character in Compose changes one line of the saved deck, in the author’s spelling', async ({ page }) => {
	await openSeeded(page);
	const para = page.locator('#studio-pane-editor .ProseMirror > .cs-slide').nth(0).locator('p', { hasText: 'about' });
	await caretAtEnd(para);
	await page.keyboard.type('!');
	await expect.poll(() => saved(page)).toBe(DECK.replace('about ~8% of it.', 'about ~8% of it.!'));
});

test('@crosswidth @gecko @webkit-tablet an edit in a list keeps its markers, and an edit in a table keeps its other rows', async ({ page }) => {
	await openSeeded(page);
	const item = page.locator('#studio-pane-editor .ProseMirror > .cs-slide').nth(0).locator('li', { hasText: 'second point' });
	await caretAtEnd(item);
	await page.keyboard.type('s');
	await expect.poll(() => saved(page)).toBe(DECK.replace('* second point', '* second points'));
	const cell = page.locator('#studio-pane-editor .ProseMirror > .cs-slide').nth(1).locator('td', { hasText: 'a' }).first();
	await caretAtEnd(cell);
	await page.keyboard.type('b');
	await expect.poll(() => saved(page)).toBe(DECK.replace('* second point', '* second points').replace('| a    | 1     |', '| ab | 1 |'));
});

// COMPOSE PAINTS A PILL AS THE SLIDE DOES, even when the slide colors it from its context and not from the pill. A kpi row
// sets its status pill's fill, edge and ink on the ROW (`section.kpi … > li { --lat-pill-bg: … }`, kpi.styles.css), so a
// pill sheet that copies only `.lat-pill` rules drew every kpi pill as an outline on `--bg` while the slide filled it
// (owner, 2026-12-19: "pill colors in compose are unstyled now"). The oracle is the live preview: each Compose pill's
// computed fill, border and ink equal the slide's, pill for pill. `attention` makes the first row warn and the rest pass,
// so the fills must also differ from each other: one recipe for every pill would fail here.
const KPI_DECK = [
	'---',
	'theme: ardesia',
	'---',
	'',
	'<!-- @meta{kpi, class=attention} -->',
	'',
	'## Revenue ahead. Churn is the number to watch.',
	'',
	'1. 2.4%',
	'   - Quarterly logo churn',
	'   - target under 2.0% `{At risk}`',
	'2. $11.7M',
	'   - Revenue',
	'   - plan $11.1M `{On plan}`',
	'',
].join('\n');

type Paint = { label: string; bg: string; edge: string; ink: string };

for (const mode of ['light', 'dark'] as const) {
	test(`@crosswidth @webkit-phone a kpi status pill in Compose wears the slide's fill — ${mode}`, async ({ page }) => {
		await page.emulateMedia({ colorScheme: mode });
		await page.addInitScript((deck) => localStorage.setItem('lattice-studio-src-welcome', JSON.stringify(deck)), KPI_DECK.replace('theme: ardesia', `theme: ardesia\ncolor-mode: ${mode}`));
		await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
		await waitForStudioPaint(page);
		if (isPhone(page)) await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
		const slidePills = page.frameLocator('#studio-pane-preview iframe.live').locator('section.kpi .lat-pill[data-shape]');
		await expect(slidePills).toHaveCount(2, { timeout: 30_000 });
		const paint = (els: Element[]): Paint[] =>
			els.map((el) => {
				const s = getComputedStyle(el);
				return { label: (el.textContent ?? '').trim(), bg: s.backgroundColor, edge: s.borderTopColor, ink: s.color };
			});
		const slide = await slidePills.evaluateAll(paint);
		expect(slide.map((p) => p.label)).toEqual(['At risk', 'On plan']);
		expect(slide[0].bg, 'the slide itself fills warn and pass differently, or this test has no signal').not.toBe(slide[1].bg);
		const composePills = page.locator('#studio-pane-editor .ProseMirror .lat-pill[data-shape]');
		await expect(composePills).toHaveCount(2);
		// The context colors arrive once the preview has painted the slide: poll for the match, never sleep (#32).
		await expect.poll(() => composePills.evaluateAll(paint), { timeout: 15_000 }).toEqual(slide);
		// TYPING KEEPS THE FILL. Words change the slide's text, not its shape, so no keystroke may drop the color the
		// preview gave the pill. The first cut keyed the color on the whole text, and every key flashed the pill to an
		// outline for 150 ms to 1.6 s (the checker, 2026-12-19). Read straight after each key: no wait, nothing to settle.
		await caretAtEnd(page.locator('#studio-pane-editor .ProseMirror h2').first());
		for (const ch of ' now') {
			await page.keyboard.type(ch);
			expect((await composePills.evaluateAll(paint))[0].bg, `the pill keeps its fill after typing "${ch}"`).toBe(slide[0].bg);
		}
	});
}

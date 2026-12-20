import { expect, type Locator, type Page, test } from '@playwright/test';
import { editorFocusSettled, isPhone, persistedSource, setEditorContent, waitForStudioPaint } from './studio-fixture';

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
		// outline for 150 ms to 1.6 s (the checker, 2026-12-19). The page logs the pill's fill on EVERY animation frame
		// while the keys go in and for ten frames after, so a flash of one frame fails here.
		await caretAtEnd(page.locator('#studio-pane-editor .ProseMirror h2').first());
		await page.evaluate(() => {
			const w = window as unknown as { __pillLog: string[]; __pillStop: boolean };
			w.__pillLog = [];
			w.__pillStop = false;
			const tick = () => {
				const el = document.querySelector('#studio-pane-editor .ProseMirror .lat-pill[data-shape]');
				if (el) w.__pillLog.push(getComputedStyle(el).backgroundColor);
				if (!w.__pillStop) requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
		});
		await page.keyboard.type(' now');
		const log = await page.evaluate(
			() =>
				new Promise<string[]>((done) => {
					const w = window as unknown as { __pillLog: string[]; __pillStop: boolean };
					let n = 10;
					const wait = () => {
						if (--n > 0) requestAnimationFrame(wait);
						else {
							w.__pillStop = true;
							done(w.__pillLog);
						}
					};
					requestAnimationFrame(wait);
				}),
		);
		await expect(page.locator('#studio-pane-editor .ProseMirror h2').first()).toContainText('now');
		expect(log.length, 'the log saw the frames').toBeGreaterThan(5);
		expect([...new Set(log)], 'the pill held its fill on every frame').toEqual([slide[0].bg]);
	});
}

// A SLIDE THE PREVIEW HAS NOT SHOWN YET never looks worse than the old solid chip. Compose learns a kpi pill's color
// from the preview, which draws the slide the Studio is on; until then the pill wears a neutral filled chip in the
// deck's tokens, never an empty outline (command center for the owner, 2026-12-19: "a fresh open must not look worse
// than before #3893"). Moving to the slide renders it, and the pill takes the slide's own color.
const TWO_SLIDES = ['---', 'theme: ardesia', '---', '', '<!-- @meta{content} -->', '', '## Where we are', '', 'One quarter in.', '', '---', '', ...KPI_DECK.split('\n').slice(4)].join('\n');

test('@crosswidth @webkit-phone a kpi pill on a slide not yet shown wears a filled chip, then the slide\'s color', async ({ page }) => {
	await page.addInitScript((deck) => localStorage.setItem('lattice-studio-src-welcome', JSON.stringify(deck)), TWO_SLIDES);
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
	if (isPhone(page)) await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
	const kpiSlide = page.locator('#studio-pane-editor .ProseMirror > .cs-slide').nth(1);
	const pills = kpiSlide.locator('.lat-pill[data-shape]');
	await expect(pills).toHaveCount(2, { timeout: 30_000 });
	// Pending: marked, and filled with something other than the slide ground an outline pill shows.
	await expect(pills.first()).toHaveAttribute('data-cs-pending', '', { timeout: 15_000 });
	const pending = await pills.evaluateAll((els) =>
		els.map((el) => {
			const probe = document.createElement('span');
			probe.style.background = 'var(--bg)';
			el.parentElement?.append(probe);
			const ground = getComputedStyle(probe).backgroundColor;
			probe.remove();
			return { bg: getComputedStyle(el).backgroundColor, ground };
		}),
	);
	for (const p of pending) {
		expect(p.bg, 'a pending pill is filled').not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
		expect(p.bg, 'a pending pill is not an outline on the slide ground').not.toBe(p.ground);
	}
	// Go to the slide: the preview draws it, and the pill takes its color.
	await caretAtEnd(kpiSlide.locator('h2').first());
	const slidePills = page.frameLocator('#studio-pane-preview iframe.live').locator('section.kpi .lat-pill[data-shape]');
	await expect(slidePills).toHaveCount(2, { timeout: 30_000 });
	const slide = await slidePills.evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
	await expect.poll(() => pills.evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor)), { timeout: 15_000 }).toEqual(slide);
	await expect(pills.first()).not.toHaveAttribute('data-cs-pending');
});

// A KPI PILL THE SLIDE GIVES NO COLOR leaves the pending chip once the slide is seen. A pill in a kpi heading sits outside
// the rows the layout colors, so the slide draws it as the pill sheet does: an outline. Compose forgot a read that carried
// no color, and kept such a pill a gray chip for good (the card grader, 2026-12-19).
const HEADING_PILL = ['---', 'theme: ardesia', '---', '', '<!-- @meta{content} -->', '', '## Where we are', '', 'One quarter in.', '', '---', '', '<!-- @meta{kpi} -->', '', '## Revenue ahead `{Draft}`', '', '1. 2.4%', '   - Quarterly logo churn', '2. $11.7M', '   - Revenue', ''].join('\n');

test('@crosswidth @webkit-phone a kpi pill the slide gives no color looks as on the slide once the slide is seen', async ({ page }) => {
	await page.addInitScript((deck) => localStorage.setItem('lattice-studio-src-welcome', JSON.stringify(deck)), HEADING_PILL);
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
	if (isPhone(page)) await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
	const kpiSlide = page.locator('#studio-pane-editor .ProseMirror > .cs-slide').nth(1);
	const pill = kpiSlide.locator('.lat-pill[data-shape]').first();
	await expect(pill).toHaveAttribute('data-cs-pending', '', { timeout: 30_000 });
	await caretAtEnd(kpiSlide.locator('h2').first());
	const slidePill = page.frameLocator('#studio-pane-preview iframe.live').locator('section.kpi .lat-pill[data-shape]').first();
	await expect(slidePill).toHaveText('Draft', { timeout: 30_000 });
	const slide = await slidePill.evaluate((el) => getComputedStyle(el).backgroundColor);
	await expect(pill).not.toHaveAttribute('data-cs-pending', { timeout: 15_000 });
	expect(await pill.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(slide);
});

/** Every frame for 2.5 s (past the 2 s of re-reads a move starts): Compose's Watch pill is the pending chip, never a color. */
async function expectWatchPendingEveryFrame(page: Page, label = 'Watch'): Promise<void> {
	const log = await page.evaluate(
		(name) =>
			new Promise<string[]>((done) => {
				const out: string[] = [];
				const t0 = performance.now();
				const tick = () => {
					const el = Array.from(document.querySelectorAll('#studio-pane-editor .ProseMirror .lat-pill[data-shape]')).find((p) => p.textContent?.trim() === name);
					out.push(el ? (el.hasAttribute('data-cs-pending') ? 'pending' : getComputedStyle(el).backgroundColor) : 'gone');
					if (performance.now() - t0 < 2500) requestAnimationFrame(tick);
					else done(out);
				};
				requestAnimationFrame(tick);
			}),
		label,
	);
	expect(log.length, 'the log saw the frames').toBeGreaterThan(20);
	expect([...new Set(log)], `${label} waited as the chip on every frame`).toEqual(['pending']);
}

/** Show the preview: it draws the edit, and Compose's Watch takes the slide's color (warn, not the old neutral). */
async function expectWatchTakesSlideColor(page: Page, watch: Locator, neutral: string, label = 'Watch'): Promise<void> {
	const frame = page.frameLocator('#studio-pane-preview iframe.live');
	await page.getByRole('button', { name: /^Preview/ }).first().click();
	const truth = frame.locator('section.kpi .lat-pill[data-shape]', { hasText: label });
	await expect.poll(() => truth.evaluate((el) => getComputedStyle(el).backgroundColor), { timeout: 15_000 }).not.toBe(neutral);
	const slideBg = await truth.evaluate((el) => getComputedStyle(el).backgroundColor);
	await expect.poll(() => watch.evaluate((el) => getComputedStyle(el).backgroundColor), { timeout: 15_000 }).toBe(slideBg);
}

// A HIDDEN PREVIEW NEVER PAINTS AN EDITED SLIDE. On a phone, Compose hides the preview, and the preview follows slide moves
// but not edits. An Enter between two pills in a kpi row moves the second pill into its own item, which the slide colors
// warn, while the labels, the heading and the rows stay as they were: the claim-5 review (2026-12-19) saw the frozen
// preview's old neutral color stored for it. A read now counts only when the preview drew after the last edit, so the
// moved pill waits as the neutral chip, on every frame, until the preview is shown; then it takes the slide's color.
const SPLIT = ['---', 'theme: ardesia', '---', '', '<!-- @meta{kpi, class=attention} -->', '', '## Revenue ahead. Churn is the number to watch.', '', '1. 2.4%', '   - Quarterly logo churn `{At risk}` `{Watch}`', '2. $11.7M', '   - Revenue', '   - plan $11.1M `{On plan}`', ''].join('\n');

/** Open the SPLIT deck and wait for the preview to draw it; returns Watch's color on the slide (neutral: row 1's second pill). */
async function openSplitDeck(page: Page): Promise<string> {
	await page.addInitScript((deck) => localStorage.setItem('lattice-studio-src-welcome', JSON.stringify(deck)), SPLIT);
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
	const frame = page.frameLocator('#studio-pane-preview iframe.live');
	await expect(frame.locator('section.kpi .lat-pill[data-shape]')).toHaveCount(3, { timeout: 30_000 });
	return frame.locator('section.kpi .lat-pill[data-shape]', { hasText: 'Watch' }).evaluate((el) => getComputedStyle(el).backgroundColor);
}

// On the mobile project (Chromium at phone size), not webkit-phone: with an iPhone user agent ProseMirror lets the browser
// handle Enter and reconciles it later, and under load Playwright's synthetic Enter then left the item unsplit (the saved
// deck unchanged, 6 in 12 at --workers=4). That is the harness's key path, not this check; the gate under test is shared.
test('@crosswidth an edit a hidden preview has not drawn never takes the old row\'s color', async ({ page, browserName }) => {
	test.skip(!isPhone(page) || browserName === 'webkit', 'a phone layout hides the preview behind Compose; webkit: see above');
	const neutral = await openSplitDeck(page);
	await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
	const slide = page.locator('#studio-pane-editor .ProseMirror > .cs-slide').first();
	const watch = slide.locator('.lat-pill[data-shape]', { hasText: 'Watch' }).first();
	// The preview has drawn this slide: Watch, the row's second pill, is neutral on the slide and in Compose.
	await expect.poll(() => watch.evaluate((el) => getComputedStyle(el).backgroundColor), { timeout: 15_000 }).toBe(neutral);
	// Enter just before Watch: it moves into its own item. ProseMirror rewrites the selection for 200 ms after the editor
	// gains focus, so a caret placed inside that window can be undone and the Enter lands elsewhere (1 in 5 on
	// webkit-phone): wait the window out, then place the caret; the saved deck below says whether the Enter split the item.
	await slide.locator('li li p').first().click();
	await editorFocusSettled(page);
	await watch.evaluate((pill) => {
		const host = pill.closest('[contenteditable="false"]') ?? pill;
		const r = document.createRange();
		r.setStartBefore(host);
		r.collapse(true);
		getSelection()?.removeAllRanges();
		getSelection()?.addRange(r);
	});
	await page.keyboard.press('Enter');
	await expect.poll(() => persistedSource(page)).toContain('\\n   - `{Watch}`');
	// Every frame for 2.5 s (past the 2 s of re-reads a move starts): Watch is the pending chip, never a color.
	await expectWatchPendingEveryFrame(page);
	// Show the preview: it draws the edit, and Watch takes the slide's color (warn, as row 1's own first pill).
	await expectWatchTakesSlideColor(page, watch, neutral);
});

// …NOR A SLIDE EDITED IN SOURCE. Compose mounts when the author switches to it, over whatever the hidden preview last drew,
// and an edit made in Source while the preview was hidden never passed through Compose's edit count. The same split,
// typed in Source, must still wait as the chip in Compose until the preview draws it (the claim-5 review, 2026-12-20).
test('@crosswidth a slide edited in Source while the preview is hidden never takes the old row\'s color in Compose', async ({ page, browserName }) => {
	test.skip(!isPhone(page) || browserName === 'webkit', 'a phone layout hides the preview behind the editor; webkit: see above');
	const neutral = await openSplitDeck(page);
	await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
	await expect(page.getByLabel('Deck source')).toBeVisible();
	const split = SPLIT.replace(' `{At risk}` `{Watch}`', ' `{At risk}`\n   - `{Watch}`');
	await setEditorContent(page, split);
	await expect.poll(() => persistedSource(page)).toContain('\\n   - `{Watch}`');
	await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
	const slide = page.locator('#studio-pane-editor .ProseMirror > .cs-slide').first();
	const watch = slide.locator('.lat-pill[data-shape]', { hasText: 'Watch' }).first();
	await expect(watch).toBeVisible();
	// Every frame for 2.5 s from the mount: Watch is the pending chip, never the frozen frame's neutral color.
	await expectWatchPendingEveryFrame(page);
	await expectWatchTakesSlideColor(page, watch, neutral);
});

// …NOR A MODIFIER REMOVED IN SOURCE. `attention` makes row 1 warn; without it every row passes, while the pills' rows and
// their text stay as they were. A frame drawn before the removal must not hand At risk its old warn color: the frame's
// class set must be the slide's, not merely include it (the checker, 2026-12-20, reproduced the subset hole).
test('@crosswidth a modifier removed in Source while the preview is hidden never leaves the old row color in Compose', async ({ page, browserName }) => {
	test.skip(!isPhone(page) || browserName === 'webkit', 'a phone layout hides the preview behind the editor; webkit: see above');
	await openSplitDeck(page);
	const warn = await page.frameLocator('#studio-pane-preview iframe.live').locator('section.kpi .lat-pill[data-shape]', { hasText: 'At risk' }).evaluate((el) => getComputedStyle(el).backgroundColor);
	await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
	await expect(page.getByLabel('Deck source')).toBeVisible();
	await setEditorContent(page, SPLIT.replace('<!-- @meta{kpi, class=attention} -->', '<!-- @meta{kpi} -->'));
	await expect.poll(() => persistedSource(page)).toContain('@meta{kpi} -->');
	await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
	const atRisk = page.locator('#studio-pane-editor .ProseMirror > .cs-slide').first().locator('.lat-pill[data-shape]', { hasText: 'At risk' }).first();
	await expect(atRisk).toBeVisible();
	await expectWatchPendingEveryFrame(page, 'At risk');
	await expectWatchTakesSlideColor(page, atRisk, warn, 'At risk');
});

// …NOR A THEME LINE REMOVED IN SOURCE. Without `theme:` the deck draws in the Studio's palette, so every pill's colors
// change while the rows, their text and the classes stay as they were. The frame a hidden preview kept is the old theme's:
// it must not be read (the checker, 2026-12-20, round 2).
test('@crosswidth a theme line removed in Source while the preview is hidden never leaves the old theme\'s color in Compose', async ({ page, browserName }) => {
	test.skip(!isPhone(page) || browserName === 'webkit', 'a phone layout hides the preview behind the editor; webkit: see above');
	await openSplitDeck(page);
	const old = await page.frameLocator('#studio-pane-preview iframe.live').locator('section.kpi .lat-pill[data-shape]', { hasText: 'At risk' }).evaluate((el) => getComputedStyle(el).backgroundColor);
	await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
	await expect(page.getByLabel('Deck source')).toBeVisible();
	await setEditorContent(page, SPLIT.replace('---\ntheme: ardesia\n---\n\n', ''));
	await expect.poll(() => persistedSource(page)).not.toContain('theme: ardesia');
	await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
	const atRisk = page.locator('#studio-pane-editor .ProseMirror > .cs-slide').first().locator('.lat-pill[data-shape]', { hasText: 'At risk' }).first();
	await expect(atRisk).toBeVisible();
	await expectWatchPendingEveryFrame(page, 'At risk');
	await expectWatchTakesSlideColor(page, atRisk, old, 'At risk');
});

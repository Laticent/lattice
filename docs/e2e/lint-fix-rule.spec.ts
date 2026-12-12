import { expect, gotoStudio, persistedSource, setEditorContent, test } from './studio-fixture';

// A lint card's two buttons (editor-diagnostics.js `findingsToDiagnostics`): "Quick fix" fixes the one finding, and
// "Fix all N in this deck" fixes every finding of that rule as ONE undoable edit (lint-core `fixAllDetailed` with
// `only`). The deck is the owner's case (2026-12-07): old `<!-- say: … -->` comments, `note-key-retired`, which had a
// fix only in `lattice migrate notes`. A plain comment the author keeps must survive both buttons.

const LONG = 'This is the pattern side of my taste: the shapes I keep coming back to, slide after slide, year after year';
const DECK = [
	'# One',
	'',
	`<!-- say: ${LONG} -->`,
	'',
	'<!-- a plain comment I keep -->',
	'',
	'---',
	'',
	'# Two',
	'',
	'<!-- say: Second line. -->',
	'',
	'---',
	'',
	'# Three',
	'',
	'<!-- say: Third line. -->',
	'',
].join('\n');

/** The width at which `useBreakpoint` flips the Studio to a single swappable pane (editor-lint.spec.ts). */
const SINGLE_PANE_MAX_WIDTH = 699;

async function storedDeck(page: import('@playwright/test').Page): Promise<string> {
	const raw = await persistedSource(page);
	return raw.startsWith('"') ? JSON.parse(raw) : raw;
}

const errorOn = (page: import('@playwright/test').Page, needle: string) => page.locator('.cm-lintRange-error').filter({ hasText: needle }).first();

test.beforeEach(async ({ page }) => {
	await gotoStudio(page);
	const width = page.viewportSize()?.width;
	if (width !== undefined && width <= SINGLE_PANE_MAX_WIDTH) {
		await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
		await expect(page.getByLabel('Deck source')).toBeVisible();
	}
});

test('@crosswidth @webkit-phone a lint card fixes one old say: comment, or all of them in one undo step', async ({ page }, testInfo) => {
	await setEditorContent(page, DECK);
	const mac = await page.evaluate(() => /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent));
	const undo = mac ? 'Meta+z' : 'Control+z';
	const shot = async (name: string) => {
		const path = testInfo.outputPath(name);
		await page.screenshot({ path });
		await testInfo.attach(name, { path, contentType: 'image/png' });
	};

	// The card: the message, and both buttons. Hover once the lint pass has marked all three lines.
	await expect(page.locator('.cm-lint-marker-error')).toHaveCount(3);
	await errorOn(page, 'say: Second line.').hover();
	const card = page.locator('.cm-tooltip-lint');
	// The message's backticked span draws as code, not as raw backticks (editor-diagnostics.js `messageNode`).
	await expect(card.locator('.cm-diagnosticText')).toHaveText('say: was removed, so Lattice ignores this comment.');
	await expect(card.locator('.cm-diagnosticText code')).toHaveText('say:');
	await expect(card.getByRole('button', { name: 'Quick fix' })).toBeVisible();
	await expect(card.getByRole('button', { name: 'Fix all 3 in this deck' })).toBeVisible();
	await shot('card-before.png');

	// Quick fix: this comment only.
	await card.getByRole('button', { name: 'Quick fix' }).click();
	await expect.poll(() => storedDeck(page)).toContain('<!-- @say{Second line.} -->');
	let src = await storedDeck(page);
	expect(src).toContain(`<!-- say: ${LONG} -->`);
	expect(src).toContain('<!-- say: Third line. -->');
	// …and it is one undo step.
	await page.keyboard.press(undo);
	await expect.poll(() => storedDeck(page)).toBe(DECK);

	// Fix all 3 in this deck: every say: comment, the long one included; the plain comment stays. The undo is written at
	// once and the lint pass after it lands later: wait for its three gutter markers (one per line), or the card is the one built for the
	// two left after the Quick fix ("Fix all 2", measured on webkit-phone; HARD RULE #32).
	await expect(page.locator('.cm-lint-marker-error')).toHaveCount(3);
	await errorOn(page, 'say: Third line.').hover();
	await page.locator('.cm-tooltip-lint').getByRole('button', { name: 'Fix all 3 in this deck' }).click();
	await expect.poll(() => storedDeck(page)).toContain('<!-- @say{Third line.} -->');
	src = await storedDeck(page);
	expect(src).toBe(DECK.replace(`<!-- say: ${LONG} -->`, `<!-- @say{${LONG}} -->`).replace('<!-- say: Second line. -->', '<!-- @say{Second line.} -->').replace('<!-- say: Third line. -->', '<!-- @say{Third line.} -->'));
	await expect(page.locator('.cm-lintRange-error')).toHaveCount(0);
	await page.mouse.move(0, 0);
	await shot('deck-after-fix-all.png');

	// One undo takes back the whole Fix all.
	await page.keyboard.press(undo);
	await expect.poll(() => storedDeck(page)).toBe(DECK);
});

// FIX BUTTONS FIRE ONCE (docs/src/lib/fire-once.js). The owner, 2026-12-12: "we should absolutely not allow double
// tap/click … the button needs to be disabled after touch or click … this type of guard needs to be global". The editor's
// lint Quick fix for a retired note key is a whole-deck fix: it loads the fix driver first, so its tooltip stays open with
// the button on screen while the fix is on its way. That is the window a second press used to land in. The button must be
// disabled from the first press, before the fix lands, and the double press must fix the deck once.
//
// "Disabled before the fix landed" is read by an observer in the page, not by polling: it records the attribute the
// moment it is set, with whether the deck still held the retired key then (HARD RULE #32: a signal, not a moment).

const ONE_NOTE = '---\ntitle: Notes\n---\n\n# One\n\n<!-- say: first -->\n';

for (const [label, w, h, touch] of [
	['by mouse at 1440', 1440, 900, false],
	['by touch at 390 @webkit-phone', 390, 844, true],
] as const) {
	test(`a lint Quick fix is disabled from its first press, and a double press fixes once, ${label}`, async ({ page }) => {
		test.setTimeout(90_000);
		// Load the deck where the source editor is on screen (a phone hides it), then take the width under test.
		await page.setViewportSize({ width: 1440, height: 900 });
		await gotoStudio(page);
		await setEditorContent(page, ONE_NOTE);
		await expect.poll(() => persistedSource(page)).toContain('say: first');
		await page.setViewportSize({ width: w, height: h });
		if (touch) await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
		await page.evaluate(() => {
			const win = window as unknown as { __spent: boolean };
			win.__spent = false;
			new MutationObserver((records) => {
				for (const r of records) {
					const b = r.target as HTMLButtonElement;
					if (!b.matches('.cm-diagnosticAction') || !b.disabled) continue;
					if (document.querySelector('.cm-content')?.textContent?.includes('say:')) win.__spent = true;
				}
			}).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['disabled'] });
		});
		const mark = page.locator('.cm-lintRange').first();
		await expect(mark).toBeVisible({ timeout: 30_000 });
		if (touch) await mark.tap();
		else await mark.hover();
		const fix = page.locator('.cm-tooltip-lint .cm-diagnosticAction', { hasText: 'Quick fix' }).first();
		await expect(fix).toBeVisible({ timeout: 20_000 });
		// Two presses at the button's place, by the raw device: a locator would wait for the button to be enabled again,
		// which is exactly what the fix stops.
		const b = (await fix.boundingBox())!;
		const x = b.x + b.width / 2;
		const y = b.y + b.height / 2;
		if (touch) {
			await page.touchscreen.tap(x, y);
			await page.touchscreen.tap(x, y);
		} else {
			await page.mouse.dblclick(x, y);
		}
		await expect.poll(() => persistedSource(page), { timeout: 30_000 }).not.toContain('say:');
		expect(await page.evaluate(() => (window as unknown as { __spent: boolean }).__spent), 'the Quick fix stayed pressable after its first press, until the fix landed').toBe(true);
		const src = await persistedSource(page);
		expect(src.split('first').length - 1, 'the note appears once').toBe(1);
	});
}

// The toolbar's "Fix all issues" stays on screen while its run loads and works, so it is the fix button a second press
// can reach longest: disabled from the first press until the run ends (it comes back then: `rearm="settled"`), and the
// double press fixes the deck once. Its own `disabled` also turns on when nothing is left to fix, so only "disabled while
// the retired keys were still there" proves the guard. Touch runs at an iPad Pro's landscape width: narrower, the button
// moves into More.
const THREE_NOTES = '---\ntitle: Notes\n---\n\n# One\n\n<!-- say: first -->\n\n---\n\n# Two\n\n<!-- say: second -->\n\n---\n\n# Three\n\n<!-- say: third -->\n';

for (const [label, w, h, touch] of [
	['by mouse at 1440', 1440, 900, false],
	['by touch at 1366 @webkit-phone', 1366, 1024, true],
] as const) {
	test(`Fix all issues is disabled from its first press, and a double press fixes once, ${label}`, async ({ page }) => {
		test.setTimeout(90_000);
		await page.setViewportSize({ width: 1440, height: 900 });
		await gotoStudio(page);
		await setEditorContent(page, THREE_NOTES);
		await expect.poll(() => persistedSource(page)).toContain('say: third');
		await page.setViewportSize({ width: w, height: h });
		const fixAll = page.getByRole('button', { name: 'Fix all issues', exact: true }).filter({ visible: true }).first();
		await expect(fixAll).toBeEnabled({ timeout: 30_000 });
		await fixAll.evaluate((b) => {
			const win = window as unknown as { __spent: boolean };
			win.__spent = false;
			new MutationObserver(() => {
				const unfixed = document.querySelector('.cm-content')?.textContent?.includes('say:');
				if ((b as HTMLButtonElement).disabled && unfixed) win.__spent = true;
			}).observe(b, { attributes: true, attributeFilter: ['disabled'] });
		});
		await fixAll.scrollIntoViewIfNeeded();
		const b = (await fixAll.boundingBox())!;
		const x = b.x + b.width / 2;
		const y = b.y + b.height / 2;
		if (touch) {
			await page.touchscreen.tap(x, y);
			await page.touchscreen.tap(x, y);
		} else {
			await page.mouse.dblclick(x, y);
		}
		await expect.poll(() => persistedSource(page), { timeout: 30_000 }).not.toContain('say:');
		expect(await page.evaluate(() => (window as unknown as { __spent: boolean }).__spent), 'Fix all issues stayed pressable after its first press, until the fixes landed').toBe(true);
		const src = await persistedSource(page);
		for (const word of ['first', 'second', 'third']) expect(src.split(word).length - 1, `"${word}" appears once`).toBe(1);
	});
}

import { openDeckInCompose, savedDeck } from './compose-insert';
import { expect, test } from './studio-fixture';

// THE NOTES ROW (owner, 2026-12-07: "the say, handout, alt, note pill should always be present at the bottom and one click away so a
// user can edit or create them easily"). Every slide Compose can write ends in "+ say", "+ handout", "+ alt" and "+ note" for each
// note it lacks, after the note chips it has. One click writes that note at the slide's end and puts the caret in its field; a note
// the row made and the author left empty is taken back, so a stray tap writes nothing.

const DECK = '## One\n\nBody one.\n\n<!-- @note{old note} -->\n\n---\n\n## Two\n\n- alpha\n- beta\n';
const slide = (page: import('@playwright/test').Page, i: number) => page.locator('#studio-pane-editor .cs-slide').nth(i);
/** The adders' words, drawn from their `data-label` (they are not the slide's text). */
const adders = (page: import('@playwright/test').Page, i: number) => () => slide(page, i).locator('.cs-notes-add-btn').evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.label));

test('@crosswidth @webkit-phone @gecko @webkit-tablet every slide offers the notes it lacks, and one click writes one', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	// Slide one has a note, so it offers the other three; slide two offers all four, in one order.
	await expect.poll(adders(page, 0)).toEqual(['+ say', '+ handout', '+ alt']);
	await expect.poll(adders(page, 1)).toEqual(['+ say', '+ handout', '+ alt', '+ note']);

	await slide(page, 1).getByRole('button', { name: 'Add a say note' }).click();
	const field = page.getByRole('textbox', { name: 'say text' });
	await expect(field).toBeFocused();
	await field.pressSequentially('Walk them through it.');
	await slide(page, 1).locator('li').first().click();
	await expect.poll(() => savedDeck(page)).toBe(`${DECK}\n<!-- @say{Walk them through it.} -->\n`);
	// The row is chrome, not the slide's words: the slide's text holds none of it.
	expect(await slide(page, 1).locator('.cs-slide-content').innerText()).not.toContain('+ ');
	// The new note is a chip now, and its adder is gone.
	await expect.poll(adders(page, 1)).toEqual(['+ handout', '+ alt', '+ note']);
	await expect(slide(page, 1).locator('.cs-comment', { hasText: 'say' })).toHaveCount(1);
});

test('@crosswidth @webkit-phone @gecko @webkit-tablet a note the row made and the author left empty is taken back', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	await slide(page, 1).getByRole('button', { name: 'Add an alt note' }).click();
	await expect(page.getByRole('textbox', { name: 'alt text' })).toBeFocused();
	await slide(page, 0).locator('p').first().click();
	await expect(slide(page, 1).locator('.cs-comment')).toHaveCount(0);
	await expect(slide(page, 1).locator('.cs-notes-add-btn')).toHaveCount(4);
	// The save that removes it follows the one that wrote it, so wait for the deck to read as before.
	await expect.poll(() => savedDeck(page)).toBe(DECK);
});

// SAVE AND CANCEL (owner, 2026-12-07: the panel's "Remove" alone was unfamiliar; it should have Save and Cancel). Save writes and closes, Cancel
// puts the words back and closes, and Cancel on a note the row just made takes it back.
test('@crosswidth @webkit-phone @gecko @webkit-tablet Save writes and closes, Cancel puts the words back and closes', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	await page.locator('#studio-pane-editor .cs-comment', { hasText: 'note' }).first().click();
	const field = page.getByRole('textbox', { name: 'note text' });
	await field.click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('saved words');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(field).toHaveCount(0);
	await expect.poll(() => savedDeck(page)).toBe(DECK.replace('old note', 'saved words'));

	await page.locator('#studio-pane-editor .cs-comment', { hasText: 'note' }).first().click();
	await field.click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type('words I do not want');
	await page.getByRole('button', { name: 'Cancel' }).click();
	await expect(field).toHaveCount(0);
	await expect.poll(() => savedDeck(page)).toBe(DECK.replace('old note', 'saved words'));
});

test('@crosswidth @webkit-phone @gecko @webkit-tablet Cancel on a note the row just made takes it back', async ({ page }) => {
	await openDeckInCompose(page, DECK);
	await slide(page, 1).getByRole('button', { name: 'Add a handout note' }).click();
	await page.keyboard.type('half a thought');
	await page.getByRole('button', { name: 'Cancel' }).click();
	await expect(slide(page, 1).locator('.cs-comment')).toHaveCount(0);
	await expect.poll(() => savedDeck(page)).toBe(DECK);
});

// NO ZOOM ON A PHONE. iOS Safari zooms the whole page when a focused text field computes under 16px, and the note field was 11.5px:
// a tap on + SAY (or any aside pill) zoomed the iPhone (owner, 2026-12-08). The landing sheet's coarse-pointer net raises every
// field to 16px, but `.cs-host .cs-comment-body` out-specified it. Each kind's field, focused, reads at least 16px.
for (const [name, kind] of [['Add a say note', 'say'], ['Add a handout note', 'handout'], ['Add an alt note', 'alt'], ['Add a speaker note', 'note']] as const)
	test(`@webkit-phone the ${kind} note's field is at least 16px on a phone, so iOS does not zoom`, async ({ page }) => {
		await openDeckInCompose(page, '## One\n\nBody one.\n');
		await slide(page, 0).getByRole('button', { name }).click();
		const field = page.locator('.cs-host .cs-comment-field');
		await expect(field).toBeFocused();
		const px = await field.evaluate((f) => Number.parseFloat(getComputedStyle(f).fontSize));
		expect(px, 'the focused note field computes at least 16px').toBeGreaterThanOrEqual(16);
	});

// THE TAP THAT OPENS A NOTE FOCUSES IT. iOS raises its keyboard only for a focus inside the user's own gesture; a focus a frame later
// left the field unfocused on an iPhone and asked for a second tap (owner, 2026-12-08). The field is focused before the click returns,
// with the caret at the end of the note's words, for a new note and for one already on the slide.
test('@webkit-phone @crosswidth an adder focuses the new note inside its own click', async ({ page }) => {
	await openDeckInCompose(page, '## One\n\nBody one.\n');
	const inClick = await slide(page, 0)
		.getByRole('button', { name: 'Add a say note' })
		.evaluate((b) => {
			(b as HTMLElement).click();
			return document.activeElement?.classList.contains('cs-comment-field') ?? false;
		});
	expect(inClick, 'the field has focus when the click returns').toBe(true);
});

test('@webkit-phone a tap on a note already on the slide opens it ready to type, the caret at its end', async ({ page }) => {
	await openDeckInCompose(page, '## One\n\nBody one.\n\n<!-- @say{Welcome, everyone} -->\n');
	const chip = slide(page, 0).locator('.cs-comment').first();
	await chip.tap();
	const field = page.locator('.cs-host .cs-comment-field');
	await expect(field).toBeFocused();
	const at = await field.evaluate((f) => {
		const t = f as HTMLTextAreaElement;
		return { start: t.selectionStart, end: t.selectionEnd, len: t.value.length };
	});
	expect(at.start, 'the caret is at the end of the words').toBe(at.len);
	expect(at.end).toBe(at.len);
});

// NO SELECT-ALL. On an iPhone the note came up with its words all selected: the system applied its own selection after the tap, over
// the caret the opening set (owner, 2026-12-08). The opening holds its caret while the tap settles: a select-all that lands just after
// collapses back to the end of the words, or to the start of an empty note. The author's own selection, after they touch the field,
// is theirs.
for (const [what, deck, open, caret] of [
	['a note with words', '## One\n\nBody one.\n\n<!-- @say{Welcome, everyone} -->\n', 'chip', 'end'],
	['an empty new note', '## One\n\nBody one.\n', 'Add a handout note', 'start'],
] as const)
	test(`@crosswidth @webkit-phone opening ${what} puts the caret at its ${caret}, not a select-all`, async ({ page }) => {
		await openDeckInCompose(page, deck);
		const s0 = slide(page, 0);
		await (open === 'chip' ? s0.locator('.cs-comment').first() : s0.getByRole('button', { name: open })).click();
		const field = page.locator('.cs-host .cs-comment-field');
		await expect(field).toBeFocused();
		// What the system does on an iPhone after the tap: it selects the field's words.
		await field.evaluate((f) => (f as HTMLTextAreaElement).select());
		const want = caret === 'end' ? 'Welcome, everyone'.length : 0;
		await expect
			.poll(() => field.evaluate((f) => [(f as HTMLTextAreaElement).selectionStart, (f as HTMLTextAreaElement).selectionEnd]))
			.toEqual([want, want]);
		// The author's own selection stands: a touch in the field ends the hold.
		if (caret === 'end') {
			await field.dispatchEvent('pointerdown');
			await field.evaluate((f) => (f as HTMLTextAreaElement).select());
			await expect.poll(() => field.evaluate((f) => (f as HTMLTextAreaElement).selectionEnd - (f as HTMLTextAreaElement).selectionStart)).toBe(want);
		}
	});

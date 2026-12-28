import type { Page } from '@playwright/test';
import { addLibraryPhoto, composeDeck, insertVia, openDeckInCompose, savedDeck } from './compose-insert';
import { CHROME, expect, gotoStudio, livePreview, studioUndo, test } from './studio-fixture';

/**
 * COMPOSE — images: drawn, chosen from the Library by looking, and edited in a panel.
 *
 * A Library photo (`![alt](asset:harbor)`) used to be an `<img>` the browser could not load, so Compose showed a broken-image mark
 * where the slide shows the photo, and the only way to put a photo on a slide was to type `![](asset:` and read a completion menu.
 * Now Compose draws it from the Studio's own name-to-URL map, an Image door opens a photo picker, and a tap opens a panel
 * (docs/src/components/studio/image-node-view.ts, PhotoPicker.tsx, ImagePanel.tsx). The oracle is the PERSISTED SOURCE.
 * Design: engineering/decisions/2026-10-21-compose-point-and-click.md §6.
 */

const DECK = [
	'<!-- @meta{layout=content} -->',
	'',
	'## Photos',
	'',
	'Some words here.',
	'',
	'![A harbor at dawn](asset:harbor)',
	'',
	'![bg right:40% blur](asset:forest)',
	'',
	'![Elsewhere](https://example.com/x.png)',
].join('\n');

const panel = (page: Page) => page.locator('[data-slot="popover-content"]');
const picker = (page: Page) => page.getByRole('dialog', { name: 'Choose a photo' });

/** Fill the Library with photos (Harbor and Forest unless `photos` names fewer), then open the deck in Compose. */
async function openWithPhotos(page: Page, source: string = DECK, photos: ReadonlyArray<'harbor' | 'forest'> = ['harbor', 'forest']): Promise<void> {
	await gotoStudio(page);
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.getByRole('button', { name: CHROME.library }).click();
	await page.getByRole('tab', { name: 'Media', exact: true }).click();
	await page.getByRole('button', { name: 'Filter' }).click();
	await page.getByRole('menuitemradio', { name: 'Images' }).click();
	if (photos.includes('harbor')) await addLibraryPhoto(page, 'Harbor.png', '#1a6fb5');
	if (photos.includes('forest')) await addLibraryPhoto(page, 'Forest.png', '#2a8a4a');
	await expect(page.locator(`[data-media-card="${photos.at(-1)}"]`)).toBeVisible();
	await page.getByRole('button', { name: CHROME.library }).click();
	// On the Studio already open: a second boot here cost the placement tests their 60 s budget under parallel load.
	await composeDeck(page, source);
}

test.describe('compose images', () => {
	test('@smoke a Library photo is drawn as the picture it is, a web image is not fetched, and opening the deck writes nothing', async ({ page }) => {
		const requested: string[] = [];
		page.on('request', (r) => requested.push(r.url()));
		await openWithPhotos(page);
		const harbor = page.locator('.cs-img-btn img').first();
		await expect(harbor).toBeVisible();
		await expect.poll(() => harbor.evaluate((el: HTMLImageElement) => (el.complete ? el.naturalWidth : -1))).toBe(800);
		expect(await harbor.getAttribute('src')).toMatch(/^blob:/);
		// A picture carries a placement badge only where the slide places it. An old `![bg right]` is drawn in the text since the
		// engine break (2026-11-13), so nothing on this `content` slide is placed and no badge shows.
		await expect(page.locator('.cs-img-badge')).toHaveCount(0);
		// A web image is a stand-in that says what it is. Compose never reaches the network for it.
		await expect(page.locator('.cs-img-stand')).toContainText('Elsewhere');
		expect(requested.filter((u) => new URL(u).hostname === 'example.com')).toEqual([]);
		// Polled: the save is debounced (~400ms, `persistedSource` in studio-fixture.ts); a single read raced it on CI.
		await expect.poll(() => savedDeck(page)).toBe(DECK);
	});

	// The Studio's own sample art (an example's portraits, `team-profile`) is a picture in Compose, as in the preview: it is
	// served from the Studio's own folder, so drawing it reaches no other site (owner, 2026-11-17).
	test('@crosswidth @webkit-phone sample art is drawn as the picture, not a box that names it', async ({ page }) => {
		await gotoStudio(page);
		await openDeckInCompose(page, ['<!-- @meta{layout=content} -->', '', '## A face', '', '![](sample:portrait-ada.svg)'].join('\n'));
		const face = page.locator('.cs-img-btn img').first();
		await expect(face).toBeVisible();
		await expect.poll(() => face.evaluate((el: HTMLImageElement) => (el.complete ? el.naturalWidth : -1))).toBeGreaterThan(0);
		await expect(page.locator('.cs-img-stand')).toHaveCount(0);
	});

	// A camera photo decodes to tens of MB, and Compose shows it about 300px wide. The copy must change nothing else: the same
	// size on the page, and the author's own reference in the deck.
	test('@webkit-phone a large photo is drawn from a small copy, at the same size, and the deck keeps its reference', async ({ page }) => {
		await gotoStudio(page);
		await page.getByRole('button', { name: CHROME.library }).click();
		await page.getByRole('tab', { name: 'Media', exact: true }).click();
		await addLibraryPhoto(page, 'Harbor.png', '#1a6fb5', 3200);
		await expect(page.locator('[data-media-card="harbor"]')).toBeVisible();
		await page.keyboard.press('Escape');
		const deck = ['<!-- @meta{layout=content} -->', '', '## A large photo', '', '![A harbor at dawn](asset:harbor)'].join('\n');
		await composeDeck(page, deck);
		const photo = page.locator('.cs-img-btn img');
		const drawnFrom = () => photo.evaluate(async (el: HTMLImageElement) => (await (await fetch(el.src)).blob()).type);
		await expect.poll(drawnFrom).toBe('image/svg+xml');
		expect(await photo.evaluate((el: HTMLImageElement) => [el.naturalWidth, el.naturalHeight, el.alt])).toEqual([3200, 2400, 'A harbor at dawn']);
		const box = await photo.boundingBox();
		expect((box?.width ?? 0) / (box?.height ?? 1)).toBeCloseTo(4 / 3, 1);
		await expect.poll(() => savedDeck(page)).toBe(deck);
	});

	test('a sample name not in the folder is a stand-in that names it, not a broken image', async ({ page }) => {
		await gotoStudio(page);
		// Built, not written whole: test/unit/core/sample-images.test.js fails on any literal `sample:` name with no file.
		const typo = ['sample:', 'portrait-nobody.svg'].join('');
		await openDeckInCompose(page, ['<!-- @meta{layout=content} -->', '', '## A typo', '', `![](${typo})`].join('\n'));
		await expect(page.locator('.cs-img-stand')).toContainText('portrait-nobody.svg');
		await expect(page.locator('.cs-img-btn img')).toHaveCount(0);
	});

	test('a photo the Library does not hold is a stand-in that names it, not a broken image', async ({ page }) => {
		await openDeckInCompose(page, ['<!-- @meta{layout=content} -->', '', '## Lost', '', '![Gone](asset:never-added)'].join('\n'));
		await expect(page.locator('.cs-img-missing')).toContainText('never-added');
		await expect(page.locator('.cs-img-btn img')).toHaveCount(0);
	});

	test('@smoke a tap opens the panel, and the description is written when the author leaves the field', async ({ page }) => {
		await openWithPhotos(page);
		await page.getByRole('button', { name: 'Edit image: A harbor at dawn' }).click();
		await expect(panel(page)).toBeVisible();
		await expect(panel(page)).toContainText('Library photo: harbor');
		const alt = panel(page).getByRole('textbox', { name: 'Description' });
		await alt.fill('Boats in the harbor');
		// Nothing is written on each key.
		// Polled: the save is debounced (~400ms, `persistedSource` in studio-fixture.ts); a single read raced it on CI.
		await expect.poll(() => savedDeck(page)).toBe(DECK);
		await alt.press('Enter');
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('![A harbor at dawn](asset:harbor)', '![Boats in the harbor](asset:harbor)'));
		// The panel follows the write.
		await expect(page.getByRole('button', { name: 'Edit image: Boats in the harbor' })).toBeVisible();
	});

	test('Replace photo opens the picker, shows the photos as pictures, and a pick writes the source only', async ({ page }) => {
		await openWithPhotos(page);
		await page.getByRole('button', { name: 'Edit image: A harbor at dawn' }).click();
		await panel(page).getByRole('button', { name: 'Replace photo' }).click();
		await expect(picker(page)).toBeVisible();
		await expect(picker(page).getByRole('button', { name: 'Photo forest' }).locator('img')).toBeVisible();
		await picker(page).getByRole('textbox', { name: 'Search photos' }).fill('for');
		await expect(picker(page).getByRole('button', { name: /^Photo / })).toHaveCount(1);
		await picker(page).getByRole('button', { name: 'Photo forest' }).click();
		await expect(picker(page)).toHaveCount(0);
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('![A harbor at dawn](asset:harbor)', '![A harbor at dawn](asset:forest)'));
		// The panel stays open on the image after the picker closes.
		await expect(panel(page)).toContainText('Library photo: forest');
	});

	test('@smoke Add a photo in the picker imports through the Library flow and picks the new photo', async ({ page }) => {
		// A new author: the Library is empty, so the picker offers the upload itself.
		await openDeckInCompose(page, ['<!-- @meta{layout=content} -->', '', '## New', '', 'Words.'].join('\n'));
		await insertVia(page, 'Image');
		await expect(picker(page)).toBeVisible();
		await expect(picker(page)).toContainText('Your Library has no photos yet');
		const png = await page.evaluate(async () => {
			const c = document.createElement('canvas');
			c.width = 400;
			c.height = 300;
			(c.getContext('2d') as CanvasRenderingContext2D).fillRect(0, 0, 400, 300);
			const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b as Blob), 'image/png'));
			return Array.from(new Uint8Array(await blob.arrayBuffer()));
		});
		await picker(page).locator('input[type="file"]').setInputFiles({ name: 'Dock Crane.png', mimeType: 'image/png', buffer: Buffer.from(png) });
		// The Library's own format dialog asks how to store it.
		const dialog = page.getByRole('dialog').filter({ hasText: /How should|stored|format/i }).last();
		await dialog.getByRole('button', { name: /^Add photo/ }).click();
		await expect(picker(page)).toHaveCount(0);
		await expect.poll(() => savedDeck(page)).toMatch(/!\[[^\]]*\]\(asset:dock-crane\)/);
		// It is on the shelf the Library shows.
		await page.getByRole('button', { name: CHROME.library }).click();
		await expect(page.locator('[data-media-card="dock-crane"]')).toBeVisible();
	});

	// A press that lands while the picture repaints (its Library photo arriving swaps the button's contents) still opens the
	// editor. A press that begins on one of the button's children, which the repaint then removes, fires no click on any
	// engine: the placement tests below lost their popover 1 in 36 at 6 workers on webkit-phone. The repaint is made here the
	// way `paint()` makes it (image-node-view.ts), between the press and the release, so the test does not wait on a race.
	test('a press on a picture opens its editor even when the picture repaints under it @crosswidth @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
		await openWithPhotos(page, ['<!-- @meta{layout=content} -->', '', '## A forest', '', '![Pines at dusk](asset:forest)'].join('\n'), ['forest']);
		const btn = page.getByRole('button', { name: 'Edit image: Pines at dusk' });
		const box = await btn.boundingBox();
		if (!box) throw new Error('the picture has no box');
		await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
		await page.mouse.down();
		await btn.evaluate((b) => b.replaceChildren(...[...b.childNodes].map((c) => c.cloneNode(true))));
		await page.mouse.up();
		await expect(panel(page).getByRole('radio', { name: 'Placement: In the text' })).toBeVisible();
	});

	// Placement on an old `![bg]` picture, as TWO tests with one fresh page each. As one test (the Library filled, the deck
	// retyped, Compose opened, then three placements, each with its saved deck and the preview), it ran out of its 60 s
	// budget at 6 workers on webkit-phone in 3 of 6 runs, at a different step each time, while 4 of 4 passed alone at about
	// 16 s (HARD RULE #33, F4). The second test starts from exactly the deck the first one asserts it saved, so the two
	// cover the same steps and assertions as the one did. Only Forest goes in the Library: it is the only photo they use.
	const BG = ['<!-- @meta{layout=content} -->', '', '## A forest', '', 'Words beside it.', '', '![bg right:40% blur](asset:forest "Pines at dusk")'].join('\n');
	const LEFT = BG.replace('<!-- @meta{layout=content} -->', '<!-- @meta{image, class=mirror} -->').replace('![bg right:40% blur](asset:forest "Pines at dusk")', '![Pines at dusk](asset:forest)');

	test('an old `![bg]` picture shows as in the text, and Left side makes it the slide\'s photo panel without `![bg]` @crosswidth @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
		await openWithPhotos(page, BG, ['forest']);
		await page.getByRole('button', { name: 'Edit image written with Marp\'s retired bg keyword' }).click();
		await expect(panel(page).getByRole('textbox', { name: 'Description' })).toHaveCount(0);
		// The engine draws it in the text now, and the control says so; a placement turns it into the slide's photo.
		await expect(panel(page).getByRole('radio', { name: 'Placement: In the text' })).toHaveAttribute('aria-checked', 'true');
		await panel(page).getByRole('radio', { name: 'Placement: Left side' }).click();
		await expect.poll(() => savedDeck(page)).toBe(LEFT);
		await expect(page.locator('.cs-img-badge')).toHaveText(/^Panel · Left$/);
		// The preview draws it as the slide's photo panel, on the left.
		await expect(livePreview(page).locator('section.image .feybon-bg-left[data-feybon-media="image"]').first()).toBeAttached({ timeout: 30_000 });
	});

	test('from the photo panel, Full slide and then In the text set the slide\'s class and never write `![bg]` @crosswidth @webkit-phone @webkit-tablet @gecko', async ({ page }) => {
		await openWithPhotos(page, LEFT, ['forest']);
		await page.getByRole('button', { name: 'Edit image: Pines at dusk' }).click();
		await expect(panel(page).getByRole('radio', { name: 'Placement: Left side' })).toHaveAttribute('aria-checked', 'true');
		await panel(page).getByRole('radio', { name: 'Placement: Full slide' }).click();
		await expect.poll(() => savedDeck(page)).toMatch(/^<!-- @meta\{content, class=bleed\} -->/);
		await panel(page).getByRole('radio', { name: 'Placement: In the text' }).click();
		await expect.poll(() => savedDeck(page)).toMatch(/^<!-- @meta\{content\} -->/);
		expect(await savedDeck(page)).not.toMatch(/!\[bg/);
	});

	// One test per width, not one test walking all three: each width retypes the deck, waits for the preview and opens
	// Compose, about 20 s apiece at 4 workers on WebKit, and three of them shared one 60 s budget (3 of 50 ran out of it
	// mid-flow at 390 px). Same steps and assertions at every width, each on its own budget.
	for (const width of [1440, 820, 390]) {
		test(`the Placement control at ${width}px: ${width === 390 ? 'a phone opens Compose its own way, and ' : ''}the control is there and pressed @crosswidth @webkit-phone @webkit-tablet @gecko`, async ({ page }) => {
			const ONE = ['<!-- @meta{layout=image} -->', '', '## A lake', '', 'Words beside it.', '', '![A lake](sample:photo-wide.jpg)'].join('\n');
			await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
			await openDeckInCompose(page, ONE);
			await page.getByRole('button', { name: 'Edit image: A lake' }).click();
			// A popover on a wide screen, a full sheet on a phone: the control is found on the page, not in one container.
			await expect(page.getByRole('radio', { name: 'Placement: Right side' })).toHaveAttribute('aria-checked', 'true');
			await expect(page.getByRole('radio', { name: 'Placement: In the text' })).toBeVisible();
			if (process.env.FEYBON_EVIDENCE_DIR) await page.screenshot({ path: `${process.env.FEYBON_EVIDENCE_DIR}/compose-placement-${test.info().project.name}-${width}.png` });
		});
	}

	test('Remove takes the image and its paragraph, and Undo brings it back', async ({ page }) => {
		await openWithPhotos(page);
		await page.getByRole('button', { name: 'Edit image: A harbor at dawn' }).click();
		await panel(page).getByRole('button', { name: /Remove/ }).click();
		await expect(panel(page)).toHaveCount(0);
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('![A harbor at dawn](asset:harbor)\n\n', ''));
		await studioUndo(page).click();
		await expect.poll(() => savedDeck(page)).toBe(DECK);
	});

	test('@smoke the Image door picks from the Library and puts the photo on the slide in a paragraph of its own', async ({ page }) => {
		await openWithPhotos(page, ['<!-- @meta{layout=content} -->', '', '## Photos', '', 'Some words here.'].join('\n'));
		await page.locator('.cs-slide-content p').first().click();
		await insertVia(page, 'Image');
		await expect(picker(page)).toBeVisible();
		await picker(page).getByRole('button', { name: 'Photo harbor' }).click();
		await expect.poll(() => savedDeck(page)).toBe(['<!-- @meta{layout=content} -->', '', '## Photos', '', 'Some words here.', '', '![Harbor](asset:harbor)'].join('\n'));
		// The panel is open on the new image, so the description is one tap away.
		await expect(panel(page)).toBeVisible();
		await expect(panel(page).getByRole('textbox', { name: 'Description' })).toHaveValue('Harbor');
		await expect(page.locator('.cs-img-btn img')).toBeVisible();
	});

	// Run under BOTH pointer states (`@parity`: the `*-touch` projects at 1440, 820 and 390px as well as `desktop`). On touch the image is
	// opened with a real tap, the picker is a sheet, and the photo is chosen by tapping it. Touch EMULATION in Chromium, not a device.
	test('@parity a touch tap on an image opens the panel, and picking a photo from the picker writes only the source', async ({ page }) => {
		await openWithPhotos(page);
		const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
		const tap = async (l: ReturnType<Page['locator']>) => (touch ? l.tap() : l.click());
		await tap(page.getByRole('button', { name: 'Edit image: A harbor at dawn' }));
		const sheet = page.locator('[data-slot="popover-content"], [role="dialog"]').last();
		await expect(sheet).toBeVisible();
		await tap(sheet.getByRole('button', { name: 'Replace photo' }));
		await expect(picker(page)).toBeVisible();
		await tap(picker(page).getByRole('button', { name: 'Photo forest' }));
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace('![A harbor at dawn](asset:harbor)', '![A harbor at dawn](asset:forest)'));
	});

	test('an empty Library says so and offers the Library', async ({ page }) => {
		await openDeckInCompose(page, ['<!-- @meta{layout=content} -->', '', '## Photos', '', 'Some words here.'].join('\n'));
		await page.locator('.cs-slide-content p').first().click();
		await insertVia(page, 'Image');
		await expect(picker(page).getByText('Your Library has no photos yet')).toBeVisible();
		await picker(page).getByRole('button', { name: 'Open the Library' }).click();
		await expect(picker(page)).toHaveCount(0);
		await expect(page.getByRole('tab', { name: 'Media', exact: true })).toBeVisible();
	});

	test('a locked slide takes no image: the door says so', async ({ page }) => {
		await openWithPhotos(page, ['<!-- @meta{layout=content} -->', '', '## Locked', '', 'Has ~~old~~ words.'].join('\n'));
		await page.locator('.cs-slide-content p').first().click();
		await page.locator('.cs-slide-active').getByRole('button', { name: 'Insert', exact: true }).click();
		await expect(page.getByRole('menuitem', { name: /^Image/ })).toHaveAttribute('data-disabled', '');
		await expect(page.getByRole('menuitem', { name: /^Image/ })).toContainText('edited in Source');
	});
});

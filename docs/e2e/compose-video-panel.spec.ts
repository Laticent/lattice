import type { Page } from '@playwright/test';
import { openDeckInCompose, savedDeck } from './compose-insert';
import { expect, test } from './studio-fixture';

// A video record (`@video{…}`, the video plugin) opens a panel in Compose drawn from its slot: the address, the words and
// the shared media chips. A pick writes only the word it changed, and a strength row shows only for the finish the record
// picks. engineering/decisions/2026-10-21-compose-point-and-click.md §4.

const VIDEO = '@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ", title="A guided walkthrough"}';
/** The record with `words` added before its closing brace. */
const withWords = (words: string) => `${VIDEO.slice(0, -1)}, ${words}}`;
const DECK = ['<!-- @meta{video, class=companion} -->', '', '## Watch the 90-second product tour.', '', 'One screen, one story.', '', `\`${VIDEO}\``].join('\n');

const panel = (page: Page) => page.locator('[data-slot="popover-content"], [data-slot="sheet-content"]').last();

test.describe('a video record in Compose', () => {
	test('@crosswidth @gecko @webkit-tablet @webkit-phone the record opens a panel from its slot, and a pick changes only that word', async ({ page }, info) => {
		await openDeckInCompose(page, DECK);
		await page.getByRole('button', { name: 'Edit video, A guided walkthrough' }).click();
		const address = panel(page).getByRole('textbox', { name: 'Address' });
		await expect(address).toHaveValue('https://www.youtube.com/watch?v=aqz-KE-bpKQ');
		// On a phone the panel is a sheet that slides up: pick once the field is on screen, not mid-slide.
		await expect(address).toBeInViewport();
		await expect(panel(page).getByRole('textbox', { name: 'Title' })).toHaveValue('A guided walkthrough');
		// No finish yet, so no strength row.
		await expect(panel(page).getByRole('radio', { name: /strength: / })).toHaveCount(0);

		// Drawn as the slide draws it, in the text and pinned in the panel; a pick redraws both.
		await expect(page.locator('.cs-host figure.video-embed')).toBeVisible();
		// At the slide's proportions on every engine: a share of the column, never a sliver of it (WebKit's `zoom` drew a
		// sixth of it), and the provider label inside the poster, below the play badge, never across it.
		const sizes = await page.locator('.cs-host .ProseMirror figure.video-embed').evaluate((fig) => {
			const col = (fig.closest('p') as HTMLElement).getBoundingClientRect().width;
			const r = (sel: string) => (fig.querySelector(sel) as HTMLElement).getBoundingClientRect();
			return { col, fig: fig.getBoundingClientRect().width, play: r('.video-play'), label: r('.video-provider') };
		});
		expect(sizes.fig / sizes.col, `the figure is ${sizes.fig}px in a ${sizes.col}px column`).toBeGreaterThan(0.4);
		expect(sizes.fig).toBeLessThanOrEqual(sizes.col + 1);
		expect(sizes.label.top, 'the provider label sits below the play badge').toBeGreaterThanOrEqual(sizes.play.bottom);
		// In the deck's scheme, not its first slide's: a light deck draws a light mat (a dark title slide in the preview
		// frame turned it black on a phone).
		const schemes = await page.locator('.cs-host .ProseMirror .cs-pill-scope').first().evaluate((el) => ({ obj: getComputedStyle(el).colorScheme, page: getComputedStyle(document.documentElement).colorScheme }));
		expect(schemes.obj, 'the video takes the deck\'s scheme').toBe(schemes.page);
		const previewFig = panel(page).getByTestId('object-preview').locator('figure.video-embed');
		const pv = await previewFig.evaluate((fig) => ({ fig: fig.getBoundingClientRect(), host: (fig.closest('[data-testid="object-preview"]') as HTMLElement).getBoundingClientRect() }));
		expect(pv.fig.width / pv.host.width > 0.5 || pv.fig.height > 100, `the preview figure is ${pv.fig.width}x${pv.fig.height} in ${pv.host.width}px`).toBe(true);
		expect(pv.fig.left).toBeGreaterThanOrEqual(pv.host.left - 1);
		expect(pv.fig.right).toBeLessThanOrEqual(pv.host.right + 1);
		await panel(page).getByRole('radio', { name: 'Frame: Mat' }).click();
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace(VIDEO, withWords('mat')));
		await expect(page.locator('.cs-host .ProseMirror figure.video-embed')).toHaveAttribute('data-frame', 'mat');
		await expect(panel(page).getByTestId('object-preview').locator('figure.video-embed')).toHaveAttribute('data-frame', 'mat');

		await panel(page).getByRole('radio', { name: 'Finish: Nimbus' }).click();
		await expect(panel(page).getByRole('radio', { name: 'Nimbus strength: 40' })).toBeVisible();
		await panel(page).getByRole('radio', { name: 'Nimbus strength: 40' }).click();
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace(VIDEO, withWords('mat, nimbus, nimbus=40')));

		// A new finish takes its strength's word with it, in one write.
		await panel(page).getByRole('radio', { name: 'Finish: Halo' }).click();
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace(VIDEO, withWords('mat, halo')));
		await expect(panel(page).getByRole('radio', { name: /^Nimbus strength: / })).toHaveCount(0);

		const title = panel(page).getByRole('textbox', { name: 'Title' });
		// The writer quotes a value only when it must; this one reads back whole without quotes.
		await title.fill('The launch film');
		await title.press('Enter');
		await expect.poll(() => savedDeck(page)).toBe(DECK.replace(VIDEO, '@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ", title=The launch film, mat, halo}'));
		await expect(panel(page)).toBeInViewport();
		await page.screenshot({ path: info.outputPath(`video-panel-${info.project.name}.png`) });
	});

	test('@crosswidth the sigil spelling opens the same panel and keeps its spelling', async ({ page }) => {
		const deck = DECK.replace(VIDEO, '>{https://vimeo.com/123456789}');
		await openDeckInCompose(page, deck);
		await page.getByRole('button', { name: 'Edit video' }).click();
		await expect(panel(page).getByRole('textbox', { name: 'Address' })).toBeInViewport();
		await panel(page).getByRole('radio', { name: 'Size: Lg' }).click();
		await expect.poll(() => savedDeck(page)).toBe(deck.replace('>{https://vimeo.com/123456789}', '>{https://vimeo.com/123456789, lg}'));
	});

	test('@crosswidth @webkit-phone a strength written alone picks its finish, and a new finish keeps the video drawing', async ({ page }) => {
		// The shipped demo's spelling (examples/video-plugin.md): `nimbus=60` alone is the nimbus finish at 60.
		const rec = '>{"https://youtu.be/dQw4w9WgXcQ", frame=device, nimbus=60, sm}';
		const deck = DECK.replace(`\`${VIDEO}\``, `\`${rec}\``).replace('<!-- @meta{video, class=companion} -->', '<!-- @meta{content} -->');
		await openDeckInCompose(page, deck);
		await page.getByRole('button', { name: 'Edit video' }).click();
		await expect(panel(page).getByRole('textbox', { name: 'Address' })).toBeInViewport();
		await expect(panel(page).getByRole('radio', { name: 'Finish: Nimbus' })).toHaveAttribute('aria-checked', 'true');
		await expect(panel(page).getByRole('radio', { name: 'Nimbus strength: 60' })).toHaveAttribute('aria-checked', 'true');
		await panel(page).getByRole('radio', { name: 'Finish: Halo' }).click();
		await expect.poll(() => savedDeck(page)).toBe(deck.replace(rec, '>{"https://youtu.be/dQw4w9WgXcQ", frame=device, sm, halo}'));
		await expect(panel(page).getByRole('status')).toHaveCount(0);
	});
});

import { LESSON_LINES } from '../src/components/studio/lessons/lines';
import { headerReady } from './site-header';
import { CHROME, expect, expectNotice, gotoStudio, noNotice, railButtons, test } from './studio-fixture';
import { localStudioPath, stubStudioOrigin } from './studio-origin';

// Studio lessons (engineering/decisions/2026-10-05-studio-lessons.md). Search is the help: typing
// "pdf" offers the action AND the lesson, and a lesson points at the real control, waits for the
// user, and does the step itself if they wait. The oracles are real cause and effect on the live
// Studio: the sheet the lesson opened, the dialog the user's own click opened.

test.describe.configure({ timeout: 90_000 });

const STAGE = '.vetrina-stage';
const PALETTE = 'Search or run a command…';

test.beforeEach(async ({ page }) => {
	await gotoStudio(page);
});

/** Open search the way each width offers it: ⌘K at desktop, the menu's search row on a phone. */
async function search(page: import('@playwright/test').Page, q: string): Promise<void> {
	if ((page.viewportSize()?.width ?? 1440) < 700) {
		await page.getByRole('button', { name: 'Menu' }).click();
		await page.getByRole('button', { name: 'Search / commands' }).click();
	} else {
		await page.keyboard.press('ControlOrMeta+k');
	}
	await page.getByPlaceholder(PALETTE).fill(q);
}

test('searching "pdf" offers the action and the lesson, and the action opens the PDF step @crosswidth', async ({ page }) => {
	await search(page, 'pdf');
	await expect(page.getByRole('option', { name: 'Export as PDF…', exact: true })).toBeVisible();
	await expect(page.getByRole('option', { name: 'How do I export a PDF?', exact: true })).toBeVisible();
	await page.getByRole('option', { name: 'Export as PDF…', exact: true }).click();
	await expect(page.locator('[data-demo="pdf-download"]')).toBeVisible();
});

test('a lesson does the steps itself when the user waits, and leaves the download to them @crosswidth', async ({ page }) => {
	await search(page, 'pdf');
	await page.getByRole('option', { name: 'How do I export a PDF?', exact: true }).click();
	await expect(page.locator(STAGE)).toBeVisible();
	await expect(page.locator(STAGE)).toContainText('Press Share');
	// Nobody touches anything: after the turn window the lesson opens Share, then picks PDF.
	await expect(page.locator('[data-demo="share-pdf"]')).toBeVisible({ timeout: 20_000 });
	await expect(page.locator('[data-demo="pdf-download"]')).toBeVisible({ timeout: 20_000 });
	await expect(page.locator(STAGE)).toContainText('Download PDF', { timeout: 20_000 });
	// The last step is the user's: the lesson ends without exporting anything.
	await expect(page.locator(STAGE)).toHaveCount(0, { timeout: 30_000 });
	await expect(page.locator('[data-demo="pdf-download"]')).toBeEnabled();
});

test('a lesson whose clip lists are slow to arrive still speaks', async ({ page }) => {
	let arrive = () => {};
	const held = new Promise<void>((r) => (arrive = r));
	await page.route(/\/voice\.json/, async (route) => {
		await held;
		await route.continue();
	});
	await page.evaluate(() => {
		const start = AudioBufferSourceNode.prototype.start;
		AudioBufferSourceNode.prototype.start = function (...a) {
			// A spoken line, not the silent blip that unlocks audio.
			if ((this.buffer?.duration ?? 0) > 0.3) document.documentElement.dataset.spoke ??= document.querySelector('.vetrina-narration')?.textContent?.trim() ?? '';
			return start.apply(this, a);
		};
	});
	await search(page, 'pdf');
	await page.getByRole('option', { name: 'How do I export a PDF?', exact: true }).click();
	// The lesson starts without its lists, and they arrive while its first line is on screen: that line is spoken.
	await expect(page.locator(STAGE)).toContainText(LESSON_LINES['export-pdf'].share);
	arrive();
	await expect(page.locator('html')).toHaveAttribute('data-spoke', LESSON_LINES['export-pdf'].share, { timeout: 20_000 });
});

test('a lesson moves on when the user presses the control themselves', async ({ page }) => {
	await search(page, 'present');
	await page.getByRole('option', { name: 'How do I present?', exact: true }).click();
	await expect(page.locator(STAGE)).toContainText('Press Present');
	await page.locator('button[data-demo="present"]').click();
	await expect(page.getByRole('dialog', { name: 'Present' })).toBeVisible();
	await expect(page.locator(STAGE)).toContainText('arrow keys');
});

test('any other input ends the lesson at once', async ({ page }) => {
	await search(page, 'theme');
	await page.getByRole('option', { name: 'How do I change my deck’s colors?', exact: true }).click();
	await expect(page.locator(STAGE)).toBeVisible();
	await page.keyboard.press('a');
	await expect(page.locator(STAGE)).toHaveCount(0);
});

/** What the decks hold: the deck index, the list titles and each deck's edited source (studio-store.ts `INDEX_LS`,
 *  `LIST_TITLES_LS`, `SRC_PREFIX`). Not every key with "deck" in its name: the boot storage move writes its own
 *  bookkeeping (`feybon-deck-move-back-left`, deck-vault-move.ts) at an idle moment, which under load lands after the
 *  first read, and it is not a change to any deck (nightly 47274639830). */
const deckContent = (page: import('@playwright/test').Page) =>
	page.evaluate(() =>
		JSON.stringify(
			Object.entries(localStorage)
				.filter(([k]) => k === 'feybon-studio-deck-index' || k === 'feybon-studio-list-titles' || k.startsWith('feybon-studio-src-'))
				.sort(([a], [b]) => a.localeCompare(b)),
		),
	);

test('"Write a slide" at the Read stop takes the learner to their text first, and changes nothing', async ({ page }) => {
	await page.getByRole('button', { name: CHROME.postureStops[0] }).click();
	// Two reads of "no slide added": the rail is the deck in memory, at once; the stored keys trail it by the 400 ms
	// autosave (StudioShell.tsx), so a slide added just before the turn can be missing from them.
	const slides = await railButtons(page).count();
	const before = await deckContent(page);
	await search(page, 'write');
	await page.getByRole('option', { name: 'How do I write a slide?', exact: true }).click();
	await expect(page.locator(STAGE)).toContainText('Press Edit this slide');
	await page.getByRole('button', { name: 'Edit this slide' }).click();
	await expect(page.locator(STAGE)).toContainText('Your turn', { timeout: 30_000 });
	expect(await railButtons(page).count()).toBe(slides);
	expect(await deckContent(page)).toBe(before);
});

// BUILDING AND POLISH (P2 of the lessons work). Each oracle is the real effect the lesson promised,
// reached with nobody touching anything: the slide it added, the mode it flipped, the panel it opened.

test('"Add a chart" opens the gallery, types the search, and adds a bar chart when the user waits @crosswidth', async ({ page }) => {
	const before = await railButtons(page).count();
	await search(page, 'chart');
	await page.getByRole('option', { name: 'How do I add a chart?', exact: true }).click();
	await expect(page.locator('input[aria-label="Search slides"]')).toHaveValue('chart', { timeout: 30_000 });
	await expect(page.locator(STAGE)).toContainText('bars follow', { timeout: 30_000 });
	await expect.poll(() => railButtons(page).count(), { timeout: 10_000 }).toBe(before + 1);
});

test('"Switch light or dark" flips the mode when the user waits', async ({ page }) => {
	const mode = () => page.evaluate(() => document.documentElement.dataset.mode || 'light');
	const was = await mode();
	await search(page, 'dark');
	await page.getByRole('option', { name: 'How do I switch the Studio to light or dark?', exact: true }).click();
	await expect.poll(mode, { timeout: 30_000 }).not.toBe(was);
	await expect(page.locator(STAGE)).toContainText(LESSON_LINES['light-dark'].follows, { timeout: 20_000 });
});

test('"Check my deck" opens Coach when the user waits', async ({ page }) => {
	await search(page, 'coach');
	await page.getByRole('option', { name: 'How do I check my deck?', exact: true }).click();
	await expect(page.locator(STAGE)).toContainText(LESSON_LINES.coach.list, { timeout: 30_000 });
	await expect(page.getByRole('button', { name: 'Toggle Coach' }).filter({ visible: true }).first()).toHaveAttribute('aria-pressed', 'true');
});

test('"Speaker notes" opens the notes field of the slide when the user waits', async ({ page }) => {
	await search(page, 'notes');
	await page.getByRole('option', { name: 'How do I add speaker notes?', exact: true }).click();
	// Each step waits for the person before the lesson does it, and here nobody presses.
	await expect(page.getByLabel('Speaker notes for this slide').filter({ visible: true })).toBeVisible({ timeout: 70_000 });
	await expect(page.locator(STAGE)).toContainText('saves with the deck', { timeout: 20_000 });
});

// SHARING. The oracle is the format's own options step, opened by the lesson, and a Download
// button left unpressed: no download event fires while the lesson runs to its end.
for (const [query, question, anchor, words] of [
	['webpage', 'How do I share a deck that plays in a browser?', 'html-download', 'Download webpage'],
	['powerpoint', 'How do I get a PowerPoint file?', 'pptx-download', 'Download PowerPoint'],
] as const) {
	test(`"${question}" opens its export step when the user waits, and leaves the download to them @crosswidth`, async ({ page }) => {
		let downloads = 0;
		page.on('download', () => downloads++);
		await search(page, query);
		await page.getByRole('option', { name: question, exact: true }).click();
		await expect(page.locator(STAGE)).toContainText('Press Share', { timeout: 20_000 });
		await expect(page.locator(`[data-demo="${anchor}"]`)).toBeVisible({ timeout: 40_000 });
		await expect(page.locator(STAGE)).toContainText(words, { timeout: 20_000 });
		await expect(page.locator(STAGE)).toHaveCount(0, { timeout: 40_000 });
		await expect(page.locator(`[data-demo="${anchor}"]`)).toBeEnabled();
		expect(downloads).toBe(0);
	});
}

// REACH (P3 of the lessons work): lessons are found from the whole site, finished ones are
// remembered, and a panel offers its lesson the first time someone opens it.

test('a site search for "pdf" opens the Studio running the PDF lesson @crosswidth', async ({ page }) => {
	// The site links the Studio on its own origin; the stub answers there, and the local /studio/ is that page.
	await stubStudioOrigin(page);
	await page.goto('/');
	// The header is an island: a click before it hydrates does nothing. Wait for it and click once (a retried click hid
	// any click the island lost; F9).
	const field = page.getByPlaceholder('Search docs, jump to a page, switch palette…');
	await headerReady(page);
	await page.getByRole('button', { name: 'Search the docs, ⌘K' }).filter({ visible: true }).first().click();
	await expect(field).toBeVisible();
	await field.fill('pdf');
	await page.getByRole('option', { name: 'How do I export a PDF?', exact: true }).click();
	await expect(page).toHaveURL('https://feybon.studio/?lesson=export-pdf');
	await page.goto(localStudioPath(page.url()));
	await expect(page.locator(STAGE)).toContainText('Press Share', { timeout: 30_000 });
	// The param is spent as the lesson starts, so a reload does not replay it.
	expect(new URL(page.url()).searchParams.get('lesson')).toBeNull();
});

test('a finished lesson is remembered: search marks it Done and the notice offers the next one', async ({ page }) => {
	await search(page, 'dark');
	await page.getByRole('option', { name: 'How do I switch the Studio to light or dark?', exact: true }).click();
	// Running first: the engine loads on start, so "no stage" is also what the page shows before it.
	await expect(page.locator(STAGE)).toBeVisible();
	await expect(page.locator(STAGE)).toHaveCount(0, { timeout: 60_000 });
	await expectNotice(page, /^Lesson done\. Next: How do I /);
	await gotoStudio(page); // a fresh load, waited until the Studio is ready; storage survives it
	await search(page, 'dark');
	await expect(page.locator('[data-lesson="light-dark"]')).toHaveAttribute('data-done', 'true');
	await expect(page.locator('[data-lesson="light-dark"]')).toContainText('Done');
});

test('opening Coach offers its lesson once, and never again', async ({ page }) => {
	const offer = 'New to Coach? A short lesson shows you around.';
	await search(page, 'coach');
	await page.getByRole('option', { name: 'Coach — check this deck', exact: true }).click();
	await expectNotice(page, offer);
	await gotoStudio(page); // a fresh load, waited until the Studio is ready; storage survives it
	await search(page, 'coach');
	await page.getByRole('option', { name: 'Coach — check this deck', exact: true }).click();
	// The offer is raised by the effect of the render that mounts the Coach card, so by the time the
	// card is visible a second offer would already be in the log (the reload started a new one).
	await expect(page.locator('[data-demo="coach-read"]')).toBeVisible();
	expect(await noNotice(page, offer)).toBe(true);
});

// THE PHONE, ON SAFARI'S ENGINE, WITH REAL TAPS. The two phone claims in #2529 — a tapped palette
// result runs (it did nothing on `main`: the tap blurred the field, the sheet shrank 54px and the
// row slid out from under the finger), and a lesson completes on a phone — were verified only in
// Chromium with mouse clicks. WebKit is not installed in the sandbox; run this through the nightly
// workflow's `spec` input (engineering/development/docs-site.md §Studio e2e suite).
test.describe('on an iPhone, by touch @webkit-phone', () => {
	async function tapSearch(page: import('@playwright/test').Page, q: string): Promise<void> {
		await page.getByRole('button', { name: 'Menu' }).tap();
		await page.getByRole('button', { name: 'Search / commands' }).tap();
		await page.getByPlaceholder(PALETTE).fill(q);
	}

	test('tapping a search result runs it', async ({ page }) => {
		await tapSearch(page, 'pdf');
		await page.getByRole('option', { name: 'Export as PDF…', exact: true }).tap();
		await expect(page.locator('[data-demo="pdf-download"]')).toBeVisible();
	});

	test('a lesson started by tap does the steps when the user waits', async ({ page }) => {
		await tapSearch(page, 'pdf');
		await page.getByRole('option', { name: 'How do I export a PDF?', exact: true }).tap();
		await expect(page.locator(STAGE)).toContainText('Press Share');
		await expect(page.locator('[data-demo="share-pdf"]')).toBeVisible({ timeout: 20_000 });
		await expect(page.locator('[data-demo="pdf-download"]')).toBeVisible({ timeout: 20_000 });
		await expect(page.locator(STAGE)).toHaveCount(0, { timeout: 30_000 });
	});

	// THE VOICE ON SAFARI'S ENGINE. iOS plays WebAudio only from a context unlocked inside a user
	// gesture, and a lesson builds its narrator inside the tap that picks it (use-studio-lesson.ts
	// §THE VOICE). This records, in the page, every decoded clip that starts playing and the
	// context's state at that moment, so "the lesson spoke" is measured rather than assumed.
	test('a lesson started by tap speaks: its first clip plays on a running AudioContext', async ({ page }) => {
		// Installed in the booted page, not by an init script and a second `gotoStudio`: that navigation
		// fired while the first Studio was still fetching its lazy chunks and starting the lint worker,
		// and WebKit dropped it ("WebKit encountered an internal error", 1 in 100 loaded runs). The
		// narrator is built inside the tap below and calls `start` on each node, so patching the
		// prototype before the tap records every clip it plays.
		await page.evaluate(() => {
			const w = window as unknown as { __played: { sec: number; state: string }[] };
			w.__played = [];
			const start = AudioBufferSourceNode.prototype.start;
			AudioBufferSourceNode.prototype.start = function (...a: Parameters<typeof start>) {
				// Past the 1-sample unlock blip and the keep-alive tone: a real clip is longer than 0.3s.
				if (this.buffer && this.buffer.duration > 0.3) w.__played.push({ sec: this.buffer.duration, state: this.context.state });
				return start.apply(this, a);
			};
		});
		await tapSearch(page, 'pdf');
		await page.getByRole('option', { name: 'How do I export a PDF?', exact: true }).tap();
		await expect(page.locator(STAGE)).toContainText('Press Share');
		const played = () => page.evaluate(() => (window as unknown as { __played: { sec: number; state: string }[] }).__played);
		await expect.poll(async () => (await played()).length, { timeout: 15_000 }).toBeGreaterThan(0);
		const [first] = await played();
		// "…under Share. Press Share." is recorded at 3.0s; the clip, not the 1-sample unlock, played.
		expect(first.sec).toBeGreaterThan(2);
		expect(first.state).toBe('running');
	});

	// THE PHONE FLOOR ON SAFARI'S ENGINE (2026-10-05-studio-lessons.md §Caption). Exit keeps a 27px
	// drawn circle and takes a press anywhere in a 44px square through an invisible ::before, inside a
	// media query nested in an @layer. Measured from the page (every axis and corner of the square hits
	// Exit), then proved by a real tap OFF the drawn circle, in the square's corner, that ends the lesson.
	async function exitFloor(page: import('@playwright/test').Page) {
		return page.evaluate(() => {
			const exit = document.querySelector('.vetrina-exit') as HTMLElement;
			const r = exit.getBoundingClientRect();
			const cx = r.left + r.width / 2;
			const cy = r.top + r.height / 2;
			const hits = (x: number, y: number) => {
				const el = document.elementFromPoint(x, y);
				return !!el && (el === exit || exit.contains(el));
			};
			const probes = [[-21, 0], [21, 0], [0, -21], [0, 21], [-21, -21], [21, -21], [-21, 21], [21, 21]];
			return {
				drawn: Math.round(r.width),
				hit: probes.filter(([dx, dy]) => hits(cx + dx, cy + dy)).length,
				font: Number.parseFloat(getComputedStyle(document.querySelector('.vetrina-narration') as HTMLElement).fontSize),
				corner: { x: cx + 19, y: cy + 19 },
			};
		});
	}

	test('Exit takes a tap anywhere in a 44px square, and the caption is 15px', async ({ page }) => {
		await tapSearch(page, 'present');
		await page.getByRole('option', { name: 'How do I present?', exact: true }).tap();
		await expect(page.locator(STAGE)).toContainText('Press Present');
		const m = await exitFloor(page);
		expect(m.drawn).toBeLessThan(44); // the circle stays small; only the hit area grows
		expect(m.hit, 'every axis and corner of the 44px square hits Exit').toBe(8);
		expect(m.font).toBe(15);
		await page.touchscreen.tap(m.corner.x, m.corner.y); // off the drawn circle
		await expect(page.locator(STAGE)).toHaveCount(0);
		await expect(page.getByRole('dialog', { name: 'Present' })).toHaveCount(0);
	});

	test('Exit works over the open Share sheet, and the tap does not reach the sheet', async ({ page }) => {
		let downloads = 0;
		page.on('download', () => downloads++);
		await tapSearch(page, 'webpage');
		await page.getByRole('option', { name: 'How do I share a deck that plays in a browser?', exact: true }).tap();
		await expect(page.locator('[data-demo="share-html"]')).toBeVisible({ timeout: 30_000 });
		await expect(page.locator(STAGE)).toContainText('Press Webpage', { timeout: 20_000 });
		const m = await exitFloor(page);
		expect(m.hit, 'the sheet left Exit usable').toBe(8);
		await page.touchscreen.tap(m.corner.x, m.corner.y);
		await expect(page.locator(STAGE)).toHaveCount(0);
		// The tap ended the lesson and nothing else: the sheet is still on its menu.
		await expect(page.locator('[data-demo="share-html"]')).toBeVisible();
		await expect(page.locator('[data-demo="html-download"]')).toHaveCount(0);
		expect(downloads).toBe(0);
	});

	test('a tap on the control the lesson points at is the user’s turn, not a take-over', async ({ page }) => {
		await tapSearch(page, 'present');
		await page.getByRole('option', { name: 'How do I present?', exact: true }).tap();
		await expect(page.locator(STAGE)).toContainText('Press Present');
		await page.locator('button[data-demo="present"]:visible').tap();
		await expect(page.getByRole('dialog', { name: 'Present' })).toBeVisible();
		await expect(page.locator(STAGE)).toContainText('Swipe to move through the slides');
	});
});

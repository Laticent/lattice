import { DECKS } from '../src/components/studio/decks';
import { expect, expectNotice, gotoStudio, openShowMe, railButtons, readStorage, test } from './studio-fixture';

// The "Show Me" tour. One tour remains — `first-look`, the showcase; the other four became Studio
// lessons (lessons.spec.ts, engineering/decisions/2026-10-05-studio-lessons.md). It drives the
// Studio's own setters (not synthetic
// events), so the oracles are real cause→effect: the menu lists every tour, launching one mounts
// the stage and builds a real deck, and each exit path (complete · take-over · Escape · Exit)
// tears the stage down — LEAVING BEHIND the real "My First Deck" it built, never restoring the
// viewer's prior deck, never duplicating it across runs. `first-look` types three slides:
// title · big-number · radar.

test.describe.configure({ timeout: 180_000 });

const STAGE = '.vetrina-stage';
const FIRST_DECK = 'My First Deck';

/** Open the Show Me menu and launch a tour by id. */
async function startTour(page: import('@playwright/test').Page, tourId = 'first-look'): Promise<void> {
	await openShowMe(page);
	await page.locator(`[data-tour="${tourId}"]`).first().click();
}

/** The ids of every deck titled "My First Deck" in the persisted index (empty before any run). */
async function firstDeckIds(page: import('@playwright/test').Page): Promise<string[]> {
	const raw = await readStorage(page, 'feybon-studio-deck-index');
	if (!raw) return [];
	try {
		return (JSON.parse(raw) as { id: string; title?: string }[]).filter((d) => d.title === FIRST_DECK).map((d) => d.id);
	} catch {
		return [];
	}
}
const firstDeckCount = (page: import('@playwright/test').Page) => firstDeckIds(page).then((ids) => ids.length);

test('@smoke the Show Me menu lists the tour, and it builds a deck and completes', async ({ page }) => {
	await gotoStudio(page);
	expect(await firstDeckCount(page)).toBe(0); // fresh context — no deck yet

	// The menu offers the narrated course (welcome, read, craft, present, share) and the hands-on first look.
	await openShowMe(page);
	await expect(page.locator('[data-tour]')).toHaveCount(6);
	for (const id of ['welcome', 'read', 'craft', 'present', 'share', 'first-look']) await expect(page.locator(`[data-tour="${id}"]`)).toBeVisible();

	// Launch it. The stage mounts. (Show me lives in the ☰ menu since 2026-12-12, which drops the row
	// while a tour runs: studio-menu.ts.)
	await page.locator('[data-tour="first-look"]').click();
	await expect(page.locator(STAGE)).toBeVisible();

	// It drives: mints "My First Deck" and types the three-slide deck into it.
	await expect.poll(() => railButtons(page).count(), { timeout: 90_000 }).toBe(3);

	// It completes on its own: the stage detaches and the built deck is LEFT BEHIND.
	await expect(page.locator(STAGE)).toHaveCount(0, { timeout: 130_000 });
	// The completion notice NAMES NO DECK: a deck is titled by its first heading now, so by
	// the time the tour finishes this deck is called whatever the tour typed, not
	// "My First Deck". Its stable creation LABEL is still that, which is what
	// firstDeckCount below asserts on.
	await expectNotice(page, 'yours to edit');
	await expect.poll(() => railButtons(page).count()).toBe(3);
	expect(await firstDeckCount(page)).toBe(1); // persisted, single
	// The tours are on offer again once it ends.
	await openShowMe(page);
	await expect(page.locator('[data-tour="first-look"]')).toBeVisible();
});

test('@crosswidth opening Show me fetches the tours’ clip lists, before any press', async ({ page }) => {
	await gotoStudio(page);
	const lists: string[] = [];
	page.on('request', (r) => r.url().includes('/voice.json') && lists.push(new URL(r.url()).pathname));
	await openShowMe(page);
	await expect(page.locator('[data-tour="welcome"]')).toBeVisible();
	await expect.poll(() => lists).toContain('/lesson-voice/tour/voice.json');
	await expect(page.locator('.vetrina-stage')).toHaveCount(0);
});

// The reskin beat and the four-tour smoke loop left with the tours they tested. Changing the theme
// is now a lesson, and lessons.spec.ts drives it on the real Studio.

test('re-running a tour never duplicates "My First Deck" (beforeSetup dedup)', async ({ page }) => {
	await gotoStudio(page);

	// First run — stop early via take-over once the deck exists; it's left behind.
	await startTour(page);
	await expect(page.locator(STAGE)).toBeVisible();
	await expect.poll(() => firstDeckCount(page), { timeout: 70_000 }).toBe(1);
	const [id1] = await firstDeckIds(page);
	await page.mouse.click(420, 520);
	await expect(page.locator(STAGE)).toHaveCount(0);
	expect(await firstDeckIds(page)).toEqual([id1]); // the one deck is left behind

	// Second run — the opening beat must DELETE id1 first, then create a fresh deck. Wait for a
	// NEW id (proof `createFirstDeck` ran), then assert the count is still exactly one AT THAT
	// MOMENT. If the delete were dropped, run 2 would create a second "My First Deck" and the
	// index would hold BOTH ids — so this `length === 1` guard would never be satisfied.
	await startTour(page);
	await expect(page.locator(STAGE)).toBeVisible();
	await expect
		.poll(async () => {
			const ids = await firstDeckIds(page);
			return ids.length === 1 && ids[0] !== id1; // deleted+recreated, never doubled
		}, { timeout: 70_000 })
		.toBe(true);
	await page.mouse.click(420, 520);
	await expect(page.locator(STAGE)).toHaveCount(0);
	expect(await firstDeckCount(page)).toBe(1); // still exactly one after the whole cycle
});

test('a real click mid-tour hands the wheel back, leaving "My First Deck" behind (take over)', async ({ page }) => {
	await gotoStudio(page);
	await startTour(page);
	await expect(page.locator(STAGE)).toBeVisible();
	// Let the opening beat mint the deck before we take over, so we can prove it stays.
	await expect.poll(() => firstDeckCount(page), { timeout: 70_000 }).toBe(1);

	// A genuine click away from the demo chrome = take over. The stage's nodes are
	// pointer-events:none, so this lands on the Studio beneath it.
	await page.mouse.click(420, 520);

	await expect(page.locator(STAGE)).toHaveCount(0);
	await expectNotice(page, 'yours to edit');
	await expect.poll(() => firstDeckCount(page)).toBe(1);
});

test('pressing Escape hands the wheel back, leaving "My First Deck" behind', async ({ page }) => {
	await gotoStudio(page);
	await startTour(page);
	await expect(page.locator(STAGE)).toBeVisible();
	await expect.poll(() => firstDeckCount(page), { timeout: 70_000 }).toBe(1);

	await page.keyboard.press('Escape');

	await expect(page.locator(STAGE)).toHaveCount(0);
	await expectNotice(page, 'yours to edit');
	await expect.poll(() => firstDeckCount(page)).toBe(1);
});

test('the Exit button hands the wheel back, leaving "My First Deck" behind', async ({ page }) => {
	await gotoStudio(page);
	await startTour(page);
	await expect(page.locator(STAGE)).toBeVisible();
	await expect.poll(() => firstDeckCount(page), { timeout: 70_000 }).toBe(1);

	// The demo stage is aria-hidden (decorative auto-play; Escape is the a11y exit),
	// so the on-screen Exit button is reached with includeHidden.
	await page.getByRole('button', { name: 'Exit the demo', includeHidden: true }).click();

	await expect(page.locator(STAGE)).toHaveCount(0);
	await expectNotice(page, 'yours to edit');
	await expect.poll(() => firstDeckCount(page)).toBe(1);
});


// The first-run welcome (2026-10-20-first-run-onboarding.md). `?welcome=1` forces the start card on a
// host that would otherwise stay quiet (every e2e run does); a real first visit on the production site
// gets the same card by itself.
test('the welcome card offers a sound test, and Not now leaves the Studio untouched', async ({ page }) => {
	await page.goto('/studio/?welcome=1');
	const card = page.locator('[data-welcome="start"]').first();
	await expect(card).toBeVisible({ timeout: 30_000 });
	await expect(page.getByRole('button', { name: 'Test sound' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Start without sound' })).toBeVisible();
	await page.getByRole('button', { name: 'Not now' }).click();
	await expect(page.locator('[data-welcome="start"]')).toHaveCount(0);
	await expect(page.locator(STAGE)).toHaveCount(0);
});

test('Start without sound runs the narrated tour on captions', async ({ page }) => {
	await page.goto('/studio/?welcome=1');
	await page.getByRole('button', { name: 'Start without sound' }).click({ timeout: 30_000 });
	await expect(page.locator(STAGE)).toBeVisible();
	await expect(page.getByText('Welcome to Feybon. I’ll show you around.')).toBeVisible({ timeout: 15_000 });
});

// THE LAYOUT PROMISE: a tour walks the screen it needs and puts the visitor's own back. Start the Present
// tour from Craft with the Coach panel open on the third slide; it resets to Write with nothing open,
// opens Present, and when it ends the stop, the panel and the slide are exactly where they were.
test('a tour puts the visitor’s layout back when it ends', async ({ page }) => {
	test.slow();
	await gotoStudio(page);
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.getByRole('button', { name: /Craft — every panel/ }).click();
	// By role, not by `[aria-label]`: the phone bottom bar and the activity bar's other breakpoint copy carry the
	// same label while hidden, and the attribute selector matched all three. The role query sees the one on screen.
	const coach = page.getByRole('button', { name: 'Toggle Coach', exact: true });
	await coach.click();
	await expect(coach).toHaveAttribute('aria-pressed', 'true');
	await page.locator('[aria-label^="Slide 3"]').first().click();
	await expect(page.getByText(`Slide 3 / ${DECKS[0].slides.length}`)).toBeVisible();

	await openShowMe(page);
	await page.locator('[data-tour="present"]').click();
	await expect(page.locator(STAGE)).toBeVisible();
	// The tour's own layout: Write, no panel.
	await expect(page.getByRole('button', { name: /Write — editor \+ preview/ })).toHaveAttribute('aria-pressed', 'true');
	await expect(coach).toHaveCount(0);

	await expect(page.locator('[data-welcome="end"]')).toBeVisible({ timeout: 150_000 });
	await page.getByRole('button', { name: 'Start building' }).click();
	await expect(page.getByRole('button', { name: /Craft — every panel/ })).toHaveAttribute('aria-pressed', 'true');
	await expect(coach).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByText(`Slide 3 / ${DECKS[0].slides.length}`)).toBeVisible();
});

// Settings are shared by every tab. A tour puts the visitor's layout back when it ends; the editor did not move, so it must
// not write this tab's editor over one picked in another tab meanwhile.
test('ending a tour keeps the editor chosen in another tab', async ({ page }) => {
	await gotoStudio(page);
	const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}').editMode);
	await startTour(page);
	await expect(page.locator(STAGE)).toBeVisible();
	const other = await page.evaluate(() => {
		const settings = JSON.parse(localStorage.getItem('feybon-studio-settings') ?? '{}');
		const pick = document.querySelector('.cs-host .ProseMirror') ? 'source' : 'compose';
		localStorage.setItem('feybon-studio-settings', JSON.stringify({ ...settings, editMode: pick }));
		return pick;
	});
	await page.keyboard.press('Escape');
	await expect(page.locator(STAGE)).toHaveCount(0);
	await expectNotice(page, 'yours to edit');
	expect(await saved()).toBe(other);
});

import { expect, type Page, test } from '@playwright/test';
import { gotoStudio } from './studio-fixture';

// THE PANE A PHONE OPENS ON (owner, 2026-12-07; engineering/decisions/2026-12-07-studio-first-pane.md): an empty deck opens
// in Compose, a deck with slides in Preview, from the first painted frame. The owner's iPhone recording showed a reloaded
// new deck paint Preview first and then flip to Compose, and its start grid paint over Compose's line and then jump under
// it. This records what every animation frame shows from the document's start, so a single wrong frame fails.

type Frame = { shown: string; top: number | null; tiles: number };

/** Records each painted frame's pane and start-grid box into `window.__frames`, from the document's first frame. */
async function recordFrames(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const frames: Frame[] = [];
		(window as unknown as { __frames: Frame[] }).__frames = frames;
		const drawn = (el: Element | null): el is HTMLElement => {
			if (!el) return false;
			const r = el.getBoundingClientRect();
			if (r.width === 0 || r.height === 0) return false;
			for (let e: Element | null = el; e; e = e.parentElement) {
				const s = getComputedStyle(e);
				if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false;
			}
			return true;
		};
		let last = '';
		const probe = () => {
			const shell = document.getElementById('studio-ssr-shell');
			// The shell stands in until the app's chrome takes over (`data-handoff`), then only its slide box may stay.
			const shellUp = !!shell && !shell.dataset.handoff && drawn(shell);
			const appPreview = [...document.querySelectorAll('button[aria-label="Preview"][aria-pressed]')].find((b) => !b.closest('#studio-ssr-shell'));
			const shown = shellUp ? `shell:${document.documentElement.getAttribute('data-ssr-pane') ?? 'preview'}` : appPreview ? `app:${appPreview.getAttribute('aria-pressed') === 'true' ? 'preview' : 'edit'}` : 'none';
			const grid = shellUp ? document.querySelector('#studio-ssr-shell .ssr-startgrid') : document.querySelector('[data-start-grid]');
			const heading = grid?.querySelector('h2') ?? null;
			const top = drawn(heading) ? Math.round(heading.getBoundingClientRect().top) : null;
			const tiles = top == null ? 0 : [...(grid?.querySelectorAll('li') ?? [])].filter(drawn).length;
			const key = `${shown}|${top}|${tiles}`;
			if (key !== last) frames.push({ shown, top, tiles });
			last = key;
			requestAnimationFrame(probe);
		};
		requestAnimationFrame(probe);
	});
}

const frames = (page: Page) => page.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames);

test('@mobile @webkit-phone a new deck reloads into Compose from its first frame, its start grid still', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('lattice-deck-storage', 'local'));
	await page.goto('/studio/?new=1', { waitUntil: 'domcontentloaded' });
	await expect(page.getByRole('heading', { name: 'Start your deck' })).toBeVisible({ timeout: 45_000 });
	// Settled before the reload: the four tiles from the catalog, under Compose's line (the place the next load starts from).
	await expect(page.getByRole('list', { name: 'Starting slides' }).getByRole('button')).toHaveCount(4, { timeout: 45_000 });
	await expect(page.locator('.cs-host .cs-slide-content').first()).toBeVisible();
	await recordFrames(page);
	await page.reload({ waitUntil: 'domcontentloaded' });
	// Settled: the app's grid is on screen with all four starting slides from the catalog.
	await expect(page.getByRole('list', { name: 'Starting slides' }).getByRole('button')).toHaveCount(4, { timeout: 45_000 });
	const seen = (await frames(page)).filter((f) => f.shown !== 'none');
	expect(seen.length).toBeGreaterThan(0);
	// Never a Preview frame: the shell draws Compose, and the app mounts on it.
	expect(seen.map((f) => f.shown).filter((s) => s.endsWith(':preview')), JSON.stringify(seen)).toEqual([]);
	// The grid never moves and never shows fewer than four tiles: one place, from the first frame it is drawn in.
	const placed = seen.filter((f) => f.top != null);
	expect(placed.length).toBeGreaterThan(0);
	expect(new Set(placed.map((f) => f.top)).size, JSON.stringify(seen)).toBe(1);
	expect(placed.filter((f) => f.tiles !== 4)).toEqual([]);
	// And once drawn it stays drawn: no frame between the shell's copy and the app's grid goes without one.
	expect(seen.slice(seen.findIndex((f) => f.top != null)).filter((f) => f.top == null), JSON.stringify(seen)).toEqual([]);
});

test('@mobile @webkit-phone a deck with slides reloads into Preview, never a Compose frame', async ({ page }) => {
	await gotoStudio(page);
	await recordFrames(page);
	await page.reload({ waitUntil: 'domcontentloaded' });
	// Settled: the app's own bar (not the shell's copy) is up, on Preview.
	await expect.poll(() => frames(page).then((f) => f.at(-1)?.shown), { timeout: 45_000 }).toBe('app:preview');
	const seen = (await frames(page)).filter((f) => f.shown !== 'none');
	expect(seen.length).toBeGreaterThan(0);
	expect(seen.map((f) => f.shown).filter((s) => s.endsWith(':edit'))).toEqual([]);
});

// The shell draws the start grid only where the app will: in Compose, off the Read stop (the checker on #3933). In Source,
// or at Read, an empty deck's shell must not show a grid the app then takes away.
for (const where of ['Source', 'Read'] as const) {
	test(`@mobile @webkit-phone an empty deck in ${where} reloads with no start grid to take away`, async ({ page }) => {
		await page.addInitScript(() => localStorage.setItem('lattice-deck-storage', 'local'));
		await page.goto('/studio/?new=1', { waitUntil: 'domcontentloaded' });
		await expect(page.getByRole('list', { name: 'Starting slides' }).getByRole('button')).toHaveCount(4, { timeout: 45_000 });
		await expect(page.locator('.cs-host .cs-slide-content').first()).toBeVisible();
		if (where === 'Source') {
			await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
			await expect(page.locator('.cm-content')).toBeVisible();
		} else {
			await page.evaluate(() => {
				const s = JSON.parse(localStorage.getItem('lattice-studio-settings') || '{}');
				localStorage.setItem('lattice-studio-settings', JSON.stringify({ ...s, posture: 'read' }));
			});
		}
		await recordFrames(page);
		await page.reload({ waitUntil: 'domcontentloaded' });
		// Settled: the app's own chrome is up.
		await expect.poll(() => frames(page).then((f) => f.at(-1)?.shown.startsWith('app:')), { timeout: 45_000 }).toBe(true);
		const seen = (await frames(page)).filter((f) => f.shown !== 'none');
		expect(seen.filter((f) => f.shown.startsWith('shell:') && f.top != null), JSON.stringify(seen)).toEqual([]);
	});
}

// A RELOAD RETURNS TO THE PANE THE AUTHOR LEFT (owner, 2026-12-07, answer "B"): the rule decides a deck's first opening, and
// a reload of the same deck on the same device keeps the pane, in the shell and in the app, from the first frame.
test('@mobile @webkit-phone a deck with slides left in Compose reloads into Compose, never a Preview frame', async ({ page }) => {
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
	await expect(page.locator('#studio-pane-editor .ProseMirror')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Preview', exact: true }).first()).toHaveAttribute('aria-pressed', 'false');
	await recordFrames(page);
	await page.reload({ waitUntil: 'domcontentloaded' });
	await expect.poll(() => frames(page).then((f) => f.at(-1)?.shown), { timeout: 45_000 }).toBe('app:edit');
	const seen = (await frames(page)).filter((f) => f.shown !== 'none');
	expect(seen.map((f) => f.shown).filter((s) => s.endsWith(':preview')), JSON.stringify(seen)).toEqual([]);
});

test('@mobile @webkit-phone an empty deck left on Preview reloads into Preview, never a Compose frame', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('lattice-deck-storage', 'local'));
	await page.goto('/studio/?new=1', { waitUntil: 'domcontentloaded' });
	await expect(page.getByRole('list', { name: 'Starting slides' }).getByRole('button')).toHaveCount(4, { timeout: 45_000 });
	await page.getByRole('button', { name: 'Preview', exact: true }).first().click();
	await expect(page.getByRole('button', { name: 'Preview', exact: true }).first()).toHaveAttribute('aria-pressed', 'true');
	await recordFrames(page);
	await page.reload({ waitUntil: 'domcontentloaded' });
	await expect.poll(() => frames(page).then((f) => f.at(-1)?.shown), { timeout: 45_000 }).toBe('app:preview');
	const seen = (await frames(page)).filter((f) => f.shown !== 'none');
	expect(seen.map((f) => f.shown).filter((s) => s.endsWith(':edit')), JSON.stringify(seen)).toEqual([]);
});

// THE HOME PAGE'S "START A DECK" (`/studio/?new=1`) FROM A DECK WITH SLIDES (the owner's second iPhone recording,
// 2026-12-07): the Studio booted on the last deck, drew it in Preview, and only then made the new deck and flipped to
// Compose. Now the new deck exists before the first render and the shell draws it: Compose from the first frame, never
// the last deck's name.
test('@mobile @webkit-phone Start a deck from the home page opens the new deck in Compose, never the last deck in Preview', async ({ page }) => {
	await gotoStudio(page);
	await expect(page.getByRole('button', { name: 'Preview', exact: true }).first()).toHaveAttribute('aria-pressed', 'true');
	await recordFrames(page);
	await page.addInitScript(() => {
		const seen: string[] = [];
		(window as unknown as { __titles: string[] }).__titles = seen;
		const probe = () => {
			const t = document.documentElement.getAttribute('data-ssr-title');
			if (t && seen.at(-1) !== t) seen.push(t);
			requestAnimationFrame(probe);
		};
		requestAnimationFrame(probe);
	});
	await page.goto('/studio/?new=1', { waitUntil: 'domcontentloaded' });
	// Settled: the app's own chrome is up on the editor (the fixture writes in Source, so no start grid here).
	await expect.poll(() => frames(page).then((f) => f.at(-1)?.shown), { timeout: 45_000 }).toBe('app:edit');
	const seen = (await frames(page)).filter((f) => f.shown !== 'none');
	expect(seen.length).toBeGreaterThan(0);
	expect(seen.map((f) => f.shown).filter((s) => s.endsWith(':preview')), JSON.stringify(seen)).toEqual([]);
	expect(await page.evaluate(() => (window as unknown as { __titles: string[] }).__titles)).toEqual(['Untitled deck']);
	// One new deck, not two (StrictMode runs the boot twice in development; the query is spent once).
	expect(new URL(page.url()).searchParams.has('new')).toBe(false);
});

// A FIRST VISIT HAS NO REMEMBERED GRID PLACE (the home page's "Start a deck" for every newcomer). The grid starts at the
// measured first-visit place (`START_TOP_FALLBACK`) from the shell's first frame instead of waiting for Compose: on the
// deployed preview, waiting took 6.6 s. It may settle by a pixel at most (the pane's top is fractional in WebKit).
test('@mobile @webkit-phone a first visit to Start a deck draws the grid from the first frame and keeps it there', async ({ page }) => {
	await page.addInitScript(() => localStorage.setItem('lattice-deck-storage', 'local'));
	await recordFrames(page);
	await page.goto('/studio/?new=1', { waitUntil: 'domcontentloaded' });
	await expect(page.getByRole('list', { name: 'Starting slides' }).getByRole('button')).toHaveCount(4, { timeout: 45_000 });
	await expect(page.locator('.cs-host .cs-slide-content').first()).toBeVisible();
	const seen = (await frames(page)).filter((f) => f.shown !== 'none');
	// The grid comes from the shell, not after the app has Compose's line (the HTML may still be streaming in the very
	// first frames, before the grid's heading is parsed: content arriving, not moving).
	const first = seen.findIndex((f) => f.top != null);
	expect(seen[first]?.shown, JSON.stringify(seen)).toBe('shell:edit');
	const drawn = seen.slice(first);
	const tops = drawn.map((f) => f.top).filter((t): t is number => t != null);
	expect(Math.max(...tops) - Math.min(...tops), JSON.stringify(seen)).toBeLessThanOrEqual(1);
	expect(drawn.filter((f) => f.top == null), JSON.stringify(seen)).toEqual([]);
});

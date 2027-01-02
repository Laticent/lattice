import type { Locator, Page, Route } from '@playwright/test';
import { motionSettled } from './barriers';
import { CHROME, expect, gotoStudio, openSettings, test } from './studio-fixture';

// The six Studio panels that load on first open show a look-alike shell until their code arrives
// (docs/src/components/studio/lazy-panel.tsx, panel-shells.tsx). The shell promises one thing
// above all: the frame does not move when the panel replaces it. This spec holds each panel's
// chunk, measures the frame in the shell, releases the chunk, and measures it again in the loaded
// panel. A shell that drifts from its panel after a restyle fails here, not in a user's cold open.
// engineering/decisions/2026-09-26-studio-panel-lazy-loading.md §"How the shells are vetted".

type Panel = {
	name: string;
	/** The panel's own chunk: `/_astro/<Name>.<hash>.js`. */
	chunk: RegExp;
	open: (page: Page) => Promise<void>;
	/** The frame pieces the shell draws exactly where the panel draws them. */
	frame: (page: Page) => Locator[];
	sheet: boolean;
};

const chunkRe = (name: string) => new RegExp(`/_astro/${name}\\.[^/]*\\.js`);
const topDialog = (page: Page) => page.getByRole('dialog').last();

const PANELS: Panel[] = [
	{
		name: 'Share',
		chunk: chunkRe('ShareSheet'),
		open: (page) => page.getByRole('button', { name: 'Share', exact: true }).first().click(),
		frame: (page) => [topDialog(page), topDialog(page).getByRole('heading', { name: /^Share “/ }), topDialog(page).getByText('Collaborate live'), topDialog(page).getByText('Print source')],
		sheet: true,
	},
	{
		name: 'Settings',
		chunk: chunkRe('WorkspaceSheet'),
		open: (page) => openSettings(page),
		frame: (page) => [topDialog(page), topDialog(page).getByRole('heading', { name: 'Settings' }), topDialog(page).getByRole('navigation', { name: 'Settings sections' })],
		sheet: true,
	},
	{
		name: 'Library',
		chunk: chunkRe('Library'),
		open: (page) => page.getByRole('button', { name: CHROME.library, exact: true }).first().click(),
		frame: (page) => [page.getByRole('heading', { name: 'Library' }), page.getByRole('tablist', { name: 'Library sections' }), page.getByRole('searchbox', { name: 'Search library' }).or(page.getByLabel('Search library')).first()],
		sheet: false,
	},
	{
		name: 'Chat',
		chunk: chunkRe('MastroChat'),
		open: (page) => page.getByRole('button', { name: CHROME.chat, exact: true }).first().click(),
		frame: (page) => [page.locator('textarea[placeholder="Connect a model to chat…"], textarea[placeholder="Ask or instruct…"]').first()],
		sheet: false,
	},
	{
		name: 'Reader views',
		chunk: chunkRe('LensesPanel'),
		open: (page) => page.getByRole('button', { name: CHROME.lenses, exact: true }).first().click(),
		frame: (page) => [page.getByText('A subset of this deck for one reader — you approve exactly what they see.')],
		sheet: false,
	},
	{
		name: 'Slide settings',
		chunk: chunkRe('SlideContext'),
		open: (page) => page.getByRole('button', { name: CHROME.slideSettings, exact: true }).first().click(),
		// The tier switch both draw, and the header's reset (StudioShell draws it in both states, so it guards the header
		// against shifting when the body arrives; 2026-11-15-one-side-pane.md §3d).
		frame: (page) => [page.getByRole('button', { name: /^Basic slide settings/ }).first(), page.getByRole('button', { name: 'Reset slide settings' }).first()],
		sheet: false,
	},
];

/** Hold every request for `chunk` until `release()`. The warm-up requests it too, so it stays held. */
async function holdChunk(page: Page, chunk: RegExp) {
	const held: Route[] = [];
	let released = false;
	await page.route(chunk, (route) => (released ? route.continue() : held.push(route)));
	return {
		release: async () => {
			released = true;
			for (const route of held.splice(0)) await route.continue();
		},
	};
}

async function boxes(locators: Locator[]) {
	return Promise.all(locators.map(async (l) => (await l.boundingBox()) ?? null));
}

/**
 * The frame's boxes once they have stopped moving. Some pieces size themselves a frame after they
 * mount (the Chat composer's field autosizes to its placeholder, in the shell and the panel alike),
 * so a single read can catch the first frame. Polled, bounded: two reads a frame apart must agree.
 */
async function settledBoxes(page: Page, locators: Locator[]) {
	let last = '';
	let settled: Awaited<ReturnType<typeof boxes>> = [];
	await expect
		.poll(async () => {
			settled = await boxes(locators);
			await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
			const now = JSON.stringify(settled);
			const same = now === last;
			last = now;
			return same;
		})
		.toBe(true);
	return settled;
}

const shell = (page: Page) => page.locator('[data-panel-shell]');

/** Resolves once the top dialog has no running animation: the sheet has finished sliding in. */
async function slideInDone(page: Page) {
	await expect.poll(() => topDialog(page).evaluate((e) => e.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0);
}

for (const panel of PANELS) {
	test(`the ${panel.name} shell draws its frame exactly where the panel does${panel.sheet ? ' @crosswidth @webkit-phone' : ''}`, async ({ page }) => {
		// Held BEFORE the page loads: the idle warm-up fetches every panel shortly after startup,
		// and a hold installed after it would miss that request (the first nightly run flaked
		// on exactly this for Share, the warm-up's first panel).
		const hold = await holdChunk(page, panel.chunk);
		await gotoStudio(page);
		await panel.open(page);
		await expect(shell(page)).toHaveCount(1);
		if (panel.sheet) await slideInDone(page); // measure the shell where it rests, not mid-slide
		const before = await settledBoxes(page, panel.frame(page));
		await hold.release();
		await expect(shell(page)).toHaveCount(0);
		const after = await settledBoxes(page, panel.frame(page));
		for (const [i, box] of before.entries()) {
			expect(box, `frame piece ${i} missing in the shell`).not.toBeNull();
			expect(after[i], `frame piece ${i} missing in the loaded panel`).not.toBeNull();
			for (const key of ['x', 'y', 'width', 'height'] as const) {
				expect(Math.abs((box as NonNullable<typeof box>)[key] - (after[i] as NonNullable<typeof box>)[key]), `frame piece ${i} ${key} moved`).toBeLessThanOrEqual(1);
			}
		}
	});
}

test('a cold sheet slides in once, even when its code arrives mid-slide @crosswidth @webkit-phone', async ({ page }) => {
	const hold = await holdChunk(page, chunkRe('ShareSheet'));
	await gotoStudio(page);
	await page.evaluate(() => {
		const w = window as unknown as { __xs: number[] };
		w.__xs = [];
		const tick = () => {
			const d = [...document.querySelectorAll('[role=dialog]')].filter((e) => e.getClientRects().length).at(-1);
			// x for a right sheet, y for a phone's bottom sheet: whichever way it slides, the sum falls.
			if (d) {
				const r = d.getBoundingClientRect();
				w.__xs.push(Math.round(r.x + r.y));
			}
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
	// RELEASED ON THE SLIDE'S OWN START. The slide lasts 500 ms, and the test used to poll for a running animation
	// before releasing: under load the poll's first read could land after the slide had ended, and the test failed at
	// the poll (followups.d/2523-p3, 1 to 2 runs in 16 at 4 workers). An `animationstart` listener installed before the
	// click records the start instead, and a record cannot be missed. The loader times the slide from the open
	// (lazy-panel.tsx `SHEET_ENTER_MS`), so the release lands inside it unless the runner stalls for half a second
	// between two lines; then the code arrives after the slide, the swap is the ordinary one, and the assertion below
	// still holds. Freezing or slowing the animation to force the order was tried and rejected: it changes what the
	// product does, not when.
	await page.evaluate(() => {
		const w = window as unknown as { __slid: boolean };
		w.__slid = false;
		const started = (e: AnimationEvent) => {
			if (!(e.target as Element).closest('[role=dialog]')) return;
			document.removeEventListener('animationstart', started, true);
			w.__slid = true;
		};
		document.addEventListener('animationstart', started, true);
	});
	await page.getByRole('button', { name: 'Share', exact: true }).first().click();
	await expect.poll(() => page.evaluate(() => (window as unknown as { __slid: boolean }).__slid)).toBe(true);
	await hold.release();
	await expect(shell(page)).toHaveCount(0);
	await expect(topDialog(page).getByText('Collaborate live')).toBeVisible();
	const xs = await page.evaluate(() => (window as unknown as { __xs: number[] }).__xs);
	// A second slide-in shows as the sheet moving back out: the position growing after it had been falling.
	const backwards = xs.filter((x, i) => i > 0 && x - xs[i - 1] > 4).length;
	expect(backwards, `sheet position per frame: ${xs.join(',')}`).toBe(0);
});

test('Escape closes a sheet while its shell is still up @crosswidth @webkit-phone', async ({ page }) => {
	const hold = await holdChunk(page, chunkRe('WorkspaceSheet'));
	await gotoStudio(page);
	await openSettings(page);
	await expect(shell(page)).toHaveCount(1);
	// Press Escape once the sheet has finished sliding in, as a person would. Radix hands Escape to a new dialog
	// only after its layer registers, ~140 ms after the dialog is drawn on webkit-phone. That is inside the slide-in,
	// and on a phone it is also inside the ☰ drawer's exit, so an Escape sent sooner went to the closing drawer.
	await motionSettled(page, '[role="dialog"]');
	await page.keyboard.press('Escape');
	// The Settings shell closes. (On a phone Settings opens from the ☰ drawer, and closing a panel opened there
	// returns to the drawer, so the Menu dialog may be back: that is the drawer return, not the shell staying up.)
	await expect(shell(page)).toHaveCount(0);
	await expect(page.getByRole('dialog', { name: /Settings/ })).toHaveCount(0);
	await hold.release();
});

test('a panel whose code fails to load shows the reload card inside its own frame @crosswidth @webkit-phone', async ({ page }) => {
	// Before the page loads, so the warm-up's request fails too (see the frame test above).
	await page.route(chunkRe('ShareSheet'), (route) => route.fulfill({ status: 404, body: '' }));
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Share', exact: true }).first().click();
	const alert = topDialog(page).getByRole('alert');
	await expect(alert).toContainText(/couldn't load part of the app/i);
	await expect(alert.getByRole('button', { name: /reload/i })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

// The ⌘K palette and the phone's Menu draw no shell while they load, so a failed load used to leave the tap doing
// nothing. LoadFailedShell (docs/src/components/studio/load-failed-shell.tsx) now shows the same reload card (#3645).
test('the ⌘K palette whose code fails to load shows the reload card', async ({ page }) => {
	await page.route(chunkRe('CommandPaletteBody'), (route) => route.fulfill({ status: 404, body: '' }));
	await gotoStudio(page);
	await page.getByRole('button', { name: /command palette/i }).first().click();
	const alert = topDialog(page).getByRole('alert');
	await expect(alert).toContainText(/couldn't load part of the app/i);
	await expect(alert.getByRole('button', { name: /reload/i })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('the phone Menu whose code fails to load shows the reload card @mobile @webkit-phone', async ({ page }) => {
	await page.route(chunkRe('StudioDrawer'), (route) => route.fulfill({ status: 404, body: '' }));
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Menu', exact: true }).click();
	const alert = topDialog(page).getByRole('alert');
	await expect(alert).toContainText(/couldn't load part of the app/i);
	await expect(alert.getByRole('button', { name: /reload/i })).toBeVisible();
});

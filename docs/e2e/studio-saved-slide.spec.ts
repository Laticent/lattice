import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { holdEngine } from './engine-glob';
import { serveDist } from './serve-dist';
import { expect, test } from './studio-fixture';

// THE SAVED SLIDE (#3644, docs/src/components/studio/saved-slide.ts): a returning author's last slide, painted by the
// shell before any module loads, in the box the live slide will use, and handed off to the live slide without a move.
//
// What only a real browser on the built site can show: the head script runs from the shipped HTML, the copy lands in
// the shell's box where the app's live slide was, its pixels are the slide's, and the shell leaves once the live slide
// covers it. The unit tier (saved-slide.test.ts) owns the record, the trimming and the guards.
//
// The engine is HELD on the reload (engine-glob.ts `holdEngine`, a signal, not a duration), so the shell and its copy
// stay up for exactly as long as the test measures them.

const LIVE = '[aria-label="Live deck preview"] iframe.live';

/** The share of pixel channels that differ by more than a rounding step between two same-size screenshots. */
async function differs(a: Buffer, b: Buffer): Promise<number> {
	const [x, y] = await Promise.all([sharp(a).raw().toBuffer(), sharp(b).raw().toBuffer()]);
	let n = 0;
	for (let i = 0; i < x.length; i++) if (Math.abs(x[i] - y[i]) > 24) n++;
	return n / x.length;
}
const COPY = '#ssr-slidebox iframe.ssr-saved-slide';

/**
 * When the live slide's slot faded, and what it stood at when the shell left. Kept for a failure only: this comparison failed
 * once on CI (Chromium at phone width, dark, 1.9% of the picture), never here, and no picture survived to say which side was off.
 */
const watchHandover = () => {
	const log: [string, number, string][] = [];
	(window as Window & { __handover?: typeof log }).__handover = log;
	const say = (what: string, more = '') => log.push([what, Math.round(performance.now()), more]);
	const animate = Element.prototype.animate;
	Element.prototype.animate = function (...args) {
		const a = animate.apply(this, args);
		if (this.className === 'fey-frame-slot') {
			say('fade');
			a.finished.then(() => say('fade over'), () => say('fade cut off'));
		}
		return a;
	};
	new MutationObserver((changes) => {
		for (const c of changes)
			for (const n of c.removedNodes) {
				if (!(n instanceof HTMLElement) || !(n.id === 'studio-ssr-shell' || n.matches('.ssr-saved-slide, iframe.live'))) continue;
				const f = document.querySelector<HTMLIFrameElement>('[aria-label="Live deck preview"] iframe.live');
				say(`${n.id || n.className} gone`, `its opacity "${n.style.opacity}", frame ${f?.style.opacity}, slot ${f?.parentElement && getComputedStyle(f.parentElement).opacity}, fonts ${f?.contentDocument?.fonts.status}`);
			}
	}).observe(document, { childList: true, subtree: true });
};

/** The live slide's box on screen, as [left, top, width, height]. */
const liveBox = () => {
	const slot = document.querySelector('[aria-label="Live deck preview"] iframe.live')?.parentElement;
	const r = slot?.getBoundingClientRect();
	return r ? [r.left, r.top, r.width, r.height] : null;
};

test.describe('the saved slide @crosswidth @webkit-phone @webkit-tablet @gecko', () => {
	test('paints the last slide in the live box before the engine arrives, then hands over without a move', async ({ page, browserName }) => {
		await page.goto('/studio/');
		await page.locator(LIVE).waitFor({ state: 'visible', timeout: 45_000 });
		// The Studio saves the slide once the preview has been still for a moment (SAVED_SLIDE_QUIET_MS), in idle slices.
		await page.waitForFunction(() => !!localStorage.getItem('feybon-studio-saved-slide'), null, { timeout: 20_000 });
		await page.waitForFunction(() => getComputedStyle(document.querySelector('[aria-label="Live deck preview"] iframe.live')?.parentElement as Element).opacity === '1');
		const before = await page.evaluate(liveBox);
		// What the author saw, inset 2px from the frame's edge (its shadow and rounding are the shell's own).
		const clip = before && { x: Math.ceil(before[0]) + 2, y: Math.ceil(before[1]) + 2, width: Math.floor(before[2]) - 4, height: Math.floor(before[3]) - 4 };
		await page.evaluate(() => document.fonts.ready);
		const seen = await page.screenshot({ clip: clip as { x: number; y: number; width: number; height: number } });
		const heading = await page.locator(LIVE).contentFrame().locator('h1, h2').first().textContent();
		expect(before, 'the live slide has no box').not.toBeNull();
		expect(heading?.trim(), 'the live slide has no heading to compare').toBeTruthy();

		const engine = await holdEngine(page);
		await page.reload({ waitUntil: 'commit' });
		// Faded in over the placeholder once its fonts are ready, while the engine is still held.
		await page.waitForFunction((sel) => {
			const f = document.querySelector(sel) as HTMLIFrameElement | null;
			return !!f && getComputedStyle(f).opacity === '1';
		}, COPY);
		await expect(page.locator(COPY).contentFrame().locator('h1, h2').first()).toHaveText(heading as string);
		const copy = await page.evaluate(() => {
			const r = document.getElementById('ssr-slidebox')?.getBoundingClientRect();
			return r ? [r.left, r.top, r.width, r.height] : null;
		});
		for (let i = 0; i < 4; i++) expect(Math.abs((copy as number[])[i] - (before as number[])[i]), `the copy's box is off the live box on axis ${i}`).toBeLessThanOrEqual(2);
		// And it is what the screen SHOWS once the app has mounted around it, not only where it sits: on a phone the
		// preview pane is its own layer, and a shell under it put the placeholder back over the copy.
		await page.locator('[aria-label="Live deck preview"]').waitFor({ state: 'attached' });
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
		// Compared as pixels where a screenshot can be taken while the engine is held: WebKit's screenshot waits on the held
		// page's fonts. Which layer is on top is plain CSS (z-index), not engine behavior, so the Chromium phone width covers it.
		if (browserName !== 'webkit') {
			const shown = await page.screenshot({ clip: clip as { x: number; y: number; width: number; height: number } });
			expect(await differs(seen, shown), 'the screen does not show the saved slide while the engine is held').toBeLessThan(0.02);
		}

		engine.release();
		// The shell, and the copy with it, leaves once the live slide covers it: in one paint, because the two are the
		// same picture. The live slide is then where the copy was.
		await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 45_000 });
		await expect(page.locator(LIVE).contentFrame().locator('h1, h2').first()).toHaveText(heading as string);
		const after = await page.evaluate(liveBox);
		for (let i = 0; i < 4; i++) expect(Math.abs((after as number[])[i] - (copy as number[])[i]), `the live box moved from the copy's on axis ${i}`).toBeLessThanOrEqual(2);
	});

	test('paints nothing for a link that names another deck or a slide', async ({ page }) => {
		await page.goto('/studio/');
		await page.locator(LIVE).waitFor({ state: 'visible', timeout: 45_000 });
		await page.waitForFunction(() => !!localStorage.getItem('feybon-studio-saved-slide'), null, { timeout: 20_000 });
		const engine = await holdEngine(page);
		// The seed runs while the page is parsed, so once the document is in, a copy is either there or never comes. A `deck=`
		// that names this same deck keeps it (saved-slide.ts `addressOpens`), which also shows the check can see one.
		for (const [link, copies] of [['?deck=another-deck', 0], ['#/3', 0], ['?deck=welcome', 1]] as const) {
			// Only gone from the Studio, not loaded: under load Playwright's Firefox can lose the blank page's `load`
			// (engineering/gotchas/browser-engine.md).
			await page.goto('about:blank', { waitUntil: 'commit' });
			await page.goto(`/studio/${link}`, { waitUntil: 'domcontentloaded' });
			expect(await page.locator(COPY).count(), link).toBe(copies);
		}
		engine.release();
	});
});

/** The app's own file, as Astro asks for it first and, a second after a failure, once more (`?astro-retry=<time>`). */
const APP = /\/_astro\/StudioIsland\.[^/]*\.js(\?|$)/;

// A FIRST VISIT has no copy of its own, so the shell paints the one the build made (scripts/bake-studio-first-slide.mjs).
// The app's code is held until the copy shows: the shell takes no copy once the app has mounted, and on a fast local link
// the app can win. The engine and the newcomer bake (`<mode>.json`, which the app paints) stay out, so only the copy can show.
async function holdLiveSlide(page: import('@playwright/test').Page) {
	const engine = await holdEngine(page);
	// holdEngine keeps every newcomer file out. Playwright asks the newest route first, so this one lets the copy through.
	await page.route(/\.slide\.json$/, (route) => route.continue());
	let mount: () => void = () => {};
	const app = new Promise<void>((r) => {
		mount = r;
	});
	await page.route(APP, async (route) => {
		await app;
		await route.continue();
	});
	return { mount, release: engine.release };
}

/** A first visit with only the build's copy on screen: the app, the engine and the newcomer bake are held. */
async function openOnCopy(page: import('@playwright/test').Page) {
	const live = await holdLiveSlide(page);
	await page.goto('/studio/', { waitUntil: 'commit' });
	await page.waitForFunction((sel) => {
		const f = document.querySelector(sel);
		return !!f && getComputedStyle(f).opacity === '1';
	}, COPY);
	return live;
}

/** The shell has gone and the live slide is up, once the engine is let go. */
async function liveTookOver(page: import('@playwright/test').Page) {
	await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 30_000 });
	await expect.poll(() => page.evaluate((sel) => document.querySelector<HTMLElement>(sel)?.style.opacity, LIVE)).toBe('1');
}

// #4601: on an overloaded iPhone Simulator the slide gave way to the placeholder before the live one was in. The shell's
// backstop does that when the engine needs more than 8 s after the app mounts. The clock is Playwright's, so this waits for no real seconds.
test('a slow engine keeps the first slide up until the live one is ready @gecko @webkit-phone', async ({ page }) => {
	await page.clock.install();
	const live = await openOnCopy(page);
	live.mount();
	await page.waitForFunction(() => document.getElementById('studio-ssr-shell')?.dataset.handoff === 'chrome');
	await page.clock.runFor(12_000);
	expect(await page.evaluate(() => { const s = document.getElementById('studio-ssr-shell'); return s && s.style.opacity !== '0' && !!s.querySelector('iframe.ssr-saved-slide'); }), 'the first slide went before the live one was ready').toBe(true);
	live.release();
	await liveTookOver(page);
});

// The live slide is over 30 s late, or its engine never loads, while the build's copy is all there is to see (#4601): the copy
// used to go, and the full card took its place. The clock is Playwright's, so this waits for no real seconds.
const CARD = '[aria-label="Live deck preview"] .nacre-failed';
const SAYS = { late: /did not finish loading/, missing: /engine did not load/, failing: /the engine said no/ };
/** The preview has failed with the copy up: the engine is still held (`late`), refused (`missing`), or each render throws (`failing`). */
async function failOverCopy(page: import('@playwright/test').Page, what: keyof typeof SAYS) {
	await page.clock.install();
	if (what === 'failing')
		await page.addInitScript(() => {
			let engine: object;
			Object.defineProperty(window, 'FeybonPlayground', {
				configurable: true,
				get: () => engine,
				set: (v) => { engine = new Proxy(v, { get: (t, k) => (typeof t[k] === 'function' && /^render/i.test(String(k)) ? () => { throw new Error('the engine said no'); } : t[k]) }); },
			});
		});
	const live = await openOnCopy(page);
	if (what === 'missing') await page.route(/\/esm\/engine\.js(\?|$)/, (r) => r.abort()); // the newest route is asked first
	live.mount();
	await expect(page.locator('#studio-ssr-shell')).toHaveAttribute('data-handoff', 'chrome');
	if (what === 'late') await page.clock.runFor(31_000);
	if (what === 'failing') live.release();
	await expect(page.locator(CARD)).toContainText(SAYS[what], { timeout: 30_000 });
	return live;
}
for (const what of ['late', 'missing', 'failing'] as const) {
	test(`a ${what} engine keeps the first slide, with the notice and its Retry in a bar along the foot @crosswidth @gecko @webkit-phone`, async ({ page }) => {
		const live = await failOverCopy(page, what);
		// Past a minute too, where the shell's backstop used to clear it.
		await page.clock.runFor(65_000);
		await expect(page.locator(COPY)).toBeVisible();
		await expect(page.locator(COPY)).toHaveCSS('opacity', '1');
		// The slide ends where the bar begins, so the bar is seen, whole, and not only pressed through the shell.
		const bar = (await page.locator(CARD).boundingBox()) as { y: number; height: number };
		const cut = await page.evaluate(() => { const b = document.getElementById('ssr-slidebox') as HTMLElement; const r = b.getBoundingClientRect(); return { foot: r.bottom, at: r.bottom - Number.parseFloat(getComputedStyle(b).clipPath.split(' ').pop() as string) }; });
		expect(Math.abs(cut.at - bar.y), 'the slide and the bar do not meet').toBeLessThanOrEqual(2);
		expect(Math.abs(cut.foot - bar.y - bar.height), 'the bar is not at the foot of the slide').toBeLessThanOrEqual(2);
		const retry = page.locator(CARD).locator('.nacre-failed__retry');
		expect(await retry.evaluate((b) => { const r = b.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b; }), 'Retry cannot be pressed').toBe(true);
		if (what !== 'late') return;
		live.release();
		await expect(page.locator(CARD)).toHaveCount(0, { timeout: 30_000 });
		await liveTookOver(page);
	});

	test(`a ${what} engine: once the visitor moves on, the full card is back, never a bar under an empty box @crosswidth @gecko @webkit-phone`, async ({ page }) => {
		await failOverCopy(page, what);
		await page.getByRole('button', { name: 'Next slide' }).filter({ visible: true }).first().click();
		await expect(page.locator('#studio-ssr-shell')).toBeHidden();
		const box = async (sel: string) => (await page.locator(sel).first().boundingBox())?.height ?? 0;
		await expect.poll(async () => (await box(CARD)) / (await box('[aria-label="Live deck preview"]')), 'the card does not cover the preview').toBeGreaterThan(0.95);
	});
}

test('a missing engine: Present shows its own card, not the bar of a slide it does not have @crosswidth @gecko @webkit-phone', async ({ page }) => {
	await failOverCopy(page, 'missing');
	await page.getByRole('button', { name: /^Present/ }).filter({ visible: true }).first().click();
	const stage = page.locator('[aria-label="Presented slide"]').first();
	await expect(stage.locator('.nacre-failed')).toBeVisible({ timeout: 30_000 });
	const height = async (l: import('@playwright/test').Locator) => (await l.boundingBox())?.height ?? 0;
	await expect.poll(async () => (await height(stage.locator('.nacre-failed'))) / (await height(stage)), 'the card does not cover the stage').toBeGreaterThan(0.95);
});

test('a missing engine: on a phone held sideways Retry can be pressed, and stays put when the live slide takes over @crosswidth @gecko @webkit-phone', async ({ page, browser, baseURL, hasTouch, isMobile, deviceScaleFactor }) => {
	await page.setViewportSize({ width: 844, height: 390 });
	await failOverCopy(page, 'missing');
	expect(await page.locator(CARD).locator('.nacre-failed__retry').evaluate((b) => { const r = b.getBoundingClientRect(); return [0.1, 0.5, 0.9].every((x) => document.elementFromPoint(r.x + r.width * x, r.y + r.height / 2) === b); })).toBe(true);
	// Left alone, the live slide (the build's own copy, with the engine still missing) takes over within about a second, and brings
	// the preview's own bar. Retry sat at the left on the first bar and at the right on this one, so a tap in between hit the
	// words. Read on a second first visit, with only the engine missing.
	const at = async (on: typeof page) => (await on.locator(CARD).locator('.nacre-failed__retry').boundingBox()) as { x: number; y: number };
	const first = await at(page);
	const visit = await browser.newContext({ baseURL, viewport: { width: 844, height: 390 }, hasTouch, isMobile, deviceScaleFactor });
	const second = await visit.newPage();
	await second.route(/\/esm\/engine\.js(\?|$)/, (r) => r.abort());
	await second.goto('/studio/');
	await expect(second.locator(CARD)).toHaveClass(/nacre-failed--bar/, { timeout: 30_000 });
	await expect(second.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 30_000 });
	const then = await at(second);
	await visit.close();
	for (const k of ['x', 'y'] as const) expect(Math.abs(then[k] - first[k]), `Retry moved on ${k}`).toBeLessThanOrEqual(2);
});

for (const colorScheme of ['light', 'dark'] as const) {
	test(`a first visit (${colorScheme}) sees the first slide before the engine arrives, and nothing moves when the live one takes over @crosswidth @webkit-phone @webkit-tablet @gecko`, async ({ page }, info) => {
		await page.emulateMedia({ colorScheme });
		await page.addInitScript(watchHandover);
		const live = await openOnCopy(page);
		await expect(page.locator(COPY).contentFrame().locator('h1')).toHaveText('You tell the story. The room gets it.');
		expect(await page.evaluate(() => 'FeybonPlayground' in window), 'the engine was not held').toBe(false);
		live.mount();
		// The app mounts around the copy, which stays on top of the app's own placeholder, in the box of the app's preview.
		await page.locator('[aria-label="Live deck preview"]').waitFor({ state: 'attached' });
		await expect(page.locator('#studio-ssr-shell')).toHaveAttribute('data-handoff', 'chrome');
		await expect(page.locator(COPY)).toHaveCSS('opacity', '1');
		const box = (await page.locator('#ssr-slidebox').boundingBox()) as { x: number; y: number; width: number; height: number };
		const clip = { x: Math.ceil(box.x) + 2, y: Math.ceil(box.y) + 2, width: Math.floor(box.width) - 4, height: Math.floor(box.height) - 4 };
		const copy = await page.screenshot({ clip });

		live.release();
		await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 45_000 });
		const after = (await page.evaluate(liveBox)) as number[];
		for (const [i, v] of [box.x, box.y, box.width, box.height].entries()) expect(Math.abs(after[i] - v), `the live slide is off the copy's box on axis ${i}`).toBeLessThanOrEqual(2);
		const shown = await page.screenshot({ clip });
		const share = await differs(copy, shown);
		if (share >= 0.002) {
			// Files, not attachments, so they are in the uploaded results whichever reporter ran.
			await writeFile(info.outputPath('copy.png'), copy);
			await writeFile(info.outputPath('live.png'), shown);
			// A second look: a picture taken in the middle of a fade has come right by now, a wrong one has not.
			await page.screenshot({ clip, path: info.outputPath('live-later.png') });
			await writeFile(info.outputPath('handover.json'), JSON.stringify(await page.evaluate(() => (window as Window & { __handover?: unknown }).__handover), null, 1));
		}
		expect(share, 'the live slide does not look like the copy it replaced').toBeLessThan(0.002);
	});
}

test('a first visit by a link to another deck never shows the welcome slide', async ({ page }) => {
	const live = await holdLiveSlide(page);
	const slide = page.waitForResponse(/studio-newcomer\/light\.[0-9a-f]{12}\.slide\.json$/);
	await page.goto('/studio/?deck=q3-board', { waitUntil: 'commit' });
	await (await slide).finished();
	// The head has handed the copy to the painter, before the app exists: a painter that ignored the address shows it here.
	await page.evaluate(() => window.__studioFirstSlide);
	await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
	await expect(page.locator(COPY)).toHaveCount(0);
	live.mount();
	await expect(page.locator('#studio-ssr-shell')).toHaveAttribute('data-handoff', 'chrome');
	await expect(page.locator(COPY)).toHaveCount(0);
	live.release();
});

test('a first visitor who moves on before the live slide arrives stops seeing the old one, and gets the slide they asked for', async ({ page }) => {
	const live = await openOnCopy(page);
	live.mount();
	await expect(page.locator('#studio-ssr-shell')).toHaveAttribute('data-handoff', 'chrome');
	await expect(page.locator(COPY)).toHaveCSS('opacity', '1');
	await page.getByRole('button', { name: 'Next slide' }).first().click();
	// The engine is still held: the slide they left goes now, with the shell still up, not when the backstop clears both.
	await expect(page.locator('#studio-ssr-shell #ssr-slidebox:not(:has(iframe.ssr-saved-slide))')).toBeVisible();
	live.release();
	await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 45_000 });
	await expect(page.locator(LIVE).contentFrame().locator('h1, h2').first()).not.toHaveText('You tell the story. The room gets it.');
});

test('a first visitor who switches to dark before the live slide arrives does not keep the light copy', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'light' });
	const live = await openOnCopy(page);
	live.mount();
	await expect(page.locator('#studio-ssr-shell')).toHaveAttribute('data-handoff', 'chrome');
	// The site's mode is `data-mode` on the root, which every mode control writes and the Studio watches.
	await page.evaluate(() => document.documentElement.setAttribute('data-mode', 'dark'));
	await expect(page.locator(COPY)).toHaveCount(0);
	// The slide went because it no longer matched, not because the whole shell was cleared.
	await expect(page.locator('#studio-ssr-shell')).toHaveCount(1);
	live.release();
	await expect(page.locator(LIVE).contentFrame().locator('h1')).toHaveText('You tell the story. The room gets it.', { timeout: 45_000 });
});

test('a first visit resized during the load keeps the copy filling its box', async ({ page }) => {
	const live = await openOnCopy(page);
	const before = (await page.locator('#ssr-slidebox').boundingBox())?.width as number;
	await page.setViewportSize({ width: 1180, height: 820 });
	await page.waitForFunction((w) => document.getElementById('ssr-slidebox')?.getBoundingClientRect().width !== w, before);
	await expect
		.poll(() =>
			page.evaluate((sel) => {
				const copy = document.querySelector(sel)?.getBoundingClientRect() as DOMRect;
				const box = document.getElementById('ssr-slidebox')?.getBoundingClientRect() as DOMRect;
				return Math.max(Math.abs(copy.x - box.x), Math.abs(copy.y - box.y), Math.abs(copy.width - box.width), Math.abs(copy.height - box.height));
			}, COPY),
		)
		.toBeLessThanOrEqual(1);
	live.mount();
	live.release();
	await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 45_000 });
});

test('a first visitor who types before the live slide arrives does not keep the old copy', async ({ page }) => {
	const live = await openOnCopy(page);
	live.mount();
	const title = page.locator('#studio-pane-editor .cs-host .ProseMirror h1').first();
	// Without noWaitAfter a click also waits for any frame load in flight, and this test holds the preview's back.
	await title.click({ noWaitAfter: true });
	await page.keyboard.press('End');
	await page.keyboard.type(' Today');
	await expect(page.locator(COPY)).toHaveCount(0);
	live.release();
	await expect(page.locator(LIVE).contentFrame().locator('h1')).toContainText('Today', { timeout: 45_000 });
});

test('a first visit rotated during the load keeps the copy in its box, and the live slide takes that box @webkit-phone', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const live = await openOnCopy(page);
	live.mount();
	await expect(page.locator('#studio-ssr-shell')).toHaveAttribute('data-handoff', 'chrome');
	const upright = await page.evaluate(() => document.getElementById('ssr-slidebox')?.getBoundingClientRect().width);
	await page.setViewportSize({ width: 844, height: 390 });
	const boxes = () =>
		page.evaluate((sel) => {
			const r = (e: Element | null | undefined) => {
				const b = e?.getBoundingClientRect();
				return b ? [b.x, b.y, b.width, b.height] : null;
			};
			return { copy: r(document.querySelector(sel)), app: r(document.querySelector('[aria-label="Live deck preview"]')) };
		}, COPY);
	// The app's own box and the copy settle on the same place, or the copy has left: never a slide in the wrong box.
	await expect
		.poll(async () => {
			const { copy, app } = await boxes();
			if (!copy) return true;
			return !!app && copy[2] !== upright && copy.every((v, i) => Math.abs(v - app[i]) <= 2);
		})
		.toBe(true);
	live.release();
	await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 45_000 });
	await expect(page.locator(LIVE).contentFrame().locator('h1')).toHaveText('You tell the story. The room gets it.');
});

for (const [what, search, blocked] of [
	['by a lesson link', '?lesson=intro', false],
	['with storage blocked', '', true],
] as const) {
	test(`a first visit ${what} never asks for the copy and still gets a working Studio`, async ({ page }) => {
		const asked: string[] = [];
		page.on('request', (r) => {
			if (/\.slide\.json$/.test(r.url())) asked.push(r.url());
		});
		if (blocked)
			await page.addInitScript(() =>
				Object.defineProperty(window, 'localStorage', {
					get() {
						throw new DOMException('blocked', 'SecurityError');
					},
				}),
			);
		await page.goto(`/studio/${search}`, { waitUntil: 'commit' });
		await expect(page.locator(LIVE).contentFrame().locator('h1, h2').first()).toBeVisible({ timeout: 45_000 });
		await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 45_000 });
		expect(asked).toEqual([]);
	});
}

test('a first visit under reduced motion shows the copy without a fade', async ({ page }) => {
	await page.emulateMedia({ reducedMotion: 'reduce' });
	const live = await openOnCopy(page);
	await expect(page.locator(COPY)).toHaveCSS('transition-property', 'none');
	live.mount();
	live.release();
});

for (const [what, answer] of [
	['is missing', { status: 404, body: '' }],
	['is cut short', { contentType: 'application/json', body: '{"html":' }],
	['never arrives', null],
] as const) {
	test(`a first visit whose copy ${what} starts as it did before`, async ({ page }) => {
		const live = await holdLiveSlide(page);
		await page.route(/\.slide\.json$/, (route) => (answer ? route.fulfill(answer) : undefined));
		const asked = page.waitForRequest(/\.slide\.json$/);
		await page.goto('/studio/', { waitUntil: 'commit' });
		await asked;
		if (answer) expect(await page.evaluate(() => window.__studioFirstSlide)).toBeNull();
		await expect(page.locator('#ssr-slidebox')).toBeVisible();
		await expect(page.locator(COPY)).toHaveCount(0);
		live.mount();
		live.release();
		await expect(page.locator(LIVE).contentFrame().locator('h1')).toHaveText('You tell the story. The room gets it.', { timeout: 45_000 });
		await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 45_000 });
	});
}

test('a first visit whose app never loads keeps the first slide on screen', async ({ page }) => {
	const gaveUp = page.waitForEvent('requestfailed', (r) => r.url().includes('?astro-retry='));
	await page.route(APP, (route) => route.abort());
	await page.goto('/studio/', { waitUntil: 'commit' });
	await gaveUp;
	await expect(page.locator(COPY)).toHaveCSS('opacity', '1');
	await expect(page.locator(COPY).contentFrame().locator('h1')).toHaveText('You tell the story. The room gets it.');
});

test('with the first slide up, the engine is first asked for by the preview beside an editor, and at boot on a phone @crosswidth @gecko @webkit-phone @webkit-tablet', async ({ page }) => {
	// Asked for at boot, the engine's 50 files share the line with the editor's own
	// (engineering/decisions/2026-12-27-studio-first-visit-slide.md § The editor goes before the engine).
	await page.addInitScript(() => {
		const w = window as Window & { __engineAskedBy?: string };
		const real = w.fetch;
		w.fetch = (...args) => {
			if (String(args[0]).endsWith('esm/chunks.json')) w.__engineAskedBy ??= document.querySelector('[aria-label="Live deck preview"]') ? 'preview' : 'boot';
			return real(...args);
		};
	});
	const live = await openOnCopy(page);
	live.mount();
	live.release();
	await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 45_000 });
	const wide = await page.evaluate(() => document.documentElement.dataset.ssrBp === 'wide');
	expect(await page.evaluate(() => (window as Window & { __engineAskedBy?: string }).__engineAskedBy)).toBe(wide ? 'preview' : 'boot');
});

test('moving on while the live fonts are late leaves no placeholder over the slide', async ({ page }) => {
	const live = await openOnCopy(page);
	await page.route(/late-face\.woff2/, () => {}); // never answered
	live.mount();
	live.release();
	// From the moment the live slide shows, it waits on a font that does not come.
	await page.waitForFunction((sel) => {
		const frame = document.querySelector<HTMLIFrameElement>(sel);
		const doc = frame?.contentDocument;
		if (frame?.style.opacity !== '1' || !doc) return false;
		const face = new (doc.defaultView as unknown as { FontFace: typeof FontFace }).FontFace('Late', `url(${location.origin}/late-face.woff2)`);
		doc.fonts.add(face);
		face.load().catch(() => {});
		return true;
	}, LIVE, { timeout: 45_000 });
	await expect(page.locator('#studio-ssr-shell'), 'the wait for the font did not hold').toHaveCount(1);
	await page.getByRole('button', { name: 'Next slide' }).first().click({ noWaitAfter: true });
	await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 5_000 });
	await expect(page.locator(LIVE)).toHaveCSS('opacity', '1');
});

test('fonts that land late re-fade the live slide under the first one, never in view @gecko @webkit-phone', async ({ page }) => {
	const live = await openOnCopy(page);
	let font = () => {};
	const landed = new Promise<void>((done) => (font = done));
	await page.route(/late-face\.woff2/, async (route) => {
		await landed;
		await route.abort();
	});
	// The live slide waits on one more font from the moment it shows, as on a slow line. Every frame after the first slide
	// has gone is checked: the live one must be whole.
	await page.evaluate((sel) => {
		const w = window as unknown as { __bare: number; __held: number; __waiting?: Document };
		w.__bare = w.__held = 0;
		const tick = () => {
			const frame = document.querySelector<HTMLIFrameElement>(sel);
			const doc = frame?.contentDocument;
			if (frame?.style.opacity === '1' && doc && !w.__waiting) {
				w.__waiting = doc;
				const face = new (doc.defaultView as unknown as { FontFace: typeof FontFace }).FontFace('Late', `url(${location.origin}/late-face.woff2)`);
				doc.fonts.add(face);
				face.load().catch(() => {});
			}
			if (w.__waiting?.fonts.status === 'loading') w.__held++;
			if (!document.getElementById('studio-ssr-shell') && frame?.parentElement && getComputedStyle(frame.parentElement).opacity !== '1') w.__bare++;
			requestAnimationFrame(tick);
		};
		tick();
	}, LIVE);
	live.mount();
	live.release();
	// 90 frames is several times the first fade, after which the first slide used to leave.
	await page.waitForFunction(() => (window as unknown as { __held: number }).__held > 90, null, { timeout: 45_000 });
	await expect(page.locator('#studio-ssr-shell'), 'the first slide left while a font was still on its way').toHaveCount(1);
	// The gate's own signal for this case (preview-font-gate.mjs), which the preview answers with a second fade.
	font();
	await page.waitForFunction(() => {
		const doc = (window as unknown as { __waiting: Document }).__waiting;
		if (doc.fonts.status !== 'loaded') return false;
		doc.defaultView?.dispatchEvent(new Event('feybon:fonts-late'));
		return true;
	});
	await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 15_000 });
	expect(await page.evaluate(() => (window as unknown as { __bare: number }).__bare), 'frames with a half-faded live slide and nothing over it').toBe(0);
});

test('an app that never starts offers a reload after 20 s, and one that starts never shows it @crosswidth @webkit-phone @gecko', async ({ page }) => {
	const late = page.locator('.studio-late');
	let reloading = false;
	await page.route(APP, (route) => (reloading ? route.continue() : route.abort()));
	await page.goto('/studio/', { waitUntil: 'commit' });
	await expect(page.locator(COPY)).toHaveCSS('opacity', '1');
	await expect(late).toBeHidden();
	// Its delay is read, then skipped: the bar waits for no real seconds.
	expect(await late.evaluate((el) => { const [a] = el.getAnimations(); const wait = a.effect?.getTiming().delay; a.finish(); return wait; })).toBe(20_000);
	await expect(late).toBeVisible();
	const [bar, box] = await Promise.all([late.boundingBox(), page.locator('#ssr-slidebox').boundingBox()]);
	expect(Math.abs((bar?.y ?? 0) + (bar?.height ?? 0) - ((box?.y ?? 0) + (box?.height ?? 0))), 'the bar is not on the foot of the slide').toBeLessThanOrEqual(1);
	await page.evaluate(() => history.replaceState(null, '', '#kept'));
	// The app stays away until the press has asked for the page. Let in sooner, it starts by itself and takes the bar with it.
	page.on('request', (r) => {
		if (r.isNavigationRequest() && r.frame() === page.mainFrame()) reloading = true;
	});
	await late.getByRole('link', { name: 'Reload' }).click({ noWaitAfter: true });
	// The new page's own live slide: a count of zero shells is also true of the page being replaced.
	await expect(page.locator(LIVE)).toHaveCSS('opacity', '1', { timeout: 45_000 });
	await expect(page.locator('#studio-ssr-shell')).toHaveCount(0);
	expect(await late.evaluate((el) => getComputedStyle(el).display)).toBe('none');
	expect(new URL(page.url()).hash, 'the reload dropped the end of the address').toBe('#kept');
});

test('the reload bar goes by itself when a late app starts, and reloading before that loses nothing @crosswidth @webkit-phone @gecko', async ({ page }) => {
	const live = await openOnCopy(page);
	const late = page.locator('.studio-late');
	const region = page.locator('#studio-ssr-shell + [role="status"]');
	// The region is in the accessibility tree before its text is, so the text's arrival is what a screen reader reads out.
	await expect(region).toMatchAriaSnapshot('- status');
	await expect(region).not.toMatchAriaSnapshot('- status: /still loading/');
	await late.evaluate((el) => el.getAnimations()[0].finish());
	await expect(late).toBeVisible();
	await expect(region).toMatchAriaSnapshot('- status:\n  - text: The Studio is still loading. If nothing changes, reload the page.\n  - link "Reload"');
	// Nothing on the page takes typing while the bar is up, so there is nothing a reload could lose.
	expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('input, textarea, [contenteditable]')].filter((el) => !el.closest('[inert]') && el.checkVisibility()).length)).toBe(0);
	live.mount();
	// The app is up and the engine is still held: the bar goes without anyone touching it, and the slide stays.
	await expect(late).toBeHidden({ timeout: 30_000 });
	await expect(page.locator(COPY)).toHaveCount(1);
	live.release();
	await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 45_000 });
	await expect(late).toBeHidden();
});

test('leaving the preview before the live slide arrives takes the first slide with it', async ({ page }) => {
	const live = await openOnCopy(page);
	live.mount();
	await expect(page.locator('#studio-ssr-shell')).toHaveAttribute('data-handoff', 'chrome');
	// Foundry unmounts the preview, so neither a live slide nor a failure card can come.
	await page.getByRole('button', { name: 'Feybon — workspace launcher' }).click();
	await page.getByRole('menuitem', { name: /^Foundry/ }).click();
	await expect(page.locator('[data-slide-frame]')).toHaveCount(0);
	await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 5_000 });
});

test('a preview that crashes shows its error card, not the first slide, until Try again brings the preview back @crosswidth @gecko @webkit-phone', async ({ page }) => {
	await page.clock.install();
	const live = await openOnCopy(page);
	live.mount();
	await expect(page.locator('#studio-ssr-shell')).toHaveAttribute('data-handoff', 'chrome');
	// A real crash: React goes to take the loader away for the failure card, and the loader is not where React put it.
	await page.locator('[aria-label="Live deck preview"] > .nacre-loader').evaluate((n) => n.remove());
	// Read the moment the card comes, then again right after Try again: soon after, the shell leaves for another reason (its
	// box no longer matches the preview's), and a check that waits would pass without the rule this pins.
	await page.evaluate(() => {
		const w = window as unknown as { __crash?: Promise<unknown> };
		const read = () => { const el = document.getElementById('studio-ssr-shell'); return el && { preview: el.dataset.preview, display: getComputedStyle(el).display }; };
		w.__crash = new Promise((done) => {
			new MutationObserver((_, seen) => {
				const card = document.querySelector('[data-slide-frame] [role=alert]');
				if (!card) return;
				seen.disconnect();
				const crashed = { says: card.textContent, ...read() };
				[...card.querySelectorAll('button')].find((b) => b.textContent === 'Try again')?.click();
				queueMicrotask(() => queueMicrotask(() => done({ crashed, again: read() })));
			}).observe(document.body, { childList: true, subtree: true });
		});
	});
	await page.clock.runFor(31_000);
	expect(await page.evaluate(() => (window as unknown as { __crash: Promise<unknown> }).__crash)).toEqual({
		crashed: { says: expect.stringContaining('The preview hit an unexpected error'), preview: 'crashed', display: 'none' },
		again: { preview: 'ok', display: 'flex' },
	});
	live.release();
	await expect(page.locator(LIVE)).toBeVisible({ timeout: 30_000 });
	await expect(page.locator('[data-slide-frame] [role=alert]')).toHaveCount(0);
});

test('a returning author on slide 2 keeps their slide on screen while the app mounts @crosswidth @webkit-phone @gecko', async ({ page }) => {
	await page.goto('/studio/');
	await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 45_000 });
	await page.getByRole('button', { name: 'Next slide' }).first().click();
	await page.waitForFunction(() => JSON.parse(localStorage.getItem('feybon-studio-saved-slide') || '{}').slideIndex === 1);
	const live = await holdLiveSlide(page);
	await page.reload({ waitUntil: 'commit' });
	await expect(page.locator(COPY)).toBeAttached();
	live.mount();
	await expect(page.locator('#studio-ssr-shell')).toHaveAttribute('data-handoff', 'chrome');
	// The app starts with no slide and then moves to theirs. Once it is there, every chance to drop the copy has passed.
	await expect(page.getByText(/^2\s*\/\s*\d+$/).first()).toBeAttached();
	await expect(page.locator('html[data-ssr-saved-slide] #studio-ssr-shell #ssr-slidebox iframe.ssr-saved-slide')).toBeAttached();
	live.release();
});

test('a returning author whose saved slide is unreadable gets their own slide, never the welcome copy', async ({ page }) => {
	await page.goto('/studio/');
	await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 45_000 });
	await page.getByRole('button', { name: 'Next slide' }).first().click();
	const own = page.locator(LIVE).contentFrame().locator('h1, h2').first();
	await expect(own).not.toHaveText('You tell the story. The room gets it.');
	const theirs = (await own.textContent()) as string;
	// The record is written after the slide has painted; wait for it, then break it.
	await page.waitForFunction(() => JSON.parse(localStorage.getItem('feybon-studio-saved-slide') || '{}').slideIndex === 1);
	await page.evaluate(() => localStorage.setItem('feybon-studio-saved-slide', '{"v":1'));
	const asked: string[] = [];
	page.on('request', (r) => {
		if (/\.slide\.json$/.test(r.url())) asked.push(r.url());
	});
	const live = await holdLiveSlide(page);
	await page.reload({ waitUntil: 'commit' });
	await expect(page.locator('#ssr-slidebox')).toBeVisible();
	expect(await page.evaluate(() => window.__studioFirstSlide)).toBeUndefined();
	await expect(page.locator(COPY)).toHaveCount(0);
	live.mount();
	live.release();
	await expect(page.locator(LIVE).contentFrame().locator('h1, h2').first()).toHaveText(theirs, { timeout: 45_000 });
	expect(asked).toEqual([]);
});

test.describe('with the site worker already in charge', () => {
	test.use({ serviceWorkers: 'allow' });
	test('a first Studio visit after the home page gets the copy, and the next visit does not ask for it', async ({ page }) => {
		const { server, origin, hits } = await serveDist();
		const asked = () => hits.filter((h) => h.endsWith('.slide.json')).length;
		try {
			await page.goto(`${origin}/`);
			await page.waitForFunction(() => navigator.serviceWorker.controller);
			await page.goto(`${origin}/studio/`, { waitUntil: 'commit' });
			await expect.poll(asked).toBe(1);
			await expect(page.locator(LIVE).contentFrame().locator('h1')).toHaveText('You tell the story. The room gets it.', { timeout: 45_000 });
			await expect(page.locator('#studio-ssr-shell')).toHaveCount(0, { timeout: 45_000 });
			await page.reload();
			await expect(page.locator(LIVE).contentFrame().locator('h1')).toHaveText('You tell the story. The room gets it.', { timeout: 45_000 });
			expect(await page.evaluate(() => window.__studioFirstSlide)).toBeUndefined();
			expect(asked()).toBe(1);
		} finally {
			server.close();
		}
	});
});

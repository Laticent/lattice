import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { storagePin } from './storage-pin';
import { expect, gotoStudio, LIVE_PREVIEW, livePreview, setEditorContent, test } from './studio-fixture';

// ── A baked finish glow never changes on a slide the audience can see ─────────────────────────
//
// lib/runtime/glow-bake.mjs draws a radial finish glow with grain on screens under 2x, and glow-apply.mjs puts it on
// a slide only where the change cannot be seen: before the slide's first paint, or off screen. The first version
// swapped it in whenever a bake finished, and the owner saw the slide flicker in Present (2026-12-22).
//
// THE RECORDER. On every animation frame of the Studio page, for every finish layer in every same-origin frame
// (the editor preview and Present's live frame), it notes whether the finish layer shows the baked glow and whether it is
// visible (its frame is laid out, not transparent, and it is inside the frame's viewport). A finish layer whose glow
// changes between two frames in which it was visible both times is a violation.
//
// TWO ARMS. Warm: the pictures are ready before Present opens, so every slide shows the grain from its first paint
// (what a person sees after editing for a while). Cold: Present opens before any picture exists, so the bake finishes
// while slide 1 is on screen; slide 1 keeps the CSS glow, and the slides after it show the grain from their first paint.

const DECK = readFileSync(new URL('../../examples/finish-glow-bake.md', import.meta.url), 'utf8');
const SLIDES = 5;

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Present' });
const presentFrame = (page: Page) => dialog(page).frameLocator('iframe.live');

/** Start the per-frame recorder on the Studio page. Its findings are read with `recorded`. */
function startRecorder(page: Page) {
	return page.evaluate(() => {
		type Rec = { violations: string[]; bakedSeen: number; frames: number };
		const rec: Rec = { violations: [], bakedSeen: 0, frames: 0 };
		(window as unknown as { __glowRec: Rec }).__glowRec = rec;
		const ids = new WeakMap<Element, number>();
		let next = 0;
		const last = new Map<number, { baked: string; visible: boolean }>();
		const frameVisible = (f: HTMLIFrameElement) => f.checkVisibility({ opacityProperty: true, visibilityProperty: true });
		const tick = () => {
			// Scheduled first: a frame torn down mid-read throws (Firefox: "can't access dead object"), and a throw here
			// must not end the recording.
			requestAnimationFrame(tick);
			rec.frames++;
			for (const f of document.querySelectorAll('iframe')) {
				try {
					record(f);
				} catch {
					// a frame being replaced this instant; the next frame reads its successor
				}
			}
		};
		const visibleIn = (f: HTMLIFrameElement, doc: Document, bd: Element) => {
			const r = bd.getBoundingClientRect();
			const vw = doc.defaultView?.innerWidth ?? 0;
			const vh = doc.defaultView?.innerHeight ?? 0;
			const inside = r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw;
			return inside && frameVisible(f) && bd.checkVisibility();
		};
		const record = (f: HTMLIFrameElement) => {
			const doc = f.contentDocument;
			if (!doc) return;
			for (const bd of doc.querySelectorAll('section.finish > .finish-layer')) {
				if (!ids.has(bd)) ids.set(bd, next++);
				const id = ids.get(bd) as number;
				const visible = visibleIn(f, doc, bd);
				const baked = bd.getAttribute('data-glow-baked') ?? '';
				const before = last.get(id);
				if (before?.visible && visible && before.baked !== baked) {
					rec.violations.push(`frame ${rec.frames}: finish layer ${id} in ${f.className || 'iframe'} changed from "${before.baked ? 'baked' : 'css'}" to "${baked ? 'baked' : 'css'}" while visible`);
				}
				if (visible && baked && f.closest('[role="dialog"]')) rec.bakedSeen++;
				last.set(id, { baked, visible });
			}
		};
		requestAnimationFrame(tick);
	});
}

/** Let the recorder see `n` more animation frames, so a change on the slide now showing would be on the record. */
async function framesPass(page: Page, n: number) {
	const start = (await recorded(page)).frames;
	await expect.poll(async () => (await recorded(page)).frames - start, { timeout: 10_000 }).toBeGreaterThanOrEqual(n);
}

const recorded = (page: Page) => page.evaluate(() => (window as unknown as { __glowRec: { violations: string[]; bakedSeen: number; frames: number } }).__glowRec);
// Pictures drawn in the test deck's colors (the Studio's starter deck, open before the test types, has its own).
const storeSize = (page: Page) =>
	page.evaluate(() => {
		const store = (window as unknown as { __feybonGlowStore?: { pics: Map<string, unknown> } }).__feybonGlowStore;
		// A frame showing the test deck (the preview can still show the starter deck for a moment), Present's first:
		// Firefox computes no styles inside the editor preview it hides.
		const titles = ['Nimbus, without rings', 'Halo', 'Atrium', 'Loom', 'Gallery'];
		const frames = [...document.querySelectorAll('[role="dialog"][aria-label="Present"] iframe.live'), ...document.querySelectorAll('iframe.live')] as HTMLIFrameElement[];
		const frame = frames.find((f) => titles.includes(f.contentDocument?.querySelector('h1')?.textContent?.trim() ?? '')) ?? null;
		const bd = frame?.contentDocument?.querySelector('section.finish > .finish-layer');
		if (!store || !bd || !frame?.contentWindow) return 0;
		const accent = frame.contentWindow.getComputedStyle(bd).getPropertyValue('--fin-bake-accent').trim();
		return [...store.pics.keys()].filter((k) => k.includes(`|${accent}|`)).length;
	});
// Present's frame has decoded every picture drawn in the deck's colors (Firefox decodes more slowly than Chromium; a
// slide shown before its picture is decoded keeps the CSS glow, which is correct and not what the warm arm measures).
const presentDecodedAll = (page: Page) =>
	page.evaluate(() => {
		const store = (window as unknown as { __feybonGlowStore?: { pics: Map<string, { glow: string; edge: string }> } }).__feybonGlowStore;
		const frame = document.querySelector('[role="dialog"][aria-label="Present"] iframe.live') as HTMLIFrameElement | null;
		const win = frame?.contentWindow as (Window & { __feybonGlowLocal?: { decoded: Set<string> } }) | null | undefined;
		const bd = frame?.contentDocument?.querySelector('section.finish > .finish-layer');
		if (!store || !win?.__feybonGlowLocal || !bd) return false;
		const accent = win.getComputedStyle(bd).getPropertyValue('--fin-bake-accent').trim();
		const urls = [...store.pics].filter(([k]) => k.includes(`|${accent}|`)).flatMap(([, p]) => [p.glow, p.edge]).filter(Boolean);
		return urls.length > 0 && urls.every((u) => win.__feybonGlowLocal?.decoded.has(u));
	});
// Pictures the editor preview has decoded, so it can show them.
const previewDecoded = (page: Page) =>
	page.evaluate((sel) => ((document.querySelector(sel) as HTMLIFrameElement | null)?.contentWindow as (Window & { __feybonGlowLocal?: { decoded: Set<string> } }) | null)?.__feybonGlowLocal?.decoded.size ?? 0, LIVE_PREVIEW);
const presentBaked = (page: Page) => presentFrame(page).locator('section.finish > .finish-layer[data-glow-baked]');

/** Open the Studio with the recorder running, type the test deck, and wait until the preview has drawn its pictures. */
async function recordDeckDrawn(page: Page) {
	await gotoStudio(page, { query: '?tier=full' });
	await startRecorder(page);
	await setEditorContent(page, DECK);
	await expect.poll(() => storeSize(page), { timeout: 60_000 }).toBe(SLIDES);
}

async function openPresent(page: Page) {
	await page.getByRole('button', { name: 'Present', exact: true }).click();
	await expect(dialog(page)).toBeVisible();
	await expect(presentFrame(page).locator('section.finish > .finish-layer')).toHaveCount(1, { timeout: 40_000 });
}

/** Present opens on the slide under the editor cursor (the last): step back to the first and forward again, letting
 * each slide paint and any bake land. `bakedFrom`: the step from which every slide must show the grain. */
async function walk(page: Page, { bakedFrom }: { bakedFrom: number }) {
	const steps = [...Array(SLIDES - 1).fill('ArrowLeft'), ...Array(SLIDES - 1).fill('ArrowRight')];
	let h1 = await presentFrame(page).locator('h1').first().textContent();
	for (const [i, key] of steps.entries()) {
		await page.keyboard.press(key);
		await expect(presentFrame(page).locator('h1').first()).not.toHaveText(h1 ?? '', { timeout: 20_000 });
		h1 = await presentFrame(page).locator('h1').first().textContent();
		if (i + 1 >= bakedFrom) await expect(presentBaked(page)).toHaveCount(1, { timeout: 20_000 });
		await framesPass(page, 10);
	}
}

/** Once Present has every picture decoded, walk the deck and check the recording: no visible change, grain seen. */
async function walkAndCheck(page: Page) {
	await expect.poll(() => presentDecodedAll(page), { timeout: 30_000 }).toBe(true);
	await walk(page, { bakedFrom: 1 });
	const rec = await recorded(page);
	expect(rec.violations).toEqual([]);
	expect(rec.bakedSeen, `the grain was on screen in Present (recorded ${rec.frames} frames)`).toBeGreaterThan(0);
}

test.describe('finish glow bake: no change on a visible slide', () => {
	// A screen under 2x on the FULL tier: the suite pins the lite tier, where the bake is off by design (a software
	// renderer composites nothing extra), and a headless runner would rate itself lite.
	test.use({ deviceScaleFactor: 1, storageState: storagePin({ tier: false }) });
	// Each arm draws ten pictures (the starter deck's colors and the test deck's) and walks eight slides; Firefox draws
	// them more slowly than Chromium.
	test.describe.configure({ timeout: 180_000 });

	// Each arm once per engine: desktop (Chromium) and Gecko run the `@gecko` copy; WebKit tablet runs its own (desktop
	// drops every `@webkit` title).
	for (const tag of ['@gecko', '@webkit-tablet']) {
	test(`${tag} warm: pictures drawn while editing; every Present slide after the first shows the grain from its first paint`, async ({ page }) => {
		await gotoStudio(page, { query: '?tier=full' });
		await setEditorContent(page, DECK);
		// One picture per finish and color mix in the deck; the editor preview draws them while idle.
		await expect.poll(() => storeSize(page), { timeout: 60_000 }).toBe(SLIDES);
		await startRecorder(page);
		await openPresent(page);
		// Slide 1 too: Present decodes its picture while its frame is still hidden, so the first slide shows the grain.
		await expect(presentBaked(page)).toHaveCount(1, { timeout: 20_000 });
		// The drawing ran in the bake's worker, off the page's main thread.
		expect(page.workers().some((w) => w.url().endsWith('/feybon-glow-bake.js'))).toBe(true);
		await walkAndCheck(page);
	});

	test(`${tag} an edit of the slide on screen keeps its glow while it waits for its picture`, async ({ page }) => {
		// The preview shows the last slide (the caret ends there) with the CSS glow, before any picture exists.
		await recordDeckDrawn(page);
		// Its picture is drawn and decoded in the preview: the slide on screen holds its CSS glow until it leaves view.
		await expect.poll(() => previewDecoded(page), { timeout: 30_000 }).toBeGreaterThan(0);
		const layer = livePreview(page).locator('section.finish > .finish-layer');
		await expect(layer).not.toHaveAttribute('data-glow-baked', /./);
		// Type into that slide: the host swaps it in place, and the replacement finish layer must not take the picture in view.
		await page.keyboard.type(' Still held.');
		await expect(livePreview(page).locator('section.finish')).toContainText('Still held.', { timeout: 20_000 });
		await framesPass(page, 30);
		await expect(layer).not.toHaveAttribute('data-glow-baked', /./);
		expect((await recorded(page)).violations).toEqual([]);
	});

	test(`${tag} a drop to Lite keeps the grain on the slide being edited`, async ({ page }) => {
		await recordDeckDrawn(page);
		await expect.poll(() => previewDecoded(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(SLIDES);
		// Away and back: the slide is written again with its picture ready, so it shows the grain.
		const slide = livePreview(page).locator('section.finish');
		const title = (await slide.locator('h1').textContent()) ?? '';
		await page.keyboard.press('ControlOrMeta+Home');
		await expect(slide.locator('h1')).not.toHaveText(title, { timeout: 20_000 });
		await page.keyboard.press('ControlOrMeta+End');
		await expect(slide.locator('h1')).toHaveText(title, { timeout: 20_000 });
		const layer = slide.locator('> .finish-layer');
		await expect(layer).toHaveAttribute('data-glow-baked', /./, { timeout: 20_000 });
		// What a late measurement or the person's choice does (src/lib/device-tier.ts `apply`).
		await page.evaluate(() => document.documentElement.setAttribute('data-device-tier', 'lite'));
		await page.keyboard.type(' Still grained.');
		await expect(slide).toContainText('Still grained.', { timeout: 20_000 });
		await framesPass(page, 30);
		await expect(layer).toHaveAttribute('data-glow-baked', /./);
		expect((await recorded(page)).violations).toEqual([]);
	});

	test(`${tag} cold: Present opens before any picture exists; slide 1 keeps its glow while it shows, the next slides get the grain`, async ({ page }) => {
		// Let the editor preview finish, then empty the shared store: Present opens with nothing drawn, and only its own
		// bake, finishing while slide 1 shows, fills it again. (The preview bakes on its own edits, not on a timer.)
		await recordDeckDrawn(page);
		await page.evaluate(() => {
			delete (window as unknown as { __feybonGlowStore?: unknown }).__feybonGlowStore;
		});
		await openPresent(page);
		// Wait until the pictures exist, with slide 1 on screen the whole time.
		await expect.poll(() => storeSize(page), { timeout: 60_000 }).toBeGreaterThan(0);
		// Present's own bake draws slide 1's finish and every other radial finish in the stylesheet, in the same colors,
		// and decodes them ahead, so the slides after the first show the grain from their first paint.
		await expect.poll(() => storeSize(page), { timeout: 60_000 }).toBe(SLIDES);
		await walkAndCheck(page);
	});
	}
});

// A sharp screen keeps the CSS glow: nothing bakes at 2x and up (the iPad and iPhone look is today's, by design).
test.describe('finish glow bake: sharp screens keep the CSS glow', () => {
	test.use({ deviceScaleFactor: 2, storageState: storagePin({ tier: false }) });
	test.describe.configure({ timeout: 120_000 });

	test('@gecko at 2x nothing bakes, in the preview or Present', async ({ page }) => {
		await gotoStudio(page, { query: '?tier=full' });
		await startRecorder(page);
		expect(await page.evaluate(() => window.devicePixelRatio)).toBeGreaterThanOrEqual(2);
		await setEditorContent(page, DECK);
		await expect(page.locator('iframe.live').first()).toBeAttached();
		await openPresent(page);
		// Let the preview and Present settle past the bake's idle delay, then nothing may have been drawn or shown.
		await framesPass(page, 240);
		expect(await page.evaluate(() => (window as unknown as { __feybonGlowStore?: { pics: Map<string, unknown> } }).__feybonGlowStore?.pics.size ?? 0)).toBe(0);
		await expect(presentFrame(page).locator('section.finish > .finish-layer[data-glow-baked]')).toHaveCount(0);
	});
});

import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { framesPass, previewDecoded, recorded, recordGlows } from './glow-recorder';
import { storagePin } from './storage-pin';
import { expect, gotoStudio, livePreview, test } from './studio-fixture';

// ── A first visit builds finish glows only for a device that turns out FULL (#4590) ───────────
//
// Each baked glow is about 8 MB unpacked. A first visit has no saved tier, so the first slide is written before the tier is
// known; it used to bake regardless, about 100 MB on a device that then read LITE. The frame now asks the page
// (lib/runtime/glow-bake-lazy.mjs `hostAllows`, src/lib/device-gate.ts) and waits for the decision.
//
// HARD RULE #32: the runner's machine never decides. Each test fakes the signals the tier reads. The LITE arm waits for the
// saved tier, which lands only after every measurement, so "no glow" is read after the moment the bake was wrongly run.

// At 1x: a sharper screen never bakes, and the tablet project is one.
test.use({ deviceScaleFactor: 1, storageState: storagePin({ tier: false }) });

type Fake = { cores?: number; gpu?: string; store?: Record<string, string> };
const FAST_GPU = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 Direct3D11 vs_5_0 ps_5_0)';
// Ranked slow at every screen size; most old chips are ranked slow only on a large screen.
const SLOW_GPU = 'ANGLE (Intel, Intel(R) HD Graphics 4000 Direct3D11 vs_5_0 ps_5_0)';

async function device(page: Page, { cores = 8, gpu = FAST_GPU, store = {} }: Fake = {}) {
	await page.addInitScript((f) => {
		Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => f.cores });
		Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 8 });
		// The whole context, not only its name: Firefox on a runner has no WebGL at all.
		const gl = { getParameter: () => f.gpu, getExtension: (n: string) => (n === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null) };
		const real = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown;
		HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...a: unknown[]) {
			return a[0] === 'webgl' ? gl : real.apply(this, a);
		} as typeof HTMLCanvasElement.prototype.getContext;
		// No long tasks to read, as in Safari and Firefox: the boot probe would measure this machine.
		Object.defineProperty(PerformanceObserver, 'supportedEntryTypes', { get: () => [] });
		// Fresh by the page's own clock: a fast CPU, already measured.
		localStorage.setItem('feybon-device-cpu', JSON.stringify({ score: 200, at: Date.now() }));
		for (const [k, v] of Object.entries(f.store)) localStorage.setItem(k, v);
	}, { cores, gpu, store });
}

const glowImages = (page: Page) => page.evaluate(() => (window as unknown as { __feybonGlowStore?: { pics: Map<string, unknown> } }).__feybonGlowStore?.pics.size ?? 0);
const savedTier = (page: Page) => page.evaluate(() => localStorage.getItem('feybon-device-tier'));

/** Every bake file the page asks for, from here on. */
function bakeRequests(page: Page): string[] {
	const urls: string[] = [];
	page.on('request', (r) => {
		if (/feybon-glow-bake/.test(r.url())) urls.push(r.url());
	});
	return urls;
}

/** The tier is saved just before the page answers the frame: wait for that answer too, or a wrong yes could bake later. */
async function expectNoGlow(page: Page, bakeFiles: string[]) {
	const mayBake = await page.evaluate(() => (window as unknown as { __feybonGlowGate?: () => boolean | Promise<boolean> }).__feybonGlowGate?.());
	expect(bakeFiles).toEqual([]);
	expect(await glowImages(page)).toBe(0);
	expect(mayBake).toBe(false);
}

const LITE: [string, Fake][] = [
	['few cores', { cores: 2 }], // not in Safari, which reports a fixed count
	['@gecko a slow graphics chip, known only once it is ranked', { gpu: SLOW_GPU }],
	['@webkit-tablet a slow graphics chip, known only once it is ranked', { gpu: SLOW_GPU }],
	['the person chose Lite', { store: { 'feybon-device-tier-override': 'lite' } }],
];
for (const [why, fake] of LITE) {
	test(`a first visit on a LITE device loads and builds no glow: ${why}`, async ({ page }) => {
		const bakeFiles = bakeRequests(page);
		await device(page, fake);
		await gotoStudio(page);
		await expect(livePreview(page).locator('section.finish > .finish-layer').first()).toBeAttached();
		await expect.poll(() => savedTier(page), { timeout: 30_000 }).toBe('lite');
		await expectNoGlow(page, bakeFiles);
	});
}

// Each engine asks: Safari has no idle callback, so its wait takes another path (device-gate.ts `whenIdle`).
for (const tag of ['@gecko', '@webkit-tablet']) {
	test(`${tag} a first visit on a FULL device still builds its glows, and none changes on the slide on screen`, async ({ page }) => {
		await device(page);
		await page.addInitScript(recordGlows);
		await gotoStudio(page);
		await expect.poll(() => savedTier(page), { timeout: 30_000 }).toBe('full');
		await expect.poll(() => glowImages(page), { timeout: 30_000 }).toBeGreaterThan(0);
		// Decoded, so the preview could show it, and the slide on screen still wears the glow it was first painted with.
		await expect.poll(() => previewDecoded(page), { timeout: 30_000 }).toBeGreaterThan(0);
		await framesPass(page, 30);
		const layer = livePreview(page).locator('section.finish > .finish-layer').first();
		await expect(layer).toBeInViewport();
		await expect(layer).not.toHaveAttribute('data-glow-baked', /./);
		expect((await recorded(page)).violations).toEqual([]);
	});
}

// The Playground answers with the same gate (src/pages/playground.astro).
const FINISH_DECK = readFileSync(new URL('../../examples/finish-glow-bake.md', import.meta.url), 'utf8');
for (const [tier, fake] of [['lite', { cores: 2 }], ['full', {}]] as [string, Fake][]) {
	test(`the Playground's first visit follows the same rule: ${tier}`, async ({ page }) => {
		const bakeFiles = bakeRequests(page);
		await device(page, { ...fake, store: { 'feybon-docs-pg-source': FINISH_DECK } });
		await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
		await expect(page.frameLocator('.pg-preview-wrap iframe').first().locator('section.finish > .finish-layer').first()).toBeAttached({ timeout: 30_000 });
		await expect.poll(() => savedTier(page), { timeout: 30_000 }).toBe(tier);
		if (tier === 'lite') await expectNoGlow(page, bakeFiles);
		else await expect.poll(() => glowImages(page), { timeout: 30_000 }).toBeGreaterThan(0);
	});
}

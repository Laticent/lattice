import type { Page } from '@playwright/test';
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

test.use({ storageState: storagePin({ tier: false }) });

type Fake = { cores?: number; gpu?: string; store?: Record<string, string> };
const FAST_GPU = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 Direct3D11 vs_5_0 ps_5_0)';
// Ranked slow at every screen size; most old chips are ranked slow only on a large screen.
const SLOW_GPU = 'ANGLE (Intel, Intel(R) HD Graphics 4000 Direct3D11 vs_5_0 ps_5_0)';

async function device(page: Page, { cores = 8, gpu = FAST_GPU, store = {} }: Fake = {}) {
	await page.addInitScript((f) => {
		Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => f.cores });
		Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 8 });
		const real = WebGLRenderingContext.prototype.getParameter;
		WebGLRenderingContext.prototype.getParameter = function (p: number) {
			return p === 0x9246 || p === this.RENDERER ? f.gpu : real.call(this, p);
		};
		// No long tasks to read, as in Safari and Firefox: the boot probe would measure this machine.
		Object.defineProperty(PerformanceObserver, 'supportedEntryTypes', { get: () => [] });
		// Fresh by the page's own clock: a fast CPU, already measured.
		localStorage.setItem('feybon-device-cpu', JSON.stringify({ score: 200, at: Date.now() }));
		for (const [k, v] of Object.entries(f.store)) localStorage.setItem(k, v);
	}, { cores, gpu, store });
}

const glowImages = (page: Page) => page.evaluate(() => (window as unknown as { __feybonGlowStore?: { pics: Map<string, unknown> } }).__feybonGlowStore?.pics.size ?? 0);
const savedTier = (page: Page) => page.evaluate(() => localStorage.getItem('feybon-device-tier'));

const LITE: [string, Fake][] = [
	['few cores', { cores: 2 }],
	['a slow graphics chip, known only once it is ranked', { gpu: SLOW_GPU }],
	['the person chose Lite', { store: { 'feybon-device-tier-override': 'lite' } }],
];
for (const [why, fake] of LITE) {
	test(`a first visit on a LITE device loads and builds no glow: ${why}`, async ({ page }) => {
		const bakeFiles: string[] = [];
		page.on('request', (r) => {
			if (/feybon-glow-bake/.test(r.url())) bakeFiles.push(r.url());
		});
		await device(page, fake);
		await gotoStudio(page);
		await expect(livePreview(page).locator('section.finish > .finish-layer').first()).toBeAttached();
		await expect.poll(() => savedTier(page), { timeout: 30_000 }).toBe('lite');
		expect(bakeFiles).toEqual([]);
		expect(await glowImages(page)).toBe(0);
	});
}

test('a first visit on a FULL device still builds its glows', async ({ page }) => {
	await device(page);
	await gotoStudio(page);
	await expect.poll(() => savedTier(page), { timeout: 30_000 }).toBe('full');
	await expect.poll(() => glowImages(page), { timeout: 30_000 }).toBeGreaterThan(0);
});

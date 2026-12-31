import type { Page } from '@playwright/test';
import { storagePin } from './storage-pin';
import { expect, test } from './studio-fixture';

// A spec about the device tier: no pinned tier (e2e/storage-pin.ts), so the live tier decides; toasts stay logged.
test.use({ storageState: storagePin({ tier: false, deck: false }) });

// The System diagnostic panel (docs/src/components/site/SystemOverlay*.tsx) on the real Studio, on every
// engine and width: Chromium at desktop and mobile (@crosswidth) and at tablet width from the desktop
// project, Playwright's WebKit engine with a phone and a tablet profile (not a real device), and Gecko. Design:
// engineering/decisions/2026-11-12-device-capability-tiers.md §5.
//
// HARD RULE #32: the runner's own hardware never decides a result. The CI browser draws in software, so
// an unpinned Studio reads as Lite there and may read as Full on a laptop; every assertion on an EXACT
// tier pins it with `?tier=`. Unpinned, the test asserts only that some tier and some reason are shown.
// The clipboard is stubbed in the page (permissions differ per engine), and every wait is on what the
// panel shows, never a duration.

const PANEL = '[data-testid="system-overlay"]';

/** The value cell of the panel row labeled `label`. */
const rowValue = (page: Page, label: string) =>
	page
		.locator(`${PANEL} dt`)
		.filter({ hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) })
		.locator('xpath=following-sibling::dd[1]');

/** Record what the panel copies, on any engine, without the clipboard permission. */
async function stubClipboard(page: Page): Promise<void> {
	await page.addInitScript(() => {
		const w = window as unknown as { __copied?: string };
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: {
				writeText: async (text: string) => {
					w.__copied = text;
				},
			},
		});
	});
}

/**
 * Hold the speed test at "not run". The Studio runs the same test by itself once the first slide is up and the page is
 * idle, and the panel shows that saved score, so on a slow runner the row already read "35 units" (job 163849442873). It
 * never runs by itself for a visitor who asked to save data (device-tier.ts `probeAllowed`), so visit as one.
 */
async function noSpeedTestByItself(page: Page): Promise<void> {
	await page.addInitScript(() => {
		Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true, addEventListener() {}, removeEventListener() {} } });
	});
}

async function checkPanel(page: Page): Promise<void> {
	const panel = page.locator(PANEL);
	await expect(panel).toBeVisible();
	await expect(panel).toHaveCount(1);
	// Opaque: WebKit does not blur an iframe under a translucent panel, so the slide's text read through a
	// 95% background. Every engine reports an opaque color as rgb(), a translucent one with an alpha.
	expect(await panel.evaluate((e) => getComputedStyle(e).backgroundColor)).toMatch(/^rgb\(\d+, \d+, \d+\)$/);

	// Pinned: the exact tier, labeled as pinned so a screenshot is never mistaken for detection.
	await expect(rowValue(page, 'Tier')).toHaveText('Full (pinned by ?tier=)');
	await expect(rowValue(page, 'Browser')).not.toHaveText('');
	await expect(rowValue(page, 'Graphics')).not.toHaveText('');
	for (const f of ['Web Workers', 'IndexedDB storage', 'CSS :has()', 'CSS container queries', 'structuredClone()']) {
		await expect(rowValue(page, f)).toHaveText('Supported');
	}

	// Both actions sit outside the scroll area, so they are fully on screen at every width: not clipped by
	// the panel's scrolling list (which a bounding box cannot see) nor by the viewport.
	for (const name of ['Run speed test', 'Copy report']) {
		await expect(panel.getByRole('button', { name })).toBeInViewport({ ratio: 1 });
	}

	// The speed test fills its row with a count of work units.
	await expect(rowValue(page, 'Speed test')).toHaveText('Not run yet');
	await panel.getByRole('button', { name: 'Run speed test' }).click();
	await expect(rowValue(page, 'Speed test')).toHaveText(/^\d+ units$/);

	// Copy report hands over the whole panel as text, with the speed test it just ran.
	await panel.getByRole('button', { name: 'Copy report' }).click();
	await expect(panel.getByRole('button', { name: 'Copied' })).toBeVisible();
	const copied = await page.evaluate(() => (window as unknown as { __copied?: string }).__copied ?? '');
	expect(copied.split('\n').slice(0, 4)).toEqual(['Feybon system report', '', 'Tier:', '  Tier: Full (pinned by ?tier=)']);
	expect(copied).toMatch(/\n {2}Speed test: \d+ units\n/);
	expect(copied).toContain('Required features:\n  Web Workers: Supported');
}

test('@crosswidth @webkit-phone @webkit-tablet @gecko the System panel shows the device, runs the speed test and copies a report', async ({ page }, testInfo) => {
	await stubClipboard(page);
	await noSpeedTestByItself(page);
	await page.goto('/studio/?system&tier=full', { waitUntil: 'domcontentloaded' });
	await checkPanel(page);

	// The tablet project runs only @visual and @a11y, so the tablet width is driven from desktop.
	if (testInfo.project.name === 'desktop') {
		await page.setViewportSize({ width: 820, height: 1180 });
		await page.reload({ waitUntil: 'domcontentloaded' });
		await checkPanel(page);
	}
});

test('@crosswidth @webkit-phone @webkit-tablet @gecko unpinned, the System panel names a tier and why', async ({ page }) => {
	await page.goto('/studio/?system', { waitUntil: 'domcontentloaded' });
	// Which tier depends on the machine running the test, so only its shape is asserted (HARD RULE #32).
	await expect(rowValue(page, 'Tier')).toHaveText(/^(Full|Lite|Unsupported)$/);
	await expect(page.locator(`${PANEL} dt`).filter({ hasText: /^Why$/ }).first()).toBeVisible();
	await expect(page.locator(`${PANEL} [data-tier]`)).toHaveAttribute('data-tier', /^(full|lite|unsupported)$/);
});

test('@crosswidth @webkit-phone @webkit-tablet @gecko the Storage overlay shares the island, and the System panel code stays unloaded until asked for', async ({ page }) => {
	const panelChunks: string[] = [];
	page.on('request', (r) => {
		if (/SystemOverlayPanel/.test(r.url())) panelChunks.push(r.url());
	});
	await page.goto('/studio/?storage', { waitUntil: 'domcontentloaded' });
	// The Storage overlay mounts from the same island as the System gate (SiteDiagnostics.tsx), in the
	// same render; once it is visible, a System import would already have been requested.
	await expect(page.locator('#feybon-storage-overlay')).toBeVisible();
	await expect(page.locator(PANEL)).toHaveCount(0);
	expect(panelChunks).toEqual([]);

	// Turning the panel on loads exactly one chunk for it.
	await page.goto('/studio/?system=1&tier=lite', { waitUntil: 'domcontentloaded' });
	await expect(rowValue(page, 'Tier')).toHaveText('Lite (pinned by ?tier=)');
	expect(panelChunks).toHaveLength(1);
});

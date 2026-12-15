import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, type Locator, type Page, test } from '@playwright/test';

// THE CONTROLS CANNOT DRIFT QUIETLY (lib/ui/README.md). The owner asked, 2026-12-14: "how do we prevent
// drift if we upgrade radixui?" The Studio draws its controls with Tailwind classes over the shared
// control layer; the exported player wears the same layer in plain CSS, with no React or Radix. This
// spec renders the same control in both, light and dark, and pixel-compares them with
// tools/pixel-check.js `pngDiff`:
//
//   button   the player's real view tabs and notes button   vs  ui/button.tsx (ghost, pressed, outline)
//   toolbar  the layer's `.lx-ctl-bar` inside the player     vs  ui/toolbar.tsx
//   menu     the layer's `.lx-ctl-menu` inside the player    vs  ui/dropdown-menu.tsx on Radix, a row highlighted
//   view-menu  the player's REAL View picker, opened from the   vs  the same, with a label and radio rows
//            keyboard in an exported --lenses file (#4063), and its checked row alone (view-menu-row)
//
// The player ships the menu chunk for its View picker (#4063). The `menu` arm draws the layer's plain rows in a
// player; the `view-menu` arm opens the picker a --lenses file draws and clones the open menu, its markup as drawn,
// to a whole pixel. What a Radix release can break is the Studio side: the menu row's highlight keys on Radix's `data-highlighted`, the panel's
// placement on its popper, so a renamed attribute or changed markup turns a pair red here instead of drifting.
//
// Both sides draw the same glyphs: the spec copies each player button's own icon and label into the Studio
// button before it shoots. Both pages paint the same palette (indaco, the demo deck's theme).

const REPO = path.resolve(process.cwd(), '..');

// Compare CODE, not the renderer's text mode. A hosted runner's Chromium draws LCD (subpixel, colored-fringe) text
// in an uncomposited layer and grayscale text in a composited one, so the Studio's buttons and the player's (which
// sit in a fixed, composited host here) came out in two different antialiasing modes on CI with identical glyphs:
// 3-5% of every text pair differed (run 49442530426). Grayscale everywhere, and fractional glyph advances as the
// player-parity project pins them (playwright.config.ts), take the machine's text settings out of the comparison.
test.use({ launchOptions: { args: ['--disable-lcd-text', '--font-render-hinting=none'] } });
const PALETTE = 'indaco';
// A pixel differs when a channel moves by more than this (of 255): absorbs glyph-edge antialiasing between
// two documents, never a changed fill, border, radius or ring (each moves whole runs of pixels by far more).
const TOLERANCE = 24;
// At most this share of a control's pixels may differ. Measured green worst case 0.05% (a focus ring's glyph edges); a 2px
// radius change on one button moves 0.95%, so 0.2% holds 4x the noise and still catches it.
const MAX_SHARE = 0.002;

// pixel-check's own compare, from its dependency-free module (tools/pixel-check.js re-exports it): loading
// pixel-check.js itself drags its renderer chain into the test runner's loader.
const { pngDiff } = createRequire(import.meta.url)(path.join(REPO, 'tools/lib/png-diff.js')) as {
	pngDiff: (a: Buffer, b: Buffer, o: { tolerance: number; diffPng?: string }) => { pixels: number; total: number; note?: string };
};

let playerUrl = '';
let lensUrl = '';
let liftShadow = '';

test.beforeAll(async () => {
	const dir = mkdtempSync(path.join(os.tmpdir(), 'control-parity-'));
	const out = path.join(dir, 'player-controls.html');
	execFileSync(process.execPath, [path.join(REPO, 'lattice.js'), path.join(REPO, 'examples/player-controls.md'), '--player', '-o', out], { stdio: 'pipe' });
	playerUrl = pathToFileURL(out).href;
	// A --lenses file of the lens test deck (indaco, the same palette): its player draws the View picker.
	const lensOut = path.join(dir, 'lens-export.html');
	execFileSync(process.execPath, [path.join(REPO, 'lattice.js'), path.join(REPO, 'examples/lens-export.md'), lensOut, '--player', '--lenses', 'full,board'], { stdio: 'pipe' });
	lensUrl = pathToFileURL(lensOut).href;
	const { CONTROL_VALUES } = await import(pathToFileURL(path.join(REPO, 'lib/ui/controls.generated.mjs')).href);
	liftShadow = CONTROL_VALUES['--ctl-shadow-lg'];
});

async function settle(page: Page): Promise<void> {
	await page.evaluate(() => document.fonts.ready.then(() => undefined));
	await page.mouse.move(1, 1);
	await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

// Keyboard focus, asserted: a Tab press makes the last interaction a keyboard one, so the focus that
// follows matches :focus-visible on both sides (the ring and the outline are part of the look compared).
async function keyboardFocus(page: Page, selector: string): Promise<void> {
	await page.keyboard.press('Tab');
	await page.locator(selector).first().evaluate((el) => (el as HTMLElement).focus());
	await expect.poll(() => page.locator(selector).first().evaluate((el) => el.matches(':focus-visible'))).toBe(true);
}

async function openPlayer(page: Page, mode: 'light' | 'dark'): Promise<void> {
	await page.goto(playerUrl);
	await expect(page.locator('html')).toHaveClass(/\blp-js\b/);
	if (mode === 'dark') {
		await page.locator('#lp-mode').click();
		await expect(page.locator('html')).toHaveAttribute('data-lp-scheme', 'dark');
	}
	await page.evaluate(() => {
			const host = document.createElement('div');
			host.style.cssText = 'position:fixed;left:24px;top:64px;z-index:999;display:flex;flex-direction:column;align-items:flex-start;gap:16px';
			// The player's own buttons, cloned (its markup, its shipped CSS) onto the surfaces they sit on, at a whole
			// pixel, in the bar's ink (`.lx-ctl` inherits its color, as the Studio's Button does). The bar centers the
			// real ones after a title of any width, so their x is fractional and their glyph antialiasing would differ
			// from any twin's for that reason alone. No look can hide in the bar's context: checkControlLayer keeps
			// every look property out of the player's own rules.
			const clone = (sel: string, proof: string) => {
				const b = document.querySelector(sel)?.cloneNode(true) as HTMLElement;
				b.removeAttribute('id');
				b.setAttribute('data-proof', proof);
				return b.outerHTML;
			};
			const seg = (inner: string) => `<div class="lp-seg lx-ctl-group" style="display:inline-flex;padding:12px;border:0;border-radius:0;color:var(--text-body)">${inner}</div>`;
			host.innerHTML =
				seg(clone('[data-lp-btn="read-slides"]', 'button-ghost')) +
				seg(clone('[data-lp-btn="present"]', 'button-pressed')) +
				`<div style="display:inline-flex;padding:12px;background:var(--bg);color:var(--text-body)">${clone('#lp-notes-btn', 'button-outline')}</div>` +
				seg(clone('[data-lp-btn="read-slides"]', 'button-focus')) +
				// The layer's toolbar and menu, from the bar and menu chunks the player ships.
				'<div style="background:var(--bg);color:var(--text-body);width:480px;padding:12px;box-sizing:border-box">' +
				'<div class="lx-ctl-bar" data-proof="toolbar"><button class="lx-ctl" data-variant="ghost" data-size="sm">Present</button><button class="lx-ctl" data-variant="ghost" data-size="sm">Read · Slides</button></div></div>' +
				'<div style="background:var(--bg);color:var(--text-body);padding:12px;font-family:var(--font-body)">' +
				'<div class="lx-ctl-menu" data-proof="menu" role="menu"><div class="lx-ctl-item" role="menuitem" tabindex="-1" data-highlighted="">Present</div><div class="lx-ctl-item" role="menuitem" tabindex="-1">Read · Slides</div><div class="lx-ctl-item" role="menuitem" tabindex="-1" data-disabled="">Read · Article</div></div></div>';
			document.body.append(host);
	});
	await settle(page);
}

// The player's View picker as a reader meets it: the --lenses file posts its views, the player draws View, and
// ArrowDown on the trigger opens the menu with the current view highlighted and focused. The open menu is then cloned,
// as drawn, onto the surface it sits on at a whole pixel (its real spot is right-aligned to a fractional trigger), and
// its highlighted row takes keyboard focus, as the Studio's does.
async function openLensMenu(page: Page, mode: 'light' | 'dark'): Promise<Locator> {
	await page.goto(lensUrl);
	const frame = page.frameLocator('#lh-frame');
	const trigger = frame.locator('#lp-bar > #lp-view > #lp-view-btn');
	await expect(trigger).toBeVisible();
	if (mode === 'dark') {
		await frame.locator('#lp-mode').click();
		await expect(frame.locator('html')).toHaveAttribute('data-lp-scheme', 'dark');
	}
	await page.keyboard.press('Tab');
	await trigger.focus();
	await page.keyboard.press('ArrowDown');
	const row = frame.locator('#lp-view-menu [role="menuitemradio"][aria-checked="true"]');
	await expect(row).toHaveAttribute('data-highlighted', '');
	await expect.poll(() => row.evaluate((el) => el === document.activeElement)).toBe(true);
	await frame.locator('#lp-view-menu').evaluate((menu) => {
		const host = document.createElement('div');
		host.style.cssText = 'position:fixed;left:24px;top:240px;z-index:999;background:var(--bg);color:var(--text-body);padding:12px;font-family:var(--font-body)';
		const clone = menu.cloneNode(true) as HTMLElement;
		clone.removeAttribute('id');
		clone.setAttribute('data-proof', 'view-menu');
		host.append(clone);
		document.body.append(host);
	});
	await page.keyboard.press('Escape');
	await expect(frame.locator('#lp-view-menu')).toBeHidden();
	await page.keyboard.press('Tab');
	const proof = frame.locator('[data-proof="view-menu"]');
	await proof.locator('[data-highlighted]').evaluate((el) => (el as HTMLElement).focus());
	await expect.poll(() => proof.locator('[data-highlighted]').evaluate((el) => el.matches(':focus-visible'))).toBe(true);
	await page.evaluate(() => document.fonts.ready.then(() => undefined));
	return proof;
}

// The checked row alone, so a row-sized change (its dot gone or moved) is a large share of what is compared.
const checkedRow = (menu: Locator): Locator => menu.locator('[data-highlighted]');

async function openStudio(page: Page, mode: 'light' | 'dark', icons: Record<string, string>): Promise<void> {
	// The site's faces are `font-display: optional` (src/styles/fonts.css): a load that misses the block
	// period keeps the metric-matched fallback for the page's life. That is the Studio's loading policy,
	// not its control styling, and it is a race, so pin it: register the site's OWN Outfit file, from its
	// bytes, before the page's first paint (a face built from bytes has no network wait), then reload.
	await page.goto(`/proto/controls/?palette=${PALETTE}&mode=${mode}`);
	const face = await page.evaluate(() => {
		for (const sheet of document.styleSheets) {
			for (const rule of sheet.cssRules) {
				if (rule instanceof CSSFontFaceRule && rule.style.getPropertyValue('font-family').replace(/["']/g, '') === 'Outfit')
					return { src: rule.style.getPropertyValue('src'), weight: rule.style.getPropertyValue('font-weight') };
			}
		}
		return null;
	});
	expect(face, 'the site declares an Outfit face').not.toBeNull();
	const fontUrl = new URL((face?.src.match(/url\("?([^")]+)"?\)/) ?? [])[1] ?? '', page.url()).href;
	const bytes = await (await page.request.get(fontUrl)).body();
	await page.addInitScript(
		({ b64, weight }) => {
			const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
			document.fonts.add(new FontFace('Outfit', bin.buffer, { weight, display: 'block' }));
		},
		{ b64: bytes.toString('base64'), weight: face?.weight ?? '100 900' },
	);
	await page.reload();
	await expect(page.locator('[data-proof="toolbar"]')).toBeVisible();
	// The player's own icon + label into each Studio twin, so both draw the same glyphs.
	await page.evaluate((html) => {
		for (const [proof, inner] of Object.entries(html)) {
			const el = document.querySelector(`[data-proof="${proof}"]`);
			if (el) el.innerHTML = inner;
		}
	}, icons);
	await settle(page);
}

// The element's exact box (grown by `pad` for a focus ring drawn outside it), not Locator.screenshot's: that
// rounds a fractional CSS position OUTWARD (the player's tab sits at y = 7.5), adding a row the other side does
// not have. At deviceScaleFactor 2 every half-pixel box lands on whole device pixels.
async function shot(el: Locator, pad = 0): Promise<Buffer> {
	// Settle first: the Studio's Button eases its padding when the icon goes in, and the menu zooms in on open.
	await el.page().evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)).then(() => undefined));
	const box = await el.boundingBox();
	if (!box) throw new Error('control not on screen');
	return el.page().screenshot({ clip: { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad }, animations: 'disabled', caret: 'hide' });
}

// A focus ring reaches 4px outside its control (a 2px outline, 2px out); both wrappers pad 12px.
const RING_PAD = 6;
const STATIC = ['button-ghost', 'button-pressed', 'button-outline', 'toolbar'] as const;

for (const mode of ['light', 'dark'] as const) {
	test(`the player's controls match the Studio's, pixel for pixel (${mode}) @smoke`, async ({ browser }, testInfo) => {
		const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2, colorScheme: mode });
		const player = await ctx.newPage();
		await openPlayer(player, mode);
		const icons = await player.evaluate(() => {
			const inner = (sel: string) => document.querySelector(sel)?.innerHTML ?? '';
			return { 'button-ghost': inner('[data-lp-btn="read-slides"]'), 'button-pressed': inner('[data-lp-btn="present"]'), 'button-outline': inner('#lp-notes-btn'), 'button-focus': inner('[data-lp-btn="read-slides"]') };
		});
		// States with no Studio twin, checked on the REAL player against the layer: a pressed outline toggle takes the
		// fill (a source-order slip once painted it surface-on-surface), a floating button keeps its lift, and every
		// real bar button computes the same look as its clone, so no #lp-bar or phone rule restyles it out of sight.
		const states = await player.evaluate(async ({ lift }) => {
			const cs = (el: Element | null) => getComputedStyle(el as Element);
			const probe = document.createElement('div');
			document.body.append(probe);
			probe.style.background = 'var(--accent)';
			probe.style.color = 'var(--on-accent)';
			probe.style.boxShadow = lift;
			const want = { fill: cs(probe).backgroundColor, ink: cs(probe).color, lift: cs(probe).boxShadow };
			probe.remove();
			const notes = document.querySelector('#lp-notes-btn') as HTMLElement;
			notes.setAttribute('aria-pressed', 'true');
			// The controls ease every change (transition: all), so flush the style, then let the transition finish.
			void cs(notes).backgroundColor;
			await Promise.all(notes.getAnimations().map((a) => a.finished));
			const pressed = { fill: cs(notes).backgroundColor, ink: cs(notes).color, edge: cs(notes).borderTopColor };
			notes.setAttribute('aria-pressed', 'false');
			void cs(notes).backgroundColor;
			await Promise.all(notes.getAnimations().map((a) => a.finished));
			const look = ['background-color', 'color', 'border-radius', 'font-family', 'font-size', 'font-weight', 'line-height', 'box-shadow', 'border-top-color', 'height'];
			const same = (a: Element | null, b: Element | null) => look.filter((k) => cs(a).getPropertyValue(k) !== cs(b).getPropertyValue(k));
			return {
				want,
				pressed,
				lift: cs(document.querySelector('#lp-top')).boxShadow,
				drift: {
					ghost: same(document.querySelector('[data-lp-btn="read-slides"]'), document.querySelector('[data-proof="button-ghost"]')),
					pressedTab: same(document.querySelector('[data-lp-btn="present"]'), document.querySelector('[data-proof="button-pressed"]')),
					outline: same(document.querySelector('#lp-notes-btn'), document.querySelector('[data-proof="button-outline"]')),
				},
			};
		}, { lift: liftShadow });
		expect(states.pressed, 'a pressed outline toggle takes the fill, its ink and its edge').toEqual({ fill: states.want.fill, ink: states.want.ink, edge: states.want.fill });
		expect(states.lift, 'a floating button keeps its lift').toBe(states.want.lift);
		expect(states.drift, 'the real bar buttons compute the same look as their clones').toEqual({ ghost: [], pressedTab: [], outline: [] });

		const shots = new Map<string, Buffer>();
		for (const name of STATIC) shots.set(name, await shot(player.locator(`[data-proof="${name}"]`)));
		await keyboardFocus(player, '[data-proof="button-focus"]');
		shots.set('button-focus', await shot(player.locator('[data-proof="button-focus"]'), RING_PAD));
		await keyboardFocus(player, '[data-proof="menu"] [role="menuitem"]');
		shots.set('menu', await shot(player.locator('[data-proof="menu"]')));
		const lens = await ctx.newPage();
		const lensMenu = await openLensMenu(lens, mode);
		shots.set('view-menu', await shot(lensMenu));
		shots.set('view-menu-row', await shot(checkedRow(lensMenu)));

		const studio = await ctx.newPage();
		await openStudio(studio, mode, icons);
		const twins = new Map<string, Buffer>();
		for (const name of STATIC) twins.set(name, await shot(studio.locator(`[data-proof="${name}"]`)));
		await keyboardFocus(studio, '[data-proof="button-focus"]');
		twins.set('button-focus', await shot(studio.locator('[data-proof="button-focus"]'), RING_PAD));
		// The menu, opened and walked from the keyboard the way Radix supports it: ArrowDown on the trigger opens it
		// and highlights the first row (Radix stamps `data-highlighted` and focuses it).
		await keyboardFocus(studio, 'button:has-text("View")');
		await studio.keyboard.press('ArrowDown');
		const menu = studio.locator('[data-proof="menu"]');
		const first = menu.getByRole('menuitem', { name: 'Present' });
		await expect(first).toHaveAttribute('data-highlighted', '');
		await expect.poll(() => first.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
		twins.set('menu', await shot(menu));
		// The View picker's twin, walked the same way: Escape closes the first menu, ArrowDown opens this one and
		// highlights its first radio row (the label takes no highlight).
		await studio.keyboard.press('Escape');
		await keyboardFocus(studio, '[data-proof-trigger="view-menu"]');
		await studio.keyboard.press('ArrowDown');
		const viewMenu = studio.locator('[data-proof="view-menu"]');
		const full = viewMenu.getByRole('menuitemradio', { name: 'Full deck' });
		await expect(full).toHaveAttribute('data-highlighted', '');
		await expect.poll(() => full.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
		twins.set('view-menu', await shot(viewMenu));
		twins.set('view-menu-row', await shot(checkedRow(viewMenu)));

		const report: string[] = [];
		for (const [name, a] of shots) {
			const b = twins.get(name) as Buffer;
			const diffPng = testInfo.outputPath(`${name}-${mode}-diff.png`);
			const r = pngDiff(a, b, { tolerance: TOLERANCE, diffPng });
			for (const [side, body] of [['player', a], ['studio', b]] as const) {
				const file = testInfo.outputPath(`${name}-${mode}-${side}.png`);
				writeFileSync(file, body);
				await testInfo.attach(`${name}-${mode}-${side}.png`, { path: file, contentType: 'image/png' });
			}
			report.push(`${name}: ${r.pixels < 0 ? r.note : `${r.pixels}/${r.total} (${((100 * r.pixels) / r.total).toFixed(2)}%)`}`);
			expect.soft(r.pixels, `${name} (${mode}): ${r.note ?? ''}`).toBeGreaterThanOrEqual(0);
			expect.soft(r.pixels / r.total, `${name} (${mode}) differs between the Studio and the player; see ${diffPng}`).toBeLessThanOrEqual(MAX_SHARE);
		}
		console.log(`control parity (${mode}): ${report.join(' · ')}`);
		await ctx.close();
	});
}

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { expect, gotoStudio, livePreview, persistedSource, SHARE_EXPORTS, setEditorContent, shareExport, slideCount, test } from './studio-fixture';

// ── A deck that does not load a plugin draws none of it in the real Studio ─────────────
//
// spec/LPM.md §3.2.1: the engine marks the code fence of a plugin the deck did not load
// (`<pre data-lattice-off="mermaid">`), and the runtime's pass skips it. The unit tests pin the
// marker and the selectors over jsdom; this pins what only the real Studio has — its preview frame
// runs the real runtime with the real Mermaid library, and its PDF export captures that frame. The
// Studio ships on the default set (every plugin), so the spec narrows it through the playground
// bundle's host door, `LatticePlayground.setPluginDefaults`, and restores it after.
//
// EVIDENCE MODE. With ADMISSION_EVIDENCE=<dir> the spec also saves the preview and a PDF export
// with and without the plugin admitted. Off by default, so CI writes nothing.

const EVIDENCE = process.env.ADMISSION_EVIDENCE || '';

// The registered plugins a deck can leave off: every plugin manifest that is not `embedded`.
const PLUGINS_DIR = fileURLToPath(new URL('../../lib/plugins/', import.meta.url));
const NON_EMBEDDED_PLUGINS = fs
	.readdirSync(PLUGINS_DIR)
	.filter((name) => fs.existsSync(path.join(PLUGINS_DIR, name, `${name}.manifest.json`)))
	.filter((name) => JSON.parse(fs.readFileSync(path.join(PLUGINS_DIR, name, `${name}.manifest.json`), 'utf8')).embedded !== true)
	.sort();

const DECK = (title: string) => `---
color-mode: light
---

# ${title}

\`\`\`mermaid
flowchart LR
  A[Deck] --> B{Loaded?}
  B -- yes --> C[Drawn]
  B -- no --> D[Source]
\`\`\`
`;

async function setDefaults(page: import('@playwright/test').Page, names: string[] | null): Promise<void> {
	await page.waitForFunction(() => typeof (window as unknown as { LatticePlayground?: { setPluginDefaults?: unknown } }).LatticePlayground?.setPluginDefaults === 'function');
	await page.evaluate((n) => (window as unknown as { LatticePlayground: { setPluginDefaults: (x: string[] | null) => void } }).LatticePlayground.setPluginDefaults(n), names);
}

for (const [label, defaults] of [
	['admitted (default set)', null],
	['not admitted (defaults: [])', []],
] as const) {
	test(`the Studio preview and export with Mermaid ${label}`, async ({ page }) => {
		test.setTimeout(EVIDENCE ? 300_000 : 120_000);
		await gotoStudio(page);
		await setDefaults(page, defaults === null ? null : [...defaults]);
		// A title per case, so the render cache never hands one case the other's markup.
		const title = defaults === null ? 'Mermaid admitted' : 'Mermaid not admitted';
		await setEditorContent(page, DECK(title));
		await expect.poll(() => persistedSource(page)).toContain(`# ${title}`);
		const frame = livePreview(page);
		await expect(frame.locator('h1', { hasText: title }).first()).toBeAttached({ timeout: 30_000 });
		if (defaults === null) {
			await expect(frame.locator('[data-lattice-figure] svg').first()).toBeAttached({ timeout: 30_000 });
			await expect(frame.locator('pre[data-lattice-off]')).toHaveCount(0);
		} else {
			const pre = frame.locator('pre[data-lattice-off="mermaid"]').first();
			await expect(pre).toBeVisible({ timeout: 30_000 });
			// The runtime has booted in this frame and its pass has had a frame to act (it tags every
			// fence it adopts synchronously at boot and on each mutation) — then prove it did not.
			await expect.poll(() => frame.locator('body').evaluate(() => !!(window as unknown as { __llLatticeRuntimeLoaded?: boolean }).__llLatticeRuntimeLoaded), { timeout: 30_000 }).toBe(true);
			await frame.locator('body').evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
			await expect(pre).not.toHaveAttribute('data-lattice-settle', /.*/);
			await expect(frame.locator('[data-lattice-figure]')).toHaveCount(0);
			await expect(pre.locator('code')).toContainText('flowchart LR');
		}
		if (EVIDENCE) {
			fs.mkdirSync(EVIDENCE, { recursive: true });
			const slug = defaults === null ? 'admitted' : 'not-admitted';
			await page.screenshot({ path: path.join(EVIDENCE, `studio-preview-${slug}.png`) });
			await page.getByRole('button', { name: 'Share', exact: true }).click();
			const download = page.waitForEvent('download', { timeout: 180_000 });
			await shareExport(page, 'pdf');
			await (await download).saveAs(path.join(EVIDENCE, `studio-export-${slug}.pdf`));
			await page.keyboard.press('Escape');
		}
		await setDefaults(page, null);
	});
}

// ADMISSION IS DECK-WIDE, on the route that renders ONE slide (HARD RULE #25 inversion lens). Slide 1's
// `diagram` class loads Mermaid for the whole deck, so slide 2's plain fence must draw — but the live
// preview renders slide 2 ALONE (the slice route: a slide-local class needs no deck context), and a
// slice admitted on itself would mark the fence and show source. The spec records every render the
// page asks the engine for, so it proves the slice route ran and was handed the deck's admission,
// not merely that a figure appeared.
const TWO_SLIDES = `---
color-mode: light
---

<!-- @meta{class=diagram} -->

# One

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`

---

# Two, a plain slide

\`\`\`mermaid
flowchart LR
  C[Deck-wide] --> D[Drawn]
\`\`\`
`;

test('a slide rendered alone takes the whole deck\'s admission (defaults: [])', async ({ page }) => {
	test.setTimeout(EVIDENCE ? 300_000 : 120_000);
	await gotoStudio(page);
	await setDefaults(page, []);
	await page.evaluate(() => {
		type PG = { render: (s: string, t: string, o?: { pluginDefaults?: string[] }) => unknown };
		const w = window as unknown as { LatticePlayground: PG; __admissionCalls: Array<{ alone: boolean; defaults: string[] | null }> };
		w.__admissionCalls = [];
		const real = w.LatticePlayground.render.bind(w.LatticePlayground);
		w.LatticePlayground.render = (s, t, o) => {
			w.__admissionCalls.push({ alone: s.includes('# Two') && !s.includes('# One'), defaults: o?.pluginDefaults ?? null });
			return real(s, t, o);
		};
	});
	await setEditorContent(page, TWO_SLIDES);
	await expect.poll(() => persistedSource(page)).toContain('# Two, a plain slide');
	const frame = livePreview(page);
	// The caret ends on slide 2, so the preview shows it — the slide the slice route renders alone.
	await expect(frame.locator('h1', { hasText: 'Two, a plain slide' }).first()).toBeAttached({ timeout: 30_000 });
	// Slide 2 alone: the fence is drawn, never marked.
	await expect(frame.locator('[data-lattice-figure] svg').first()).toBeAttached({ timeout: 30_000 });
	await expect(frame.locator('pre[data-lattice-off]')).toHaveCount(0);
	// …and it got there by the slice route, handed the deck's admission (Mermaid, by the class).
	const calls = await page.evaluate(() => (window as unknown as { __admissionCalls: Array<{ alone: boolean; defaults: string[] | null }> }).__admissionCalls);
	const slices = calls.filter((c) => c.alone);
	expect(slices.length, 'the preview never rendered slide 2 alone — the slice route did not run').toBeGreaterThan(0);
	for (const c of slices) expect(c.defaults).toContain('mermaid');
	if (EVIDENCE) {
		fs.mkdirSync(EVIDENCE, { recursive: true });
		await page.screenshot({ path: path.join(EVIDENCE, 'studio-preview-slice-deck-wide.png') });
	}
	await setDefaults(page, null);
});

// THE STUDIO'S OWN READERS follow the deck (followups.d/2509-p3, spec/LPM.md §3.2.1). The rail and the
// editor↔preview mapping read the boundary parser, not the engine; with math not loaded, a `---`
// inside `$$` is a slide break in the engine, so it must be one in the rail too — and a deck that
// lists math keeps the block whole. The Export-to-Marp bundle carries what the deck left off.
const MATH_DECK = (listed: boolean) => `---
color-mode: light${listed ? '\nplugins: [math]' : ''}
---

# Rail ${listed ? 'listed' : 'unlisted'}

$$
x

---

y
$$

---

# Last
`;

// @gecko: the admission switch is browser-agnostic JavaScript, so this one also runs on Firefox.
test('under defaults: [] the rail splits a `$$` block as the engine does; the Marp bundle records it @gecko', async ({ page }) => {
	test.setTimeout(EVIDENCE ? 300_000 : 180_000);
	await gotoStudio(page);
	await setDefaults(page, []);
	await setEditorContent(page, MATH_DECK(false));
	await expect.poll(() => persistedSource(page)).toContain('# Rail unlisted');
	// The engine, under the same host, renders three slides; the rail agrees.
	const engineSlides = await page.evaluate((src) => {
		const w = window as unknown as { LatticePlayground: { render: (s: string, t?: string, o?: { pluginDefaults?: string[] }) => { html: string }; pluginAdmission: (d: string) => string[] } };
		const pg = w.LatticePlayground;
		return (pg.render(src, 'indaco', { pluginDefaults: pg.pluginAdmission(src) }).html.match(/<section[\s>]/g) || []).length;
	}, MATH_DECK(false));
	expect(engineSlides).toBe(3);
	await expect.poll(() => slideCount(page), { timeout: 30_000 }).toBe(3);
	// The host changes its defaults with NO edit (the playground bundle loads late, so a real host
	// narrows after the deck is up): the rail follows anyway.
	await setDefaults(page, null);
	await expect.poll(() => slideCount(page), { timeout: 30_000 }).toBe(2);
	await setDefaults(page, []);
	await expect.poll(() => slideCount(page), { timeout: 30_000 }).toBe(3);

	// The Marp bundle's settings block names every plugin the deck did not load.
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const download = page.waitForEvent('download', { timeout: 180_000 });
	await shareExport(page, 'marp');
	const zipPath = await (await download).path();
	const zip = await JSZip.loadAsync(fs.readFileSync(zipPath as string));
	const md = await Object.values(zip.files).find((f) => /\.md$/.test(f.name) && !/README|AGENTS/i.test(f.name))!.async('string');
	// Every registered plugin the deck did not load, read from the manifests rather than typed out: a
	// typed list went stale three times (`callout` #2864, `video` #2874, `image` #3114). An `embedded`
	// plugin (checks, meta, pills) is always on, so it is never off. `math` and `mermaid` are named
	// as well, so an empty list on both sides cannot pass.
	const off = JSON.parse(md.match(/"pluginsOff":(\[[^\]]*\])/)?.[1] ?? 'null');
	expect(off).toEqual(NON_EMBEDDED_PLUGINS);
	expect(off).toEqual(expect.arrayContaining(['math', 'mermaid']));
	// Marp typesets math itself, so the bundle's own config turns it off for this deck.
	const cfg = await Object.values(zip.files).find((f) => /marp\.config\.cjs$/.test(f.name))!.async('string');
	expect(cfg).toContain('options: { math: false }');
	await page.keyboard.press('Escape');

	// Listed, math loads: the `$$` block is whole again in the rail.
	await setEditorContent(page, MATH_DECK(true));
	await expect.poll(() => persistedSource(page)).toContain('# Rail listed');
	await expect.poll(() => slideCount(page), { timeout: 30_000 }).toBe(2);
	if (EVIDENCE) {
		fs.mkdirSync(EVIDENCE, { recursive: true });
		fs.writeFileSync(path.join(EVIDENCE, 'studio-marp-bundle.md'), md);
		await page.screenshot({ path: path.join(EVIDENCE, 'studio-rail-math-listed.png') });
	}
	await setDefaults(page, null);
});

// THE PLAYGROUND PAGE'S OWN LINT (`docs/src/playground/editor.js`), which loads the lint bundle
// lazily and so is not reached by the Studio's plugin-admission.ts. A crowded pill written inside
// a `$$` block is inert while math loads (the block is a display equation), and a finding once the
// host leaves math off — on slide 2, because with math off the `---` inside `$$` is a slide break,
// as in the engine. Driven by the host's door with no edit (the editor re-lints on the event), and
// in both directions, so neither the finding nor its absence is vacuous.
// The `## Pill` heading gives that math-off slide 2 a title, so `title-missing` (#4071) does not underline the same line
// and the one range on the page stays the pill's. With math on it sits inside the equation, as the pill does.
const PILL_DECK = `---
color-mode: light
---

# One

$$
x

---

## Pill

\`{ABCDEFG, circle}\` y
$$

---

# Two
`;

test('@smoke the Playground page lint follows the host\'s admission: a pill inside `$$` is linted only with math off', async ({ page }) => {
	test.setTimeout(EVIDENCE ? 300_000 : 120_000);
	await page.addInitScript(
		([k, s]) => {
			try {
				localStorage.setItem(k as string, s as string);
			} catch {
				/* a blocked store just means the draft does not seed */
			}
		},
		['lattice-docs-pg-source', PILL_DECK],
	);
	await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
	await expect(page.locator('.cm-content').first()).toContainText('ABCDEFG', { timeout: 40_000 });
	const crowded = page.locator('.cm-lintRange');
	await setDefaults(page, []);
	await expect(crowded).toHaveCount(1, { timeout: 30_000 });
	// The underline is on the pill, in the slide the engine renders it on.
	await expect(crowded.first()).toContainText('{ABCDEFG, circle}');
	const slides = await page.evaluate((src) => {
		const pg = (window as unknown as { LatticePlayground: { render: (s: string, t?: string, o?: { pluginDefaults?: string[] }) => { html: string }; pluginAdmission: (d: string) => string[] } }).LatticePlayground;
		return (pg.render(src, 'indaco', { pluginDefaults: pg.pluginAdmission(src) }).html.match(/<section[\s>]/g) || []).length;
	}, PILL_DECK);
	expect(slides).toBe(3);
	if (EVIDENCE) {
		fs.mkdirSync(EVIDENCE, { recursive: true });
		await page.screenshot({ path: path.join(EVIDENCE, 'playground-lint-math-off.png') });
	}
	await setDefaults(page, null);
	await expect(crowded).toHaveCount(0, { timeout: 30_000 });
	if (EVIDENCE) await page.screenshot({ path: path.join(EVIDENCE, 'playground-lint-math-on.png') });
	await setDefaults(page, []);
	await expect(crowded).toHaveCount(1, { timeout: 30_000 });
	await setDefaults(page, null);
});

test('the Playground page PREVIEW follows the host\'s admission too: a defaults change re-renders with no edit', async ({ page }) => {
	// The editor re-lints on `lattice:plugin-defaults` (the case above); the preview kept the render
	// made under the old defaults until the next keystroke. PILL_DECK renders 3 slides with math
	// off (the `---` inside `$$` is a slide break) and 2 with it on.
	test.setTimeout(EVIDENCE ? 300_000 : 120_000);
	await page.addInitScript(
		([k, s]) => {
			try {
				localStorage.setItem(k as string, s as string);
			} catch {
				/* a blocked store just means the draft does not seed */
			}
		},
		['lattice-docs-pg-source', PILL_DECK],
	);
	await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
	const slides = page.frameLocator('#preview').locator('.lattice > section, .lattice > div[data-lv-ph]');
	await expect(slides).toHaveCount(2, { timeout: 40_000 });
	await setDefaults(page, []);
	await expect(slides).toHaveCount(3, { timeout: 30_000 });
	if (EVIDENCE) {
		fs.mkdirSync(EVIDENCE, { recursive: true });
		await page.screenshot({ path: path.join(EVIDENCE, 'playground-preview-math-off.png') });
	}
	await setDefaults(page, null);
	await expect(slides).toHaveCount(2, { timeout: 30_000 });
	if (EVIDENCE) await page.screenshot({ path: path.join(EVIDENCE, 'playground-preview-math-on.png') });
});

/** Write the deck at any width: at phone width the editor sits behind the Source cell, so open it and come back to Preview. */
async function writeDeck(page: import('@playwright/test').Page, md: string): Promise<void> {
	// The editor is on screen at desktop width; at phone width it is behind the Source cell.
	const phone = !(await page.getByLabel('Deck source').isVisible());
	if (phone) await page.getByRole('button', { name: 'Markdown source', exact: true }).click();
	await setEditorContent(page, md);
	if (phone) await page.getByRole('button', { name: 'Preview', exact: true }).click();
}

// THE TOGGLE, ON THE SAME DECK, WITH NO EDIT (#2759). The case above sets the defaults before it loads
// the deck, so it never sees a deck that is already drawn when the host narrows the set. The Studio
// preview must follow: off puts each fence back to its source, on draws it again, no reload and no edit.
test('the Studio preview follows a defaults change on an open deck: on, off, on @crosswidth @webkit-tablet @webkit-phone @gecko', async ({ page }) => {
	test.setTimeout(420_000);
	await gotoStudio(page);
	await setDefaults(page, null);
	await writeDeck(page, DECK('Mermaid toggled'));
	await expect.poll(() => persistedSource(page)).toContain('# Mermaid toggled');
	const frame = livePreview(page);
	await expect(frame.locator('[data-lattice-figure] svg').first()).toBeAttached({ timeout: 30_000 });
	await expect(frame.locator('pre[data-lattice-off]')).toHaveCount(0);

	await setDefaults(page, []);
	const pre = frame.locator('pre[data-lattice-off="mermaid"]').first();
	await expect(pre).toBeVisible({ timeout: 30_000 });
	await expect(frame.locator('[data-lattice-figure]')).toHaveCount(0);
	await expect(pre.locator('code')).toContainText('flowchart LR');
	// An export made now ships the source too, matching the preview.
	expect(await webpageExport(page)).toMatch(/data-lattice-off=\\?"mermaid/);

	await setDefaults(page, null);
	await expect(frame.locator('[data-lattice-figure] svg').first()).toBeAttached({ timeout: 30_000 });
	await expect(frame.locator('pre[data-lattice-off]')).toHaveCount(0);
	expect(await webpageExport(page)).not.toMatch(/data-lattice-off=\\?"mermaid/);
});

/** Share → Webpage, read back as text. */
async function webpageExport(page: import('@playwright/test').Page): Promise<string> {
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const download = page.waitForEvent('download', { timeout: 180_000 });
	await shareExport(page, 'webpage');
	const file = await (await download).path();
	await page.keyboard.press('Escape');
	return fs.readFileSync(file, 'utf8');
}

// THE EXPORT SAYS SO WHEN A FENCE WILL SHIP AS SOURCE (#2758). Both arms through the real Share sheet, in
// every panel whose export draws diagrams: each names the fences before the export when the plugin is off,
// and none shows anything when it is on. Print goes last because its panel stays mounted (hidden) once
// opened, so the notice is read through `:visible`.
const NOTICE_PANELS = ['pdf', 'pptx', 'odp', 'images', 'webpage', 'marp', 'print'] as const;
const OFF_SENTENCE = '1 mermaid fence will ship as source: the Mermaid diagrams plugin is off for this deck';

for (const [label, defaults, shows] of [
	['Mermaid off', [] as string[], true],
	['Mermaid on', null, false],
] as const) {
	test(`every diagram-drawing export panel ${shows ? 'warns' : 'is silent'} when ${label} @crosswidth @webkit-tablet @webkit-phone @gecko`, async ({ page }) => {
		test.setTimeout(240_000);
		await gotoStudio(page);
		await setDefaults(page, defaults === null ? null : [...defaults]);
		await writeDeck(page, DECK(`Notice ${label}`));
		await expect.poll(() => persistedSource(page)).toContain(`# Notice ${label}`);
		await page.getByRole('button', { name: 'Share', exact: true }).click();
		const dialog = page.getByRole('dialog');
		const notice = dialog.locator('[data-off-fences-notice]:visible');
		for (const panel of NOTICE_PANELS) {
			await dialog.getByRole('button', { name: SHARE_EXPORTS[panel].row }).click();
			// The panel is up (its back button) before the notice is read, so a silent arm cannot pass early.
			await expect(dialog.getByRole('button', { name: /All formats/ }).filter({ visible: true })).toBeVisible();
			if (shows) {
				await expect(notice, `${panel} panel`).toBeVisible();
				await expect(notice, `${panel} panel`).toContainText(OFF_SENTENCE);
				await expect(notice.getByRole('button', { name: /^Turn on/ }), `${panel} panel`).toBeVisible();
			} else {
				await expect(notice, `${panel} panel`).toHaveCount(0);
			}
			if (process.env.ADMISSION_EVIDENCE && shows) {
				for (const [w, h] of [[1440, 900], [820, 1100], [390, 844]]) {
					await page.setViewportSize({ width: w, height: h });
					await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
					await page.screenshot({ path: path.join(process.env.ADMISSION_EVIDENCE, `p3-notice-${panel}-${w}.png`) });
				}
				await page.setViewportSize({ width: 1440, height: 900 });
			}
			if (panel !== 'print') await dialog.getByRole('button', { name: /All formats/ }).filter({ visible: true }).click();
		}
		await page.keyboard.press('Escape');
		await setDefaults(page, null);
	});
}

// THE NOTICE'S ACTION TURNS THE PLUGIN ON (#2758): "Turn on" lists the plugin in the deck's `plugins:` front
// matter, the notice goes, and the next export draws the diagram instead of shipping its source.
test('the off-fence notice turns the plugin on, and the next export draws the diagram @crosswidth', async ({ page }) => {
	test.setTimeout(300_000);
	await gotoStudio(page);
	await setDefaults(page, []);
	await writeDeck(page, DECK('Notice action'));
	await expect.poll(() => persistedSource(page)).toContain('# Notice action');
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: SHARE_EXPORTS.pdf.row }).click();
	const notice = dialog.locator('[data-off-fences-notice]:visible');
	await expect(notice).toContainText(OFF_SENTENCE);
	await notice.getByRole('button', { name: /^Turn on/ }).click();
	await expect(notice).toHaveCount(0);
	await expect.poll(() => persistedSource(page)).toContain('plugins: [mermaid]');
	await page.keyboard.press('Escape');
	const frame = livePreview(page);
	await expect(frame.locator('[data-lattice-figure] svg').first()).toBeAttached({ timeout: 30_000 });
	expect(await webpageExport(page)).not.toMatch(/data-lattice-off=\\?"mermaid/);
	await setDefaults(page, null);
});

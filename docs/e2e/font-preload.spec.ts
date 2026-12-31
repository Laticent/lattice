import { expect, test } from '@playwright/test';

/**
 * THE PRELOADED FONT URLS MUST BE THE ONES THE STYLESHEET ACTUALLY REQUESTS.
 *
 * EVERY page preloads the three woff2 files, and since `fonts.css` moved to
 * `font-display: optional` that is not an optimization — it is what decides whether a page
 * gets its typeface at all. `optional` gives the font ~100ms and, if it has not arrived,
 * keeps the fallback for the whole document and never swaps. Under the old `swap` a page
 * without a preload still ENDED on the real face a few hundred ms later; under `optional` it
 * does not. That difference shipped once, with the preloads on `/studio/` alone, and the
 * landing page and the whole docs zone rendered their fallback on every first visit — on an
 * unthrottled localhost, not a slow link. This spec is the gate for it.
 *
 * The THIRD file is JetBrains Mono, added once `handoff-bench.mjs` measured what the other two
 * hid: the shell's EDIT and PREVIEW sub-bars (added with the structural bands in #1438) are
 * `font-mono`, so mono IS painted at first paint even though the top bar carries none. It
 * arrived ~640ms after the preloaded pair and moved the Reader-view pill 2.781px on the frame
 * it resolved, 3/3 runs.
 *
 * That whole benefit rests on ONE fragile identity: the preload `href` and the `url()` in
 * `styles/fonts.css` must resolve to the same hashed asset. Vite guarantees it today because
 * `site/FontPreloads.astro` imports the same files with `?url` — but the names disagree on
 * purpose (the
 * vendored weights are variable fonts that dedupe to one asset, so `outfit-600.woff2?url`
 * yields `/_astro/outfit-300.<hash>.woff2`), and a re-subset, a rename, or a change to how the
 * fonts are bundled could break the match while every other guard stays green.
 *
 * A MISMATCH IS WORSE THAN NO PRELOAD: the browser downloads the preloaded file, never uses
 * it, warns in the console, and then fetches the real one on the old slow path. Nothing in the
 * repo would fail. Hence this spec.
 */
test('@smoke every font the Studio preloads is one its stylesheet actually requests', async ({ page, baseURL }) => {
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });

	const preloaded = await page.evaluate(() =>
		[...document.querySelectorAll('link[rel="preload"][as="font"]')].map((l) => (l as HTMLLinkElement).getAttribute('href') ?? ''),
	);
	// A COUNT, not a set: this spec's job is the href identity below, but the count catches the
	// other way this breaks — someone drops a preload, and every remaining one still matches.
	expect(preloaded.length, 'the Studio should preload the three families its pre-paint shell paints with').toBe(3);
	for (const href of preloaded) {
		expect(href, 'a font preload with no href').toBeTruthy();
		// `crossorigin` is REQUIRED on a font preload even same-origin: without it the
		// preload is fetched in a different CORS mode than the CSS request, so the two
		// never share a cache entry and the file is downloaded twice.
		const cross = await page.evaluate(
			(h) => document.querySelector(`link[rel="preload"][as="font"][href="${h}"]`)?.hasAttribute('crossorigin'),
			href,
		);
		expect(cross, `${href} must carry crossorigin, or it is fetched twice`).toBe(true);
	}

	// Every stylesheet the route pulls, concatenated, must mention each preloaded URL.
	const sheets = await page.evaluate(() =>
		[...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => (l as HTMLLinkElement).href),
	);
	expect(sheets.length, 'no stylesheets on /studio/ — the selector or the build changed').toBeGreaterThan(0);
	let css = '';
	for (const href of sheets) {
		const res = await page.request.get(href);
		expect(res.ok(), `could not read ${href}`).toBe(true);
		css += await res.text();
	}
	for (const href of preloaded) {
		const file = href.split('/').pop() ?? href;
		expect(
			css.includes(file),
			`${file} is preloaded but NO stylesheet requests it — the preload is a wasted download and the real font still loads on the slow path. Re-derive the \`?url\` imports in studio.astro against styles/fonts.css.`,
		).toBe(true);
	}
	void baseURL;
});

/**
 * THE PRELOADS REACH EVERY PAGE, NOT JUST THE STUDIO — the gate for a regression that shipped.
 *
 * `font-display: optional` is declared once in `styles/fonts.css` and applies site-wide; the
 * preloads are mounted per <head>. When those two disagree, the pages without a preload lose
 * their typeface on a first visit and NOTHING else notices: the CSS is correct, the fonts are
 * bundled, every artifact gate is green, and the one route the Studio specs drive is the one
 * route that still works.
 *
 * THE TWO ROUTES BELOW ARE NOT A SAMPLE — they are the two mount points. The site has two
 * <head> surfaces and neither covers the other: `site/ResourceHints.astro` for the standalone
 * routes (`/`, `/studio/`, `/layouts/`) and `ThemeProvider.astro` for the Starlight docs
 * zone, which is a `components:` override in astro.config.mjs and never renders ResourceHints.
 * `site/FontPreloads.astro` is mounted from both. Dropping either mount is exactly the shape of
 * the original defect, so one route per surface is what this asserts.
 */
for (const [route, surface] of [
	['/', 'site/ResourceHints.astro (standalone routes)'],
	['/introduction/', 'ThemeProvider.astro (the Starlight docs zone)'],
] as const) {
	test(`@smoke ${route} preloads its webfonts — ${surface}`, async ({ page }) => {
		await page.goto(route, { waitUntil: 'domcontentloaded' });
		const preloaded = await page.evaluate(() =>
			[...document.querySelectorAll('link[rel="preload"][as="font"]')].map((l) => ({
				href: (l as HTMLLinkElement).getAttribute('href') ?? '',
				crossorigin: l.hasAttribute('crossorigin'),
			})),
		);
		expect(
			preloaded.length,
			`${route} preloads ${preloaded.length} fonts, not 3. Under \`font-display: optional\` a page without a preload keeps its FALLBACK for the whole first visit and never swaps, so this route has quietly lost its typeface. Check that ${surface} still renders <FontPreloads />.`,
		).toBe(3);
		for (const { href, crossorigin } of preloaded) {
			expect(href, `${route}: a font preload with no href`).toBeTruthy();
			// Same reason as above: without `crossorigin` the preload and the CSS request use
			// different CORS modes, never share a cache entry, and the file downloads twice.
			expect(crossorigin, `${route}: ${href} must carry crossorigin, or it is fetched twice`).toBe(true);
		}
	});
}

/**
 * EVERY FACE A PAGE PAINTS IS A FACE IT PRELOADED — on one page of each shell.
 *
 * The two-mount test above counts links; it cannot see a face that no link covers. That is how
 * the docs' body text (Outfit 400) and bold (700) shipped in the fallback on every first visit:
 * `fonts.css` pointed those two weights at static files that are NOT the variable file the one
 * Outfit preload fetches, and the catalog hubs, the Learn pages and Features had no preload at
 * all (docs reader audit, `engineering/decisions/2026-12-04-docs-reader-audit.md` §5.9; #3785).
 *
 * So this reads what the page actually did: every woff2 the page fetched (Resource Timing) must
 * be a URL its head preloads. A preloaded file shows once, as `link`; a face the stylesheet asks
 * for that no link covers shows as `css`, and that is a face `font-display: optional` will not
 * use on a first visit. (The live slides render in iframes, whose fonts are their own.)
 * One route per shell: the docs zone, a layout page, a catalog hub, a Learn page, a plugin demo,
 * Features, Comparison, the home page.
 */
for (const route of [
	'/overview/',
	'/guides/authoring/',
	'/layouts/comparison/verdict-grid/',
	'/libraries/',
	'/libraries/suono/learn/',
	'/plugins/math/',
	'/features/',
	'/comparison/',
	'/',
]) {
	test(`@smoke @crosswidth @webkit-phone @webkit-tablet @gecko ${route} preloads every face it paints`, async ({ page }) => {
		await page.goto(route, { waitUntil: 'load' });
		await page.evaluate(() => document.fonts.ready);
		const { preloaded, fetched } = await page.evaluate(() => {
			const abs = (h: string) => new URL(h, location.href).href;
			return {
				preloaded: [...document.querySelectorAll('link[rel="preload"][as="font"]')].map((l) => abs(l.getAttribute('href') ?? '')),
				fetched: (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
					.filter((e) => /\.woff2(\?|$)/.test(e.name))
					.map((e) => e.name),
			};
		});
		expect(fetched.length, `${route} fetched no webfont at all: the selector or the build changed`).toBeGreaterThan(0);
		const missing = fetched.filter((f) => !preloaded.includes(f));
		expect(
			missing,
			`${route} paints with ${missing.map((m) => m.split('/').pop()).join(', ')} but does not preload it. Under \`font-display: optional\` that face never shows on a first visit. Point the face at a file FontPreloads.astro preloads, or preload it.`,
		).toEqual([]);
	});
}

/**
 * AND A PAGE PRELOADS ONLY THE FACES ITS FIRST SCREEN USES, in its own visible text or in a slide it shows.
 *
 * The other half of the rule. A file nothing shows is downloaded ahead of things the first screen does need, and Firefox
 * says so in the console ("preloaded with link preload was not used within a few seconds"). /gift/ did, for the
 * monospace face. Text only a screen reader gets does not count.
 */
for (const route of ['/studio/', '/playground/', '/gift/', '/overview/', '/layouts/comparison/verdict-grid/', '/libraries/', '/plugins/math/', '/features/', '/comparison/', '/']) {
	test(`@smoke @crosswidth @webkit-phone @webkit-tablet @gecko ${route} preloads only faces its first screen uses`, async ({ page }) => {
		await page.goto(route, { waitUntil: 'load' });
		// The preloaded files nothing has shown yet. A file seen in use once stays seen: the playground's two views take turns.
		const seen = new Set<string>();
		const unused = async () => {
			const { preloaded, used } = await page.evaluate(() => {
				const name = (list: string) => list.split(',')[0].replace(/["']/g, '').trim();
				const familyOf = new Map<string, string>();
				for (const sheet of document.styleSheets) {
					for (const rule of sheet.cssRules) {
						if (!(rule instanceof CSSFontFaceRule)) continue;
						const file = /([^/"')]+\.woff2)/.exec(rule.style.getPropertyValue('src'))?.[1];
						if (file) familyOf.set(file, name(rule.style.getPropertyValue('font-family')));
					}
				}
				const shown = new Set<string>();
				const read = (doc: Document) => {
					const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
					while (walk.nextNode()) {
						const el = walk.currentNode.parentElement;
						if (!el || !walk.currentNode.nodeValue?.trim() || !el.checkVisibility({ visibilityProperty: true })) continue;
						const box = el.getBoundingClientRect();
						if (box.width > 1 && box.height > 1) shown.add(name(getComputedStyle(el).fontFamily)); // `.sr-only` is a 1px box
					}
				};
				read(document);
				for (const frame of document.querySelectorAll('iframe')) if (frame.contentDocument?.body && frame.checkVisibility()) read(frame.contentDocument);
				const preloaded = [...document.querySelectorAll('link[rel="preload"][as="font"]')].map((l) => l.getAttribute('href')?.split('/').pop() ?? '');
				return { preloaded, used: preloaded.filter((file) => shown.has(familyOf.get(file) ?? '')) };
			});
			for (const file of used) seen.add(file);
			return preloaded.filter((file) => !seen.has(file));
		};
		// The Studio and the playground draw their controls and their slide from script, so not all of it is there at `load`.
		const why = `${route} preloads a face its first screen does not use: leave it out where the page mounts site/FontPreloads.astro (mono={false})`;
		if (route === '/playground/') {
			// On a phone or a tablet it opens on the slides, with its Markdown editor one tap away. The editor's font is
			// still preloaded there: `optional` gives a face about 100ms, so fetched on that tap it would not show.
			await expect.poll(async () => (await unused()).filter((file) => !file.startsWith('jetbrains-mono')), why).toEqual([]);
			await expect(page.locator('astro-island[ssr]').filter({ has: page.locator('[data-pg-mode="edit"]') }), 'the page answers a tap').toHaveCount(0);
			await page.locator('[data-pg-mode="edit"]').click();
		}
		await expect.poll(unused, why).toEqual([]);
	});
}

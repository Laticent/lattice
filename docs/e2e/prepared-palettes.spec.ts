import { expect, type Page, type Route, test } from '@playwright/test';
import { CHROME, openInspector, waitForStudioPaint } from './studio-fixture';

// EVERY DECK PREVIEWS FROM THE PACKED BASE (docs/src/lib/theme-fetch.ts, lib/engine/packed-base.js). Only a plain HD deck in
// Cuoio used to skip it: any other fetched feybon.css and packed 1.3 MB of CSS on the main thread at first use, a 1.4 s task at
// 4x CPU. The proof here is work, not time (HARD RULE #32): the slide is on screen in the palette's own colors while the engine
// holds no base to pack, only the packed one.
const FRAME = '[aria-label="Live deck preview"] iframe.live';
const deck = (front: string, title: string, body = '- one\n- two') => `---\n${front}\n---\n\n## ${title}\n\n${body}\n`;

async function open(page: Page): Promise<string[]> {
	const sheets: string[] = [];
	page.on('request', (r) => {
		const file = /\/palettes\/([^/]+\.css)$/.exec(new URL(r.url()).pathname)?.[1];
		if (file) sheets.push(file);
	});
	await page.addInitScript(() => localStorage.setItem('feybon-studio-settings', JSON.stringify({ posture: 'craft', editMode: 'source' })));
	await page.goto('/studio/', { waitUntil: 'domcontentloaded' });
	await waitForStudioPaint(page);
	return sheets;
}

/** Replace the whole deck, as a paste does. */
async function paste(page: Page, source: string): Promise<void> {
	const editor = page.locator('.cm-content[aria-label="Deck source"]');
	await editor.focus();
	await page.keyboard.press('ControlOrMeta+a');
	await editor.evaluate((el, text) => {
		const data = new DataTransfer();
		data.setData('text/plain', text);
		// Set by hand: Firefox ignores the constructor's `clipboardData`.
		const event = new ClipboardEvent('paste', { bubbles: true, cancelable: true });
		Object.defineProperty(event, 'clipboardData', { value: data });
		el.dispatchEvent(event);
	}, source);
}

/** The slide titled `title` once it is painted: its palette's own tokens (the a11y palettes share Onyx's accent, not its
 *  categories or signals), its color scheme, and whether the engine holds the base unpacked. */
async function shown(page: Page, title: string) {
	const read = () =>
		page.evaluate(
			([sel, want]) => {
				const doc = document.querySelector<HTMLIFrameElement>(sel)?.contentDocument;
				const section = doc?.querySelector('section');
				if (!doc?.defaultView || !section?.textContent?.includes(want)) return null;
				const style = doc.defaultView.getComputedStyle(section);
				const tokens = ['--accent', '--cat-1', '--warn-signal'].map((t) => style.getPropertyValue(t).trim()).join(' | ');
				return style.getPropertyValue('--accent') ? { tokens, scheme: style.colorScheme, unpacked: window.FeybonPlayground?.hasTheme('feybon') } : null;
			},
			[FRAME, title] as const,
		);
	await expect.poll(read, { timeout: 30_000, message: `the slide "${title}" never painted` }).not.toBeNull();
	return (await read()) as { tokens: string; scheme: string; unpacked: boolean | undefined };
}

test('switching palettes and modes fetches each palette once and packs nothing', async ({ page }) => {
	const sheets = await open(page);
	const seen: Record<string, string> = {};
	await paste(page, deck('palette: cuoio', 'First palette'));
	await shown(page, 'First palette');
	for (const [i, [palette, mode]] of ([['cuoio', 'light'], ['indaco', 'light'], ['indaco', 'dark'], ['onyx', 'dark'], ['a11y-deuteranopia', 'light'], ['cuoio', 'light'], ['indaco', 'light']] as const).entries()) {
		await paste(page, deck(`palette: ${palette}\ncolor-mode: ${mode}`, `Visit ${i}`));
		const slide = await shown(page, `Visit ${i}`);
		expect(slide.scheme, `${palette} ${mode}`).toBe(mode);
		expect(slide.unpacked, `${palette} ${mode} loaded the base unpacked`).toBe(false);
		seen[palette] ??= slide.tokens;
		expect(slide.tokens, `${palette} ${mode}`).toBe(seen[palette]);
	}
	expect(new Set(Object.values(seen)).size, 'each palette showed its own colors').toBe(4);
	const count = (file: string) => sheets.filter((f) => f === file).length;
	// The welcome deck brought the pane base, which draws a deck without panes too. The second palette brings the smaller one.
	await expect.poll(() => count('feybon.packed.css')).toBe(1);
	expect(sheets.indexOf('feybon.packed.css'), 'not before a second palette was asked for').toBeGreaterThan(sheets.indexOf('indaco.css'));
	for (const file of ['feybon.packed-panes.css', 'indaco.css', 'onyx.css', 'a11y-deuteranopia.css']) expect(count(file), file).toBe(1);
});

// A browser holds the parsed sheet of every address for as long as the page lives, so a new address per visit is memory that never
// comes back (docs/src/playground/single-slide-render.ts, SHIPPED_SHEETS_MAX).
test('a palette opened again keeps the address of its sheet', async ({ page }) => {
	await open(page);
	const address = () => page.evaluate((sel) => document.querySelector<HTMLIFrameElement>(sel)?.contentDocument?.getElementById('feybon-sheet')?.getAttribute('href'), FRAME);
	const visit = async (palette: string, title: string) => {
		await paste(page, deck(`palette: ${palette}`, title));
		await shown(page, title);
		return address();
	};
	const palettes = ['cuoio', 'indaco', 'onyx', 'laguna', 'carta', 'mustard', 'brina', 'atelier'];
	const first: Array<string | null | undefined> = [];
	for (const p of palettes) first.push(await visit(p, `First ${p}`));
	expect(new Set(first).size, 'each palette has its own sheet').toBe(palettes.length);
	for (const [i, p] of palettes.entries()) expect(await visit(p, `Again ${p}`), p).toBe(first[i]);
});

test('palettes still draw from the pane base when the smaller one cannot be had', async ({ page }) => {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	await page.route('**/feybon.packed.css', (route) => route.abort());
	await open(page);
	const failed = page.waitForEvent('requestfailed', (r) => r.url().endsWith('/feybon.packed.css'));
	for (const p of ['cuoio', 'indaco']) {
		await paste(page, deck(`palette: ${p}`, `Slide ${p}`));
		await shown(page, `Slide ${p}`);
	}
	await failed;
	await paste(page, deck('palette: onyx', 'After the failure'));
	expect((await shown(page, 'After the failure')).unpacked).toBe(false);
	expect(errors).toEqual([]);
});

test('a second switch that lands while the first palette is still loading wins', async ({ page }) => {
	await open(page);
	let release = () => {};
	const held = new Promise<void>((resolve) => {
		release = resolve;
	});
	await page.route('**/indaco.css', async (route) => {
		await held;
		await route.continue();
	});
	const asked = page.waitForRequest('**/indaco.css');
	await paste(page, deck('palette: indaco', 'Held slide'));
	await asked;
	await paste(page, deck('palette: onyx', 'Later slide'));
	const later = await shown(page, 'Later slide');
	const arrived = page.waitForResponse('**/indaco.css');
	release();
	await arrived;
	await paste(page, deck('palette: onyx', 'Last slide'));
	expect((await shown(page, 'Last slide')).tokens).toBe(later.tokens);
	await paste(page, deck('palette: indaco', 'Back to it'));
	expect((await shown(page, 'Back to it')).tokens).not.toBe(later.tokens);
});

for (const [name, front, body] of [
	['another size', 'palette: indaco\nsize: 1:1', undefined],
	['math, whose fonts load on demand', 'palette: indaco', 'Euler: $e^{x}$'],
	['panes', 'palette: indaco', '### Left\n\nOne.\n\n<!-- @meta{pane=list} -->\n\n### Right\n\n- two'],
] as const) {
	test(`a deck previews from the packed base: ${name}`, async ({ page }) => {
		const sheets = await open(page);
		await paste(page, deck(front, 'Packed slide', body));
		expect((await shown(page, 'Packed slide')).unpacked).toBe(false);
		expect(sheets).toContain('feybon.packed-panes.css');
	});
}

test('a visit that opens a deck without panes loads the smaller base, and draws a pane without a second download', async ({ page }) => {
	await page.addInitScript((source) => localStorage.setItem('feybon-studio-src-welcome', JSON.stringify(source)), deck('palette: indaco', 'Stored slide'));
	const sheets = await open(page);
	expect((await shown(page, 'Stored slide')).unpacked).toBe(false);
	expect(sheets).toContain('feybon.packed.css');
	expect(sheets).not.toContain('feybon.packed-panes.css');
	await paste(page, deck('palette: indaco', 'Pane slide', '### Left\n\nOne.\n\n<!-- @meta{pane=list} -->\n\n### Right\n\n- two'));
	expect((await shown(page, 'Pane slide')).unpacked).toBe(false);
	expect(sheets).not.toContain('feybon.packed-panes.css');
});

test('packed bases that do not load still preview, packed in the page', async ({ page }) => {
	await page.route('**/feybon.packed*.css', (route) => route.abort());
	await open(page);
	await paste(page, deck('palette: indaco', 'Fallback slide'));
	expect((await shown(page, 'Fallback slide')).unpacked).toBe(true);
});

test('a deck without panes still draws after the first slide when the engine folder is gone (offline, or a deploy)', async ({ page }) => {
	await open(page);
	await page.route('**/playground/v/**', (route) => route.fulfill({ status: 404, body: '' }));
	await paste(page, deck('palette: cuoio', 'After the deploy'));
	expect((await shown(page, 'After the deploy')).unpacked).toBe(false);
});

// The half rule before its import runs on into the base, so the engine wants the base as written too. That file must never hold the slide.
test('an imported theme with broken CSS draws while the whole base never answers, and draws again once it does', async ({ page }) => {
	const waiting: Route[] = [];
	await page.route(/\/palettes\/feybon(\.font-paths)?\.css$/, (route) => void waiting.push(route));
	await open(page);
	await paste(page, deck('palette: indaco', 'Broken theme'));
	await shown(page, 'Broken theme');
	const { default: JSZip } = await import('jszip');
	const zip = new JSZip();
	zip.file('torn.css', "section h2\n@import 'feybon';\n:root{--accent:#c2410c}");
	zip.file('manifest.json', JSON.stringify({ format: 'feybon-asset/1', kind: 'theme', items: [{ kind: 'theme', name: 'torn', label: 'Torn', essentials: { bg: '#ffffff', fg: '#101014', accent: '#c2410c' }, css: 'torn.css' }] }));
	await page.getByRole('button', { name: CHROME.library }).click();
	await page.locator('[data-testid="library-import-input"]').setInputFiles({ name: 'torn.feybon-theme.zip', mimeType: 'application/zip', buffer: await zip.generateAsync({ type: 'nodebuffer' }) });
	await expect(page.getByRole('button', { name: 'Select Torn' })).toBeVisible({ timeout: 20_000 });
	await page.keyboard.press('Escape');
	await openInspector(page);
	await page.getByRole('combobox', { name: 'Choose deck palette' }).click();
	await page.getByRole('option', { name: 'Torn' }).click();
	const accent = async () => (await shown(page, 'Broken theme')).tokens.split(' | ')[0];
	await expect.poll(accent, { timeout: 20_000 }).toBe('#c2410c');
	expect((await shown(page, 'Broken theme')).unpacked, 'drawn without the whole base').toBe(false);
	await expect.poll(() => waiting.length).toBeGreaterThan(0);
	// Drawn again: the sheet composed with the whole base has other text, so the frame's link has another address.
	const sheet = () => page.evaluate((sel) => document.querySelector<HTMLIFrameElement>(sel)?.contentDocument?.getElementById('feybon-sheet')?.getAttribute('href'), FRAME);
	const before = await sheet();
	for (const route of waiting) await route.continue();
	await expect.poll(async () => (await shown(page, 'Broken theme')).unpacked).toBe(true);
	await expect.poll(sheet).not.toBe(before);
	expect(await accent()).toBe('#c2410c');
});

/** Everything the slide on screen computes to: each element, with its `::before` and `::after`, and every property. */
const look = (page: Page) =>
	page.evaluate((sel) => {
		const doc = document.querySelector<HTMLIFrameElement>(sel)?.contentDocument;
		const section = doc?.querySelector('section');
		if (!doc?.defaultView || !section) return {};
		const view = doc.defaultView;
		const seen: Record<string, string> = {};
		for (const [i, el] of [section, ...section.querySelectorAll('*')].entries())
			for (const part of ['', '::before', '::after']) {
				const style = view.getComputedStyle(el, part || null);
				for (const p of style) seen[`${i} ${el.tagName}.${el.getAttribute('class') ?? ''}${part} ${p}`] = style.getPropertyValue(p);
			}
		return seen;
	}, FRAME);
/** The first few properties two looks disagree on. A whole diff of them takes the runner minutes to print. */
const differ = (a: Record<string, string>, b: Record<string, string>) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).slice(0, 12).map((k) => `${k}: ${a[k]} / ${b[k]}`);

// The page then holds the smaller base alone, which has no rule for a pane, and makes the pane one from it.
for (const [gone, answer] of [
	['a deploy took the engine folder away', (route: Route) => route.fulfill({ status: 404, body: '' })],
	['the network is gone', (route: Route) => route.abort('internetdisconnected')],
	['the network never answers', () => {}],
] as const) {
	test(`the first pane of a session looks the same once ${gone}`, async ({ page, browser }) => {
		const panes = (title: string) => deck('palette: indaco', title, '### Left\n\nOne.\n\n<!-- @meta{pane=list} -->\n\n### Right\n\n- two\n- three');
		const draw = async (p: Page) => {
			await paste(p, panes('Late pane'));
			await shown(p, 'Late pane');
			await p.evaluate((sel) => document.querySelector<HTMLIFrameElement>(sel)?.contentDocument?.fonts.ready.then(() => true), FRAME);
			// Settled: two readings in a row agree.
			let seen = await look(p);
			await expect
				.poll(async () => {
					const before = seen;
					seen = await look(p);
					return differ(before, seen);
				})
				.toEqual([]);
			return seen;
		};
		// A browser of its own, on the welcome deck, which brings the shipped pane base: this look comes from that file.
		const online = await (await browser.newContext()).newPage();
		expect(await open(online)).toContain('feybon.packed-panes.css');
		const want = await draw(online);
		expect(Object.keys(want).some((k) => k.includes('FEY-PANE'))).toBe(true);
		await online.context().close();

		await page.addInitScript((source) => localStorage.setItem('feybon-studio-src-welcome', JSON.stringify(source)), deck('palette: indaco', 'Stored slide'));
		const sheets = await open(page);
		await shown(page, 'Stored slide');
		expect(sheets, 'the session started on the smaller base').not.toContain('feybon.packed-panes.css');
		// Fonts stay: a browser keeps those it has shown, and a missing one would move the text for a reason of its own.
		await page.route(/\/playground\/v\/.*(?<!\.woff2)$/, answer);
		expect(differ(want, await draw(page))).toEqual([]);
	});
}

import { expect, type Page, test } from '@playwright/test';
import { waitForStudioPaint } from './studio-fixture';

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
		el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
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
	for (const file of ['feybon.packed.css', 'indaco.css', 'onyx.css', 'a11y-deuteranopia.css']) expect(count(file), file).toBe(1);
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

for (const [name, front, body, base] of [
	['another size', 'palette: indaco\nsize: 1:1', undefined, 'feybon.packed.css'],
	['math, whose fonts load on demand', 'palette: indaco', 'Euler: $e^{x}$', 'feybon.packed.css'],
	['panes', 'palette: indaco', '### Left\n\nOne.\n\n<!-- @meta{pane=list} -->\n\n### Right\n\n- two', 'feybon.packed-panes.css'],
] as const) {
	test(`a deck previews from the packed base: ${name}`, async ({ page }) => {
		const sheets = await open(page);
		await paste(page, deck(front, 'Packed slide', body));
		expect((await shown(page, 'Packed slide')).unpacked).toBe(false);
		expect(sheets).toContain(base);
	});
}

test('a packed base that does not load still previews, packed in the page', async ({ page }) => {
	await page.route('**/feybon.packed.css', (route) => route.abort());
	await open(page);
	await paste(page, deck('palette: indaco', 'Fallback slide'));
	expect((await shown(page, 'Fallback slide')).unpacked).toBe(true);
});

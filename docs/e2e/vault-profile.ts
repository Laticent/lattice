import { rm } from 'node:fs/promises';
import { type BrowserContext, test as base, expect, type Page } from '@playwright/test';
import { appendToEditor, deckEditorText as editorText } from './studio-fixture';

// The shipped deck store on real engines: decks live in the storage vault (vault slice 3), which the suite's
// `lattice-deck-storage: local` pin keeps out of every other spec. A spec about what users actually run opens its
// own persistent profile here and calls `onVault` first.
//
// A PERSISTENT PROFILE PER TEST, as vault.spec.ts explains: WebKit refuses OPFS in an ephemeral context.
// `webkit-phone` is Linux WebKit at an iPhone's size, NOT iOS: iOS Safari stays UNVERIFIED.

export const test = base.extend<{ profile: BrowserContext }>({
	profile: async ({ playwright, browserName, baseURL }, use, testInfo) => {
		const u = testInfo.project.use;
		const dir = testInfo.outputPath('profile');
		const ctx = await playwright[browserName].launchPersistentContext(dir, {
			baseURL,
			viewport: u.viewport,
			userAgent: u.userAgent,
			deviceScaleFactor: u.deviceScaleFactor,
			isMobile: u.isMobile,
			hasTouch: u.hasTouch,
		});
		// A persistent context takes no storageState, so set the config's notice pin here: notices are logged, not drawn.
		await ctx.addInitScript(() => {
			try {
				localStorage.setItem('lattice-notices', 'record');
			} catch {
				// about:blank has no localStorage.
			}
		});
		await use(ctx);
		await ctx.close();
		// A profile is ~15 MB with lock symlinks; leaving it races any tool that walks the tree.
		await rm(dir, { recursive: true, force: true });
	},
});

/** The shipped direction: `gotoStudio` keeps decks in localStorage unless the key already says `vault`. */
export async function onVault(page: Page): Promise<void> {
	await page.addInitScript(() => {
		if (localStorage.getItem('lattice-deck-storage') === null) localStorage.setItem('lattice-deck-storage', 'vault');
	});
}

/** On a phone the editor sits behind the Edit tab (one pane at a time) and may open in Compose: show the Markdown
 *  source before reading or typing. */
export async function showEditor(page: Page): Promise<void> {
	if (await page.getByLabel('Deck source').isVisible()) return;
	const tab = page.getByRole('tab', { name: 'Edit', exact: true });
	if (await tab.count()) await tab.first().click();
	const source = page.getByRole('button', { name: 'Markdown source', exact: true });
	if (!(await page.getByLabel('Deck source').isVisible()) && (await source.count())) await source.first().click();
	await expect(page.getByLabel('Deck source')).toBeVisible();
}

/** The deck editor's text, with the editor shown first. */
export async function deckEditorText(page: Page): Promise<string | null> {
	await showEditor(page);
	return editorText(page);
}

/** Type at the end of the deck editor, with the editor shown first. */
export async function type(page: Page, text: string): Promise<void> {
	await showEditor(page);
	await appendToEditor(page, text);
}

import fs from 'node:fs';
import { storagePin } from './storage-pin';
import { CHROME, expect, expectNotice, gotoStudio, livePreview, setEditorContent, shareExport, test } from './studio-fixture';

// A SAVED THEME AND COMPONENT SURVIVE THE SOURCE HANDOFFS, on the real Studio (HARD
// RULE #23). 2026-09-23-portable-packages.md §1 found three ways they didn't:
//
//   1. The Markdown export passed an EMPTY component list, so a saved component's
//      slides arrived unstyled.
//   2. The Marp bundle looked for a saved theme among the site's shipped themes,
//      found nothing, and shipped the deck in `indaco` without a word.
//   3. A theme saved under a shipped name (`indaco`) re-skinned every deck that
//      says `palette: indaco`.
//
// The unit suites pin each function. This drives the path a person uses: Foundry
// saves into the real IndexedDB store, the real Share sheet runs the real exporters,
// and the oracle is the downloaded file.

type Page = Parameters<typeof gotoStudio>[0];

async function openFoundry(page: Page) {
	await page.getByRole('button', { name: CHROME.workspaceLauncher }).click();
	await page.getByRole('menuitem', { name: /Foundry/ }).click();
	await expect(page.getByRole('button', { name: 'Back to Compose' })).toBeVisible();
}

async function retype(page: Page, label: string, text: string) {
	await page.getByRole('textbox', { name: label }).click();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type(text);
}

const COMPONENT = 'probe-box';
const THEME = 'probe-brand';
const DECK = `---
theme: ${THEME}
---

<!-- @meta{class=${COMPONENT}} -->

## Boxed

A saved component in a saved theme.
`;

async function download(page: Page, format: 'markdown' | 'marp' | 'lattice'): Promise<string> {
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const [file] = await Promise.all([page.waitForEvent('download'), shareExport(page, format)]);
	const path = await file.path();
	const out = process.env.LATTICE_EVIDENCE_DIR;
	if (out) fs.copyFileSync(path, `${out}/${file.suggestedFilename()}`);
	await page.keyboard.press('Escape');
	return path;
}

/** Foundry saves a theme and a component into the real store, and the deck uses both. */
async function saveProbes(page: Page) {
	await gotoStudio(page);
	await openFoundry(page);

	await page.getByRole('textbox', { name: 'Theme name' }).fill(THEME);
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expectNotice(page, /Saved .*theme library/);

	await page.getByRole('button', { name: 'Component', exact: true }).click();
	await page.getByRole('textbox', { name: 'Component name' }).fill(COMPONENT);
	await retype(page, 'Component skeleton', `<!-- @meta{class=${COMPONENT}} -->\n\n## Boxed\n\nBody.`);
	await retype(page, 'Component CSS', `section.${COMPONENT} { outline: 3px solid var(--accent); }\nsection.${COMPONENT} h2 { color: var(--accent); }`);
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expectNotice(page, new RegExp(`Saved .*${COMPONENT}`));

	await page.getByRole('button', { name: 'Back to Compose' }).click();
	await setEditorContent(page, DECK);
}

// The Markdown export is the deck source and nothing else (2026-11-16-markdown-export-is-the-source.md): it NAMES the
// saved theme and component, says so, and points at .lattice, which carries them (the next test). The Marp bundle still
// carries both.
test('the Markdown export is the bare source and names what it leaves out; the Marp bundle carries both', async ({ page }) => {
	test.slow();
	await saveProbes(page);

	const md = fs.readFileSync(await download(page, 'markdown'), 'utf8');
	expect(md, 'the Markdown export is the deck source, byte for byte').toBe(DECK);
	expect(md).not.toMatch(/<style|@theme|@import/);
	await expectNotice(page, '.lattice');

	const { default: JSZip } = await import('jszip');
	const zip = await JSZip.loadAsync(fs.readFileSync(await download(page, 'marp')));
	const names = Object.keys(zip.files);
	const theme = names.find((n) => n.endsWith(`/palettes/${THEME}.css`));
	expect(theme, `the Marp bundle carries palettes/${THEME}.css (had: ${names.filter((n) => n.includes('palettes/')).join(', ')})`).toBeTruthy();
	expect(names.some((n) => n.endsWith('/palettes/indaco.css')), 'no silent indaco fallback').toBe(false);
	const deck = names.find((n) => /\/[^/]+\.md$/.test(n) && !/README|AGENTS/.test(n));
	expect(await zip.file(deck ?? '')?.async('string'), 'the Marp deck embeds the saved component').toContain(`section.${COMPONENT} h2`);
});

// §4: a `.lattice` project carries the saved packages the deck uses, and opening it in a
// Studio that has never seen them adds them to that Library and renders the deck with them.
// The second profile is a fresh browser context: its own IndexedDB, so nothing leaks across.
test('a .lattice project carries its saved theme and component to another Studio', async ({ page, browser }) => {
	test.slow();
	await saveProbes(page);
	// What the deck renders with, read inside the preview: the theme's accent and the outline
	// the component's rule sets. The origin is the reference the other Studio must match.
	//
	// A read can land on a section the preview has just replaced. Playwright finds the element, then evaluates on it in a
	// second round trip, and a re-render in between leaves the handle detached, where every computed style reads "".
	// That is how nightly run 47452132610 read an origin accent of "" and failed. So each read returns null when its
	// section is no longer in the document, and every value below comes from a poll that waited for a connected read.
	const rendered = (pg: Page) =>
		livePreview(pg)
			.locator(`section.${COMPONENT}`)
			.first()
			.evaluate((s) => {
				if (!s.isConnected) return null;
				const probe = document.createElement('i');
				probe.style.color = 'var(--accent)';
				s.append(probe);
				const accent = getComputedStyle(probe).color;
				probe.remove();
				return { accent, outline: getComputedStyle(s).outlineStyle };
			});
	// WAIT FOR THE SAVED CSS, not for the section. Saving a component refreshes the Studio's component list from
	// IndexedDB, and the preview takes the component's CSS from that list, so a deck set right after the save can render
	// once before the list lands and again, styled, when it does. Reading the first render went red 3 times in 10 at four
	// workers on main (outline "" in a frame that styled itself about 0.5 s later). The outline is the signal: it can only
	// read `solid` once the saved CSS is in the frame, and a component that never styles still fails here.
	type Rendered = NonNullable<Awaited<ReturnType<typeof rendered>>>;
	let read: Rendered | null = null;
	await expect.poll(async () => (read = await rendered(page))?.outline ?? null, { message: 'the saved component renders at the origin' }).toBe('solid');
	const origin = read as unknown as Rendered;
	const file = await download(page, 'lattice');
	const { default: JSZip } = await import('jszip');
	const zip = await JSZip.loadAsync(fs.readFileSync(file));
	const names = Object.keys(zip.files);
	expect(names, 'the project carries the theme package').toContain(`packages/palette/${THEME}/${THEME}.css`);
	expect(names, 'the project carries the component package').toContain(`packages/component/${COMPONENT}/${COMPONENT}.styles.css`);

	// A fresh context takes no pins from the config, so log its notices here as the config does.
	const other = await browser.newContext({ baseURL: new URL(page.url()).origin, acceptDownloads: true, storageState: storagePin({ tier: false, deck: false }) });
	try {
		const p2 = await other.newPage();
		await gotoStudio(p2);
		// The arm that lets the accent check fail: before the import, the other Studio's
		// accent (its site palette) is not the saved theme's.
		let before: string | null = null;
		const accentNow = () => livePreview(p2).locator('section').first().evaluate((s) => {
			if (!s.isConnected) return null;
			const probe = document.createElement('i');
			probe.style.color = 'var(--accent)';
			s.append(probe);
			const accent = getComputedStyle(probe).color;
			probe.remove();
			return accent;
		});
		await expect.poll(async () => (before = await accentNow()), { message: 'the other Studio renders its own accent' }).not.toBeNull();
		expect(before).not.toBe(origin.accent);
		// By name: Playwright's download path has no extension, and the Studio picks the reader by it.
		await p2.locator('[data-testid="deck-import-input"]').setInputFiles({ name: 'probe.lattice', mimeType: 'application/zip', buffer: fs.readFileSync(file) });
		await expectNotice(p2, /Added the deck's 1 theme\(s\) \+ 1 component\(s\) to your Library/, { timeout: 30_000 });
		// The oracle is the render. The component's rule outlines the section (nothing else in the engine sets `outline`); the
		// theme's accent must match the origin's, and it is not the site palette's (the
		// other Studio falls back to that when the deck's theme is unknown).
		await expect(livePreview(p2).locator(`section.${COMPONENT}`).first()).toBeVisible({ timeout: 40_000 });
		await expect.poll(() => rendered(p2)).toEqual(origin);

		// Opening a file is not asking to change your Library. The same file again writes
		// nothing; a copy whose theme DIFFERS from the saved one lands under a new name and the
		// opened deck follows it, so the theme B already had is left as it was.
		const reopen = async (buffer: Buffer) => p2.locator('[data-testid="deck-import-input"]').setInputFiles({ name: 'probe.lattice', mimeType: 'application/zip', buffer });
		await reopen(fs.readFileSync(file));
		await expectNotice(p2, /already in your Library, unchanged/, { timeout: 30_000 });
		const tampered = await JSZip.loadAsync(fs.readFileSync(file));
		const themePath = `packages/palette/${THEME}/${THEME}.css`;
		const themeCss = await tampered.file(themePath)!.async('string');
		tampered.file(themePath, `${themeCss}\n:root { --accent: #ff00aa; }\n`);
		await reopen(await tampered.generateAsync({ type: 'nodebuffer' }));
		await expectNotice(p2, new RegExp(`theme “${THEME}” → “${THEME}-2”`), { timeout: 30_000 });
		await expect.poll(async () => (await rendered(p2))?.accent ?? null).toBe('rgb(255, 0, 170)');
	} finally {
		await other.close();
	}
});

test('a theme saved under a shipped name is stored as <name>-custom', async ({ page }) => {
	test.slow();
	await gotoStudio(page);
	await openFoundry(page);
	await page.getByRole('textbox', { name: 'Theme name' }).fill('indaco');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expectNotice(page, /“indaco” is a shipped name, so this saved as “indaco-custom”/);

	// A LATER session typing the same shipped name must meet the duplicate guard, not
	// overwrite the first theme: the guard asks about `indaco-custom`, the name the store uses.
	await page.reload();
	await gotoStudio(page);
	await openFoundry(page);
	await page.getByRole('textbox', { name: 'Theme name' }).fill('indaco');
	await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
});

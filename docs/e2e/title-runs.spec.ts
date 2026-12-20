import { mkdirSync, readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { connectMockModel, routeMockModel, say, toolCall } from './mock-model';
import { CHROME, enterPresent, expect, gotoStudio, openChatAtWidth, openDeckSettingsAt, openSection, persistedSource, setEditorContent, test } from './studio-fixture';

// A SLIDE TITLE'S MARKS, ON THE FOUR STUDIO SURFACES THAT LIST TITLES (engineering/decisions/2026-12-20-title-text-and-runs.md).
// `TitleRuns` (ui/title-runs.tsx) draws each run inside the elements its marks name. Each surface must draw the marks on
// the real DOM, and every string that is not drawn (an aria-label, a row's text for search) keeps the plain words: no
// `*`, no backtick, no tag. The deck is the shipped demo, examples/title-runs.md, read from disk.
//   · The slide rail at the Read stop, where pills show titles (`readLabels`).
//   · Present's section rail: the current section's name, from a `divider` slide.
//   · The Motion tab's targets: one row per chart slide (the funnel).
//   · The chat's change card: a row's detail names the old and new title. The model is MOCKED (HARD RULE #24).
// Each test shoots its surface at its width in light, then dark, for a human to look at (.scratch/title-runs-shots/).

const DECK = readFileSync(new URL('../../examples/title-runs.md', import.meta.url), 'utf8');
const SHOTS = new URL('../../.scratch/title-runs-shots/', import.meta.url);
mkdirSync(SHOTS, { recursive: true });
const WIDTHS = [
	[1440, 900],
	[820, 1180],
	[390, 844],
] as const;

/** No Markdown or HTML survives into a plain string. */
const PLAIN = /^[^*`<>~]*$/;

const shot = (page: Page, surface: string, w: number, mode: 'light' | 'dark') => page.screenshot({ path: new URL(`${surface}-${w}-${mode}.png`, SHOTS).pathname });

/** Load the demo deck where the source editor is on screen (a phone hides it), set the mode from the Studio's own toggle
 *  (a modal surface makes its menu inert, so it goes first), then take the width under test. */
async function loadDeck(page: Page, mode: 'light' | 'dark') {
	// `astro dev`'s own toolbar sits over the bottom of a phone screen, where Present's rail is. A built site (`astro
	// preview`, the suite's server) has none, so this changes nothing there.
	await page.addInitScript(() => {
		document.addEventListener('DOMContentLoaded', () => {
			const st = document.createElement('style');
			st.textContent = 'astro-dev-toolbar{display:none!important}';
			document.head.append(st);
		});
	});
	await page.setViewportSize({ width: 1440, height: 900 });
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await expect.poll(() => persistedSource(page)).toContain('Most deals stall at *legal review*.');
	if (mode === 'dark') await toDark(page);
	await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
}

/** Dark from the ☰ menu at 1440, where it is a menu. Not `setMode`: its phone test looks for a visible "Menu" button, and
 *  the desktop Craft rail now has one too (it opens the "More controls" menu), so it waits for the phone drawer. */
async function toDark(page: Page) {
	await page.getByRole('button', { name: /^(Menu|More controls)$/ }).filter({ visible: true }).first().click();
	await page.getByRole('menu', { name: 'More controls' }).getByRole('menuitemradio', { name: 'Dark', exact: true }).click();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('menu', { name: 'More controls' })).toHaveCount(0);
}

/** The runs inside `scope` draw `tag` holding exactly `text`. */
const mark = (scope: Locator, tag: string, text: string) => scope.locator(`[data-slot="title-runs"] ${tag}`).filter({ hasText: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) });

for (const [w, h] of WIDTHS) {
	for (const mode of ['light', 'dark'] as const) {
		test(`the slide rail at the Read stop draws each title's marks, its labels plain, at ${w}px, ${mode} @crosswidth`, async ({ page }) => {
			test.setTimeout(120_000);
			await loadDeck(page, mode);
			// The dial's Read stop, from the Studio's own control; the posture holds across the resize.
			await page.getByRole('button', { name: CHROME.postureStops[0] }).click();
			await page.setViewportSize({ width: w, height: h });
			const rail = page.locator('nav[data-strip="pills"]');
			// The pill names the slide in plain words, and draws "costs" in italics.
			const pill = rail.getByRole('button', { name: 'Slide 3 — Revenue grew; costs grew faster.', exact: true });
			await expect(pill).toBeVisible({ timeout: 30_000 });
			await expect(mark(pill, 'em', 'costs')).toHaveCount(1);
			await expect(pill.locator('[data-slot="title-runs"]')).toHaveText('Revenue grew; costs grew faster.');
			// Every mark the deck uses, each in its own element, on its own pill.
			const on = (n: number, title: string) => rail.getByRole('button', { name: `Slide ${n} — ${title}`, exact: true });
			await expect(mark(on(1, 'A title keeps its italics in the Studio.'), 'em', 'italics')).toHaveCount(1);
			await expect(mark(on(2, 'Why costs grew faster'), 'em', 'costs')).toHaveCount(1);
			await expect(mark(on(4, 'Set --fs-title once, in the theme.'), 'code', '--fs-title')).toHaveCount(1);
			await expect(mark(on(5, 'Most deals stall at legal review.'), 'em', 'legal review')).toHaveCount(1);
			await expect(mark(on(6, 'H2O and E = mc2'), 'sub', '2')).toHaveCount(1);
			await expect(mark(on(6, 'H2O and E = mc2'), 'sup', '2')).toHaveCount(1);
			await expect(mark(on(7, 'The one number that moved: churn fell to 2%.'), 'mark', 'one number')).toHaveCount(1);
			await expect(mark(on(7, 'The one number that moved: churn fell to 2%.'), 'u', 'moved')).toHaveCount(1);
			await expect(mark(on(8, 'The launch moves from March to May.'), 's', 'March')).toHaveCount(1);
			// No pill's label carries Markdown or a tag.
			const labels = await rail.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
			expect(labels.filter((l) => l.startsWith('Slide '))).toHaveLength(8);
			for (const l of labels) expect(l).toMatch(PLAIN);
			await pill.scrollIntoViewIfNeeded();
			await shot(page, 'slide-rail', w, mode);
		});

		test(`Present's section rail draws the section's marks, its jump labels plain, at ${w}px, ${mode} @crosswidth`, async ({ page }) => {
			test.setTimeout(120_000);
			await loadDeck(page, mode);
			await page.setViewportSize({ width: w, height: h });
			const dialog = await enterPresent(page);
			const title = dialog.locator('.latt-rail-title');
			// Jump into Section 01 from the rail itself; its segment's label is the section's plain name.
			const seg = dialog.getByRole('button', { name: 'Go to slide 3 — Why costs grew faster', exact: true });
			await expect(seg).toBeAttached({ timeout: 30_000 });
			await seg.click();
			await expect(mark(title, 'em', 'costs')).toBeVisible();
			await expect(title).toHaveText('Why costs grew faster');
			const jumps = await dialog.locator('.latt-rail-track button[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
			for (const l of jumps) expect(l).toMatch(PLAIN);
			expect(jumps).toContain('Go to slide 7 — H2O and E = mc2');
			// Section 02 draws its subscript and superscript.
			await dialog.getByRole('button', { name: 'Go to slide 7 — H2O and E = mc2', exact: true }).click();
			await expect(mark(title, 'sub', '2')).toBeVisible();
			await expect(mark(title, 'sup', '2')).toBeVisible();
			await expect(title).toHaveText('H2O and E = mc2');
			await dialog.getByRole('button', { name: 'Go to slide 3 — Why costs grew faster', exact: true }).click();
			await expect(mark(title, 'em', 'costs')).toBeVisible();
			// Wake the dock's chrome so the shot shows the rail as a presenter sees it.
			await page.mouse.move(w / 2, h / 2);
			await page.mouse.move(w / 2 + 5, h / 2 + 5);
			await shot(page, 'present-rail', w, mode);
		});

		// THE STAGE WINDOW, the room's surface: its rail is only the hairline progress track; the section title is hidden
		// by design (smoke.js, `#latt-chrome .latt-rail-title{display:none}`), so no title, styled or not, reaches the room.
		// Driven in the real popup (HARD RULE #23): the title stays hidden on a styled section, and the jump labels are
		// plain. The Stage is offered at md and up, so this runs at the desktop width only.
		if (w === 1440) {
			test(`the Stage window keeps the section title off the room's screen, its jump labels plain, ${mode} @crosswidth`, async ({ page, context }) => {
				test.setTimeout(120_000);
				await loadDeck(page, mode);
				const dialog = await enterPresent(page);
				const popup = context.waitForEvent('page');
				await dialog.getByRole('button', { name: 'Stage' }).click();
				const stage = await popup;
				await expect(stage.locator('html')).toHaveAttribute('data-stage-ready', '', { timeout: 30_000 });
				// With a Stage open the rail lives in it (audience furniture), so its jumps are pressed there.
				await stage.getByRole('button', { name: 'Go to slide 3 — Why costs grew faster', exact: true }).click();
				await stage.mouse.move(600, 400);
				await stage.mouse.move(610, 410);
				const title = stage.locator('.latt-rail-title');
				await expect(mark(title, 'em', 'costs')).toHaveCount(1);
				expect(await title.evaluate((el) => getComputedStyle(el).display)).toBe('none');
				const jumps = await stage.locator('.latt-rail-track button[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
				expect(jumps).toContain('Go to slide 7 — H2O and E = mc2');
				for (const l of jumps) expect(l).toMatch(PLAIN);
				await stage.screenshot({ path: new URL(`stage-rail-${w}-${mode}.png`, SHOTS).pathname });
			});
		}

		test(`the Motion tab's targets draw the funnel title's marks, its row label plain, at ${w}px, ${mode} @crosswidth`, async ({ page }) => {
			test.setTimeout(120_000);
			await loadDeck(page, mode);
			await page.setViewportSize({ width: w, height: h });
			await openDeckSettingsAt(page, w);
			await openSection(page, CHROME.deckTab.motion);
			const row = page.getByRole('button', { name: 'Go to slide 5, Most deals stall at legal review.', exact: true });
			await expect(row).toBeVisible({ timeout: 30_000 });
			await expect(mark(row, 'em', 'legal review')).toBeVisible();
			await expect(row.locator('[data-slot="title-runs"]')).toHaveText('Most deals stall at legal review.');
			await row.scrollIntoViewIfNeeded();
			await shot(page, 'motion-sheet', w, mode);
		});

		test(`the chat's change card draws the old and new titles' marks at ${w}px, ${mode} @crosswidth`, async ({ page }) => {
			test.setTimeout(120_000);
			await mockModel(page);
			await loadDeck(page, mode);
			await page.setViewportSize({ width: w, height: h });
			await openChatAtWidth(page, w);
			await page.getByRole('textbox', { name: 'Message Mastro' }).fill('lead slide 3 with the number');
			await page.getByRole('button', { name: 'Send', exact: true }).click();
			const card = page.locator('[data-proposal-card]');
			await expect(card).toBeVisible({ timeout: 30_000 });
			const row = card.locator('[data-change-row]');
			await expect(row).toHaveCount(1);
			await expect(mark(row, 'em', '40%')).toBeVisible();
			await expect(mark(row, 'em', 'costs')).toBeVisible();
			// The detail's words are the plain titles, joined; the row's buttons name the slide, never the Markdown.
			await expect(row.locator('[data-slot="title-runs"]')).toHaveText('Revenue grew; costs grew faster. → Revenue grew 40%');
			const labels = await row.locator('[aria-label]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
			expect(labels).toContain('Apply: Slide 3');
			for (const l of labels) expect(l).toMatch(PLAIN);
			await row.scrollIntoViewIfNeeded();
			await shot(page, 'change-card', w, mode);
		});
	}
}

// THE MOCKED MODEL (the pattern of chat-change-card.spec.ts): one `edit_slides` call that retitles slide 3 with a styled run.
const EDITS = [{ action: 'replace', slide: 3, body: '<!-- @meta{layout=content} -->\n\n## Revenue grew *40%*\n\n- Italic stresses the one word the claim turns on.' }];
const SUMMARY = 'I led slide 3 with the number.';

/** The mocked model (HARD RULE #24): its first answer proposes EDITS, every later one is a plain reply. */
async function mockModel(page: Page): Promise<void> {
	await connectMockModel(page);
	await routeMockModel(page, (_messages, n) => (n === 1 ? toolCall('edit_slides', { edits: EDITS, summary: SUMMARY }) : say(SUMMARY)));
}

import { schedulerDrained } from './barriers';
import { countDocuments, documentsMade } from './preview-documents';
import { expect, gotoStudio, livePreview, SHARE_EXPORTS, setEditorContent, test } from './studio-fixture';

// Print builds the designed PDF and opens it (window.open in a browser); the stub counts opens instead of opening a tab.
const stubOpen = () => {
	window.open = () => {
		const w = window as unknown as { __opened?: number };
		w.__opened = (w.__opened ?? 0) + 1;
		return {} as Window;
	};
};
const opened = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as { __opened?: number }).__opened ?? 0);

// The Print drawer must not build a preview document per page. WebKit never frees a destroyed
// preview document (preview-pool.tsx has the measurements), so on an iPad every document the
// drawer built was memory the tab kept for the rest of the session.
//
// Measured on the real Studio before the drawer's cells moved onto the preview pool (documents
// created; `documentsMade` counts each iframe AND each srcdoc write, so one document reads 2):
//
//   first open        +2    5 sheet flips at 1-up  +10    switch to 4-up  +8
//   2 flips at 4-up  +16    reopen                 +2     print, then reprint unchanged  +2, +2
//
// After: flips +0, reprint +0, including on a deck that alternates Mermaid and plain slides. Opening still builds the pool's first frame (+2), and 4-up grows
// the pool to four frames once (+6); both are one-time, not per page.
//
// The drawer then stayed mounted only while the Share sheet was open, so each reopen built the
// pool's first frame again (+2) and a print after it a fresh print frame (+2). The sheet is now kept
// mounted (`PanelSheet persistent`), and the drawer with it, hidden and frozen between shows.

test.describe.configure({ timeout: 240_000 });

// Every other slide is a Mermaid diagram: whether a slide has one is part of a pooled frame's
// shape, so a per-slide flag made each flip between the two kinds a full document rewrite.
const slide = (i: number) => (i % 2 ? `## Slide ${i}\n\nBody ${i}.` : `## Slide ${i}\n\n\`\`\`mermaid\ngraph LR\n  A${i} --> B${i}\n\`\`\``);
const DECK = `---\ntitle: Probe\n---\n\n${Array.from({ length: 12 }, (_, i) => slide(i + 1)).join('\n\n---\n\n')}\n`;

test('paging the Print drawer and reprinting build no new preview documents', async ({ page }) => {
	await page.addInitScript(stubOpen);
	await countDocuments(page);
	await page.setViewportSize({ width: 1440, height: 900 });
	await gotoStudio(page);
	await setEditorContent(page, DECK);

	const dialog = page.getByRole('dialog');
	const next = dialog.getByRole('button', { name: 'Next sheet' });
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	await dialog.getByRole('button', { name: SHARE_EXPORTS.print.row }).click();
	await expect(next).toBeEnabled({ timeout: 60_000 });
	await expect(dialog.getByRole('img', { name: 'Print preview slide 1' })).toBeVisible();
	// The pool assigns its frames on a short debounce, so count from once they exist.
	const frames = dialog.locator('[data-slide-frame] iframe');
	await expect(frames).toHaveCount(1, { timeout: 30_000 });

	let before = await documentsMade(page);
	for (let i = 2; i <= 6; i++) {
		await next.click();
		await expect(dialog.getByRole('img', { name: `Print preview slide ${i}` })).toBeVisible();
	}
	expect(await documentsMade(page), 'five sheet flips at 1-up re-point the pooled frame').toBe(before);

	await dialog.getByRole('radio', { name: '4-up', exact: true }).click();
	// Slide 6 was showing, so 4-up clamps to the last sheet (slides 9–12); two flips wrap to
	// sheet 1 and then sheet 2.
	await expect(dialog.getByRole('img', { name: 'Print preview slide 12' })).toBeVisible();
	await expect(frames).toHaveCount(4, { timeout: 30_000 });
	before = await documentsMade(page);
	await next.click();
	await expect(dialog.getByRole('img', { name: 'Print preview slide 1' })).toBeVisible();
	await next.click();
	await expect(dialog.getByRole('img', { name: 'Print preview slide 8' })).toBeVisible();
	expect(await documentsMade(page), 'two sheet flips at 4-up re-point the four pooled frames').toBe(before);

	// Print builds the designed PDF and opens it; a second Print with nothing changed opens the same PDF and builds nothing.
	await dialog.getByRole('radio', { name: '1-up', exact: true }).click();
	const print = dialog.getByRole('button', { name: 'Print', exact: true });
	await print.click();
	await expect.poll(() => opened(page), { timeout: 120_000 }).toBe(1);
	await expect(print).toBeEnabled({ timeout: 60_000 });
	before = await documentsMade(page);
	await print.click();
	await expect.poll(() => opened(page), { timeout: 60_000 }).toBe(2);
	expect(await documentsMade(page), 'reprinting the same deck opens the PDF it already built').toBe(before);
});

test('reopening the Print drawer builds no preview documents, and each open starts from the defaults', async ({ page }) => {
	await page.addInitScript(stubOpen);
	await countDocuments(page);
	await page.setViewportSize({ width: 1440, height: 900 });
	await gotoStudio(page);
	await setEditorContent(page, DECK);

	const dialog = page.getByRole('dialog');
	const share = page.getByRole('button', { name: 'Share', exact: true });
	const frames = dialog.locator('[data-slide-frame] iframe');
	const print = dialog.getByRole('button', { name: 'Print', exact: true });
	const openPrint = async () => {
		await share.click();
		await dialog.getByRole('button', { name: SHARE_EXPORTS.print.row }).click();
		await expect(dialog.getByRole('img', { name: 'Print preview slide 1' })).toBeVisible({ timeout: 60_000 });
		await expect(print).toBeEnabled({ timeout: 60_000 });
	};
	// The close button, not Escape.
	const close = async () => {
		await dialog.getByRole('button', { name: 'Close', exact: true }).click();
		await expect(dialog).toHaveCount(0);
	};
	// Paper and orientation each have an "Auto": index 0 is paper's, 1 is orientation's.
	const defaults = async () => {
		for (const [name, i] of [['1-up', 0], ['Color', 0], ['Auto', 0], ['Auto', 1]] as const) {
			await expect(dialog.getByRole('radio', { name, exact: true }).nth(i)).toHaveAttribute('aria-checked', 'true');
		}
	};

	await openPrint();
	await expect(frames).toHaveCount(1, { timeout: 30_000 });
	// Leave the drawer off its defaults, on a later sheet, with a PDF built.
	await print.click();
	await expect.poll(() => opened(page), { timeout: 120_000 }).toBe(1);
	await expect(print).toBeEnabled({ timeout: 60_000 });
	await dialog.getByRole('radio', { name: '4-up', exact: true }).click();
	await dialog.getByRole('radio', { name: 'Black & white', exact: true }).click();
	await dialog.getByRole('radio', { name: 'A4', exact: true }).click();
	await expect(frames).toHaveCount(4, { timeout: 30_000 });
	await dialog.getByRole('button', { name: 'Next sheet' }).click();
	await expect(dialog.getByRole('img', { name: 'Print preview slide 5' })).toBeVisible();
	await expect(print).toBeEnabled({ timeout: 60_000 });

	// 1 — edit the deck while the sheet is closed. The kept drawer is frozen: nothing in it moves.
	await close();
	// The sheet drops back to its menu once it has slid out, which hides the drawer.
	await expect(page.locator('div[hidden] .pod-stage')).toHaveCount(1);
	await page.evaluate(() => {
		const w = window as unknown as { __printMutations: number };
		w.__printMutations = 0;
		const root = document.querySelector('div[hidden] .pod-stage')?.closest('[hidden]');
		if (!root) throw new Error('the closed Print drawer is not in the page');
		new MutationObserver((list) => { w.__printMutations += list.length; }).observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
	});
	const takeMutations = () => page.evaluate(() => {
		const w = window as unknown as { __printMutations: number };
		const n = w.__printMutations;
		w.__printMutations = 0;
		return n;
	});
	// Settled: the pool answers the hide on its own pass, which is not a keystroke. It releases each
	// slot RELEASE_GRACE (600 ms, preview-pool.tsx) after its tile leaves the band, and hides the
	// released slot's box. Wait for that signal, every slot box hidden, and only then start counting:
	// a poll for "no mutations" passed on its first read, before the release, and the release then
	// landed among the keystrokes as 4 style writes (measured with no edit at all: the same 4, 480 ms
	// after the observer went on).
	await expect
		.poll(() =>
			page.evaluate(() => {
				const root = document.querySelector('div[hidden] .pod-stage')?.closest('[hidden]');
				const boxes = [...(root?.querySelectorAll('[data-slide-frame]') ?? [])].map((f) => f.parentElement as HTMLElement);
				return boxes.length > 0 && boxes.every((b) => b.style.visibility === 'hidden');
			}),
			{ timeout: 10_000 },
		)
		.toBe(true);
	await takeMutations();
	// A slide ADDED, not just text: the kept drawer must not read 13 markdown slides against the
	// 12 sections it rendered before the close, take the per-cell fallback, and drop its pool.
	await setEditorContent(page, `${DECK.replace('Body 1.', 'Body one, edited while the sheet was closed.')}\n---\n\n## Slide 13\n\nBody 13.\n`);
	// An absence, read after the edit has flowed through (HARD RULE #32; was a 1500 ms wait): the Studio's own live
	// preview shows the new slide, so the deck update the kept drawer would answer has been made, and React has
	// rendered whatever that update asked of it.
	await expect(livePreview(page).getByText('Body 13.')).toBeVisible({ timeout: 30_000 });
	await schedulerDrained(page);
	expect(await takeMutations(), 'a hidden Print drawer does not re-render on keystrokes').toBe(0);
	// Counted from AFTER the edit: the Studio's own previews redraw the edited deck, and that is
	// not the drawer's to answer for.
	const before = await documentsMade(page);

	await openPrint();
	await defaults();
	await expect(dialog.getByText('Slide 1 / 13')).toBeVisible();
	await expect(frames).toHaveCount(4);
	await expect(dialog.locator('iframe.pod-frame'), 'the cells stay on the pool').toHaveCount(0);
	expect(await documentsMade(page), 'a reopen builds no preview document').toBe(before);

	// 2 — reopen and print the edited deck: a new PDF, opened, with no preview document built for it.
	await close();
	await openPrint();
	await defaults();
	await print.click();
	await expect.poll(() => opened(page), { timeout: 120_000 }).toBe(2);
	await expect(print).toBeEnabled({ timeout: 60_000 });
	// The build reads the slides through one capture frame (deck-export.js `createCaptureFrame`), disposed after: the frame
	// and its document count 2. The preview builds none.
	expect(await documentsMade(page), 'printing builds one capture frame and no preview document').toBe(before + 2);
});


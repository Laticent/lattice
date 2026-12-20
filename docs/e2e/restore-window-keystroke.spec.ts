import type { Page } from '@playwright/test';
import { closeSettings, editorText, expect, gotoStudio, keepNotices, keptNotices, openSettings, setEditorContent, settingsSection, test, typeInEditor, waitForStudioPaint } from './studio-fixture';

/**
 * A KEYSTROKE BETWEEN A RESTORE AND ITS RELOAD NEVER WRITES OVER THE RESTORED WORKSPACE. A Workspace restore rewrites the
 * stores under the open tab, says "Workspace restored … Reloading…" and reloads 1.1 s later (BackupRestore.tsx). The tab's
 * editor still holds the deck it had before. Typing in that window used to save that stale deck over the one the restore
 * had just written in place, so the reload booted the old deck plus the keystroke and the restored deck was gone, with no
 * sign (gecko, 2026-12-20). Delete everything had the same window and already held the editor's writes
 * (DECKS_CLEARED_EVENT); a restore now holds them too, from its start (`holdShellWrites`, studio-store.ts).
 *
 * The case is a new device after storage loss: its welcome deck has no local edits, so the backup's welcome deck restores
 * in place (`importStudioState`, "the whole-point case"). The restore's reload is held at 6 s, not 1.1 s, so the keystroke
 * lands inside the window on any machine; that is setup, the assertion is on what survives the reload.
 */

const RESTORED = '# Restored deck from the backup\n\n---\n\n## Its second slide\n\n- kept by the backup\n';
const TYPED = 'TYPED-IN-THE-WINDOW';

/** A phone shows one pane and can boot on Preview: bring the deck's source editor in front. */
async function toSource(page: Page): Promise<void> {
	if (await page.getByLabel('Deck source').isVisible()) return;
	await page.getByRole('button', { name: 'Markdown source', exact: true }).click();
	await expect(page.getByLabel('Deck source')).toBeVisible();
}

/** The active deck's stored text, read from the store's own keys. */
function stored(page: Page): Promise<{ deckId: string; src: string; boot: string | null }> {
	return page.evaluate(() => {
		const active = JSON.parse(localStorage.getItem('lattice-studio-active') || '{}');
		const raw = localStorage.getItem(`lattice-studio-src-${active.deckId}`);
		return { deckId: active.deckId, src: raw ? JSON.parse(raw) : '', boot: localStorage.getItem('lattice-studio-boot-src') };
	});
}

test('a keystroke between a restore and its reload does not write over the restored deck @crosswidth @gecko @webkit-phone', async ({ page, browser }) => {
	// The backup: a device whose welcome deck was edited.
	await gotoStudio(page);
	await toSource(page);
	await setEditorContent(page, RESTORED);
	await expect.poll(async () => (await stored(page)).src, { timeout: 20_000 }).toBe(RESTORED);
	await openSettings(page);
	await settingsSection(page, 'Storage and backup');
	const download = page.waitForEvent('download', { timeout: 120_000 });
	await page.getByRole('button', { name: 'Download backup' }).click();
	const backupPath = (await (await download).path()) as string;

	// A new device: the welcome deck, never edited.
	const ctx = await browser.newContext({ viewport: page.viewportSize() ?? undefined, acceptDownloads: true, userAgent: await page.evaluate(() => navigator.userAgent) });
	await ctx.addInitScript(() => {
		const later = window.setTimeout;
		window.setTimeout = ((fn: TimerHandler, ms?: number, ...rest: unknown[]) => later(fn, ms === 1100 ? 6000 : ms, ...rest)) as typeof setTimeout;
	});
	try {
		const fresh = await ctx.newPage();
		await keepNotices(fresh);
		await gotoStudio(fresh);
		expect((await stored(fresh)).src, 'the new device has no edits').toBe('');
		await openSettings(fresh);
		await settingsSection(fresh, 'Storage and backup');
		const reloaded = fresh.waitForEvent('domcontentloaded', { timeout: 90_000 });
		await fresh.getByLabel('Restore a workspace backup').setInputFiles(backupPath);
		await fresh.waitForFunction(() => (window as unknown as { __latticeNotices?: { message: string }[] }).__latticeNotices?.some((n) => n.message.startsWith('Workspace restored')), null, { timeout: 60_000 });
		expect((await stored(fresh)).src, 'the restore wrote the backup deck in place').toBe(RESTORED);

		// Close Settings and type into the editor that still holds the welcome deck. Then run its save now, not on its 400 ms
		// debounce: the store's own flush event (FLUSH_EVENT, the one a backup and the page's `pagehide` use), so the write
		// the keystroke would make has happened, or been held, before the check.
		await closeSettings(fresh);
		await toSource(fresh);
		await typeInEditor(fresh, TYPED);
		await expect.poll(async () => (await editorText(fresh, 'Deck source')) ?? '', { message: 'the keystroke reached the editor' }).toContain(TYPED);
		await fresh.evaluate(() => window.dispatchEvent(new CustomEvent('lattice:flush-deck')));
		const before = await stored(fresh);
		expect(before.src, 'nothing wrote over the restored deck before the reload').toBe(RESTORED);

		await reloaded;
		await waitForStudioPaint(fresh);
		const after = await stored(fresh);
		expect(after.src, 'the restored deck survived the reload').toBe(RESTORED);
		expect(after.boot ?? '', 'the boot copy holds no stale text').not.toContain(TYPED);
		await expect.poll(async () => (await editorText(fresh, 'Deck source')) ?? '', { message: 'the editor opens on the restored deck' }).toBe(RESTORED);
		expect((await keptNotices(fresh)).some((t) => t.startsWith('Workspace restored')), 'the restore said it restored').toBe(true);
	} finally {
		await ctx.close();
	}
});

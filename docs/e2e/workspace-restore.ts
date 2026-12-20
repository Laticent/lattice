import type { Page } from '@playwright/test';
import { forgetKeptNotices, keptNotices } from './notices';

// A successful Workspace restore logs its notice and reloads the page 1.1 s later (BackupRestore.tsx, WorkspaceSheet.tsx),
// and a reload starts a new notice log. So a spec that restores calls `keepNotices` before its first load, and waits for
// the reload itself, armed BEFORE the restore starts. Waiting for the notice and then for `load` does not wait: the page
// is already loaded, `waitForLoadState('load')` returns at once, and the next step runs into the reload ("Execution
// context was destroyed", library-deck-import.spec.ts on gecko under load, 2026-12-20). workspace-restore-gate.spec.ts
// met the same shape armed too late (3 red in 40 under load). library-images-durability.spec.ts armed it by hand; it uses this helper now.

/**
 * Run `start` (the step that hands a backup to the restore), wait for the reload a successful restore ends with, and
 * return every notice raised on the way. The page must have called `keepNotices` before its first load. It returns at
 * the new document's DOMContentLoaded, not a painted Studio: a caller's next step waits on its own (a polled read, a
 * locator), or calls `waitForStudioPaint`.
 */
export async function restoreAndReload(page: Page, start: () => Promise<void>, timeout: number): Promise<string[]> {
	await forgetKeptNotices(page);
	// `domcontentloaded`, not `framenavigated`: the latter also fires for a same-document history change, and at phone
	// width opening the Workspace sheet pushes one (the back gesture), which ended the wait before the restore ran. The
	// page's own first DOMContentLoaded fired inside `gotoStudio`, so the only one left to arrive is the reload's.
	const reloaded = page.waitForEvent('domcontentloaded', { timeout });
	// A restore that throws does not reload: it logs "Restore failed". Fail on that at once, with its text, rather than
	// wait out the navigation's deadline.
	const failed = page
		.waitForFunction(() => (window as unknown as { __latticeNotices?: { message: string }[] }).__latticeNotices?.find((n) => n.message.startsWith('Restore failed'))?.message, null, { timeout })
		.then(async (said) => {
			throw new Error(`the restore failed: ${await said.jsonValue()}`);
		});
	failed.catch(() => {}); // settled by the race below; never an unhandled rejection after the reload wins
	await start();
	await Promise.race([reloaded, failed]);
	return keptNotices(page);
}

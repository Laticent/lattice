// @critical: live session
import { localRelay } from './live-relay';
import { deckSwitcher, expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// NO BROWSER BOXES (design/editorial.md §Studio buttons that commit; the audit's fix 4,
// engineering/decisions/2026-12-14-studio-action-semantics.md). Leaving a deck while hosting a live session asked
// through `window.confirm`, whose OK named nothing. It affects other people and cannot be undone, so it still asks,
// now in the Studio's own dialog, with Cancel and a button named for the act: "End session".

test('@crosswidth @webkit-tablet leaving the deck while live asks in the Studio, and "End session" ends it and goes on', async ({ page, context }, info) => {
	test.skip((page.viewportSize()?.width ?? 1440) < 1100, 'the Live toggle in the panel rail is a desktop control');
	test.setTimeout(180_000);
	// A browser box would fail this test loudly rather than be accepted by Playwright's default.
	page.on('dialog', (d) => {
		throw new Error(`a browser ${d.type()} box opened: ${d.message()}`);
	});
	const relay = localRelay();
	await relay.attach(context);
	if (info.project.name.startsWith('webkit')) await context.grantPermissions(['microphone', 'camera']);
	await gotoStudio(page);
	await setEditorContent(page, '# Live deck\n\nBody.\n');
	await page.locator('nav[aria-label="Studio panels"] button[aria-label="Toggle Live"]').last().click();
	await page.locator('#live-start-name').fill('Host');
	await page.getByRole('button', { name: 'Start live session' }).click();
	await expect(page.getByText('In this session (1/4)')).toBeVisible({ timeout: 30_000 });

	// New deck while live: the Studio's dialog asks. Cancel keeps the session and the deck.
	const ask = page.locator('[data-live-leave]');
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await expect(ask).toBeVisible();
	await expect(ask.getByRole('heading')).toHaveText('End the live session?');
	await ask.getByRole('button', { name: 'Cancel' }).click();
	await expect(ask).toBeHidden();
	await expect(page.getByText('In this session (1/4)')).toBeVisible();
	await expect(deckSwitcher(page)).toContainText('Live deck');

	// Again, and "End session": the session ends and the new deck opens, the action the question held.
	await deckSwitcher(page).click();
	await page.getByRole('menuitem', { name: 'New deck' }).click();
	await ask.getByRole('button', { name: 'End session' }).click();
	await expect(ask).toBeHidden();
	await expect(page.getByText('In this session (1/4)')).toBeHidden();
	await expect(deckSwitcher(page)).not.toContainText('Live deck');
});

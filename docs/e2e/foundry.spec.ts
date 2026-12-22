import fs from 'node:fs';
import { appendToCodeEditor, expect, gotoStudio, raisesNotice, setCodeEditorContent, test } from './studio-fixture';

// Foundry — the Theme / Layout studio. Deterministic surfaces: the derived
// contract + palette audit recompute from the theme colors, the light/dark specimen
// toggles, and the Layout tab's gate reports palette-blind/scoped status.

test.beforeEach(async ({ page }) => {
	await gotoStudio(page);
	await page.getByRole('button', { name: 'Workspace launcher' }).click();
	await page.getByRole('menuitem', { name: 'Foundry' }).click();
	await expect(page.getByRole('button', { name: 'Back to Compose' })).toBeVisible();
});

test('the Foundry opens on the Theme tab with the derived contract and palette audit', async ({ page }) => {
	await expect(page.getByRole('textbox', { name: 'Palette name' })).toBeVisible();
	await expect(page.getByText(/Contract . \d+ roles/)).toBeVisible();
	await expect(page.getByText(/Palette audit/)).toBeVisible();
});

test('the theme specimen toggles between light and dark', async ({ page }) => {
	const light = page.getByRole('button', { name: 'Light specimen' });
	const dark = page.getByRole('button', { name: 'Dark specimen' });
	await dark.click();
	await expect(dark).toHaveAttribute('aria-pressed', 'true');
	await light.click();
	await expect(light).toHaveAttribute('aria-pressed', 'true');
});

test('the Layout tab reports a palette-blind / scoped gate', async ({ page }) => {
	await page.getByRole('button', { name: 'Layout', exact: true }).click();
	await expect(page.getByRole('textbox', { name: 'Layout name' })).toBeVisible();
	// The default layout is clean → the gate reports it ready.
	await expect(page.getByText(/Palette-blind and scoped|ready to save/)).toBeVisible();
});

test('the Finish designer: spotlight reveals a joystick-placed window, mutually exclusive with clearance', async ({ page }) => {
	await page.getByRole('button', { name: 'Finish', exact: true }).click();
	const clearance = page.getByRole('checkbox', { name: 'Clear behind content' });
	const spotlight = page.getByRole('checkbox', { name: 'Spotlight one area' });
	await expect(clearance).toBeVisible();
	await expect(spotlight).toBeVisible();
	// Enabling clearance then spotlight: spotlight wins, clearance turns off (one mask).
	await clearance.check();
	await expect(clearance).toBeChecked();
	await spotlight.check();
	await expect(clearance).not.toBeChecked();
	// The joystick + radius controls appear for placing the window.
	await expect(page.getByLabel('Move spotlight')).toBeVisible();
	await expect(page.getByRole('slider', { name: 'Radius' })).toBeVisible();
	// Re-enabling clearance clears spotlight (and hides its controls).
	await clearance.check();
	await expect(spotlight).not.toBeChecked();
	await expect(page.getByLabel('Move spotlight')).toHaveCount(0);
});

test('returning to Compose restores the editor', async ({ page }) => {
	await page.getByRole('button', { name: 'Back to Compose' }).click();
	await expect(page.getByLabel('Deck source')).toBeVisible();
});

/**
 * THE SEPARATION ROW, on the real panel (HARD RULE #23).
 *
 * `lib/palette/contrast.js` grew a second predicate — an OKLab distance between two
 * INKS rather than a WCAG ratio against a canvas — because `checkMutedTierFloors`
 * measures that only over `palettes/`, and a theme made in the Foundry never joins that
 * population. The unit tests prove the predicate; only this proves the AUTHOR sees
 * it, which is the whole point of the change (#1715 §9).
 *
 * The two inks below put a body already at its AA ceiling on the Dusk canvas next to
 * a muted far too pale to keep: the derivation repairs muted UP to AA and lands it on
 * body. Before this change the panel read six green rows and an all-clear badge on
 * exactly this palette.
 */
test('a collapsed muted tier shows a failing separation row with its dE', async ({ page }) => {
	const panel = page.getByText('Palette audit').locator('xpath=ancestor::div[1]/..');
	// Six green contrast rows to begin with — a PASSING separation row is correctly
	// evicted by the cap, which is why only a failure has to surface.
	await expect(panel.getByText('AA + tiers')).toBeVisible();
	await expect(panel.getByText('Muted-separation')).toHaveCount(0);

	// Edit each essential the way an author does: pick the role in the token tree,
	// then set its color in the inspector.
	//
	// The ESSENTIALS group, not the CONTRACT one — the tree carries both and they read
	// almost the same ("Body ink" vs "Body"). Overriding the contract token directly
	// would set `--text-muted` by hand and prove nothing: the collapse under test is
	// the one the DERIVATION manufactures when it repairs a too-pale muted up to AA
	// against a body already sitting at its ceiling.
	for (const [role, hex] of [['Body ink', '#767676'], ['Muted ink', '#dddddd']] as const) {
		await page.getByRole('button', { name: role, exact: true }).click();
		await expect(page.getByText('Picked color')).toBeVisible();
		await page.locator('input[type="color"]').first().fill(hex);
	}

	// The row appears, reads FAIL, and reports a DISTANCE — never a fabricated ratio
	// and never a WCAG tier badge, because WCAG does not define this measurement.
	const row = panel.getByText('Muted-separation').locator('..');
	await expect(row).toBeVisible();
	await expect(row).toContainText(/\u0394E 0\.0\d\d/);
	await expect(row).toContainText('FAIL');
	await expect(row).not.toContainText(': 1');
	// …and it drags the aggregate verdict down, so the badge and the rows agree.
	await expect(panel.getByText('review')).toBeVisible();
	await expect(panel.getByText('AA + tiers')).toHaveCount(0);
});

/**
 * THE HAND-EDIT ROUND TRIP, on the real surface (HARD RULE #23).
 *
 * The product claim of the CSS view is one sentence: open a saved theme's CSS, edit
 * one token, save, reopen — the edit survives and every other byte of the file is
 * unchanged. Nothing short of the real browser can carry it. Under jsdom `CodeField`
 * renders a `<textarea>` fallback (`CodeField.tsx:50`), so a unit test proves the
 * state wiring and not the editor; and the round trip runs through IndexedDB, the
 * theme registry and a real CodeMirror, none of which jsdom has.
 *
 * IT COMPARES EXPORTED BYTES, NOT EDITOR TEXT, and that is deliberate twice over.
 * CodeMirror's content is a contenteditable — `inputValue()` throws on it, and
 * reading `.cm-line` back would be reading the editor's own rendering of the thing
 * under test. The export is the artifact a human actually receives, so comparing two
 * downloads asks the question the claim is about: is the file the same file.
 */
async function exportedCss(page: import('@playwright/test').Page): Promise<string> {
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: 'Export' }).click(),
	]);
	return fs.readFileSync(await download.path(), 'utf8');
}

test('a hand-edited theme survives save → reopen, byte-identical apart from the edit', async ({ page }) => {
	await page.getByRole('textbox', { name: 'Palette name' }).fill('handedit');

	// 1. The generated baseline, as a file.
	const generated = await exportedCss(page);
	expect(generated).toMatch(/@theme\s+handedit\b/);

	// 2. Edit it the way the pickers never could: a comment, and a token OUTSIDE the
	//    107-name contract. A save that re-serialized from the token map would drop
	//    both — the exact data loss `lib/palette/parse.js` exists to prevent.
	const edited = `${generated.replace(/--accent:\s*[^;]+;/, '--accent: #4b2fd6;')}\n/* hand-written note */\n:root { --brand-bright: #4b2fd6; }\n`;
	await page.getByRole('button', { name: 'CSS', exact: true }).click();
	const cssBox = page.locator('.cm-content[aria-label="Palette CSS"]');
	await expect(cssBox).toBeVisible();
	await cssBox.click();
	await setCodeEditorContent(page, 'Palette CSS', edited);
	await expect(page.getByText('Hand-edited')).toBeVisible();

	// 3. Save the record, leave, and come back in through the Library — the only
	//    path back into a saved theme.
	await saveAsset(page);
	await page.getByRole('button', { name: 'Back to Compose' }).click();
	// The desktop shell docks the Library behind "Open Library"; the compact shells
	// put it in a sheet. Accept either, so this test is not silently desktop-only.
	// Wait for whichever Library control the layout shows (the rail's "Open Library", or a bare
	// "Library") rather than a one-shot `count()`, which reads the page before it has settled.
	await page.getByRole('button', { name: 'Open Library' }).or(page.getByRole('button', { name: 'Library', exact: true })).first().click();
	await page.getByRole('button', { name: 'Edit Handedit' }).click();
	await expect(page.locator('.cm-content[aria-label="Palette CSS"]')).toBeVisible();

	// 4. THE CLAIM, as bytes.
	const reopened = await exportedCss(page);
	expect(reopened).toContain('--accent: #4b2fd6;');
	expect(reopened).toContain('/* hand-written note */');
	expect(reopened).toContain('--brand-bright: #4b2fd6;');
	expect(reopened).toEqual(edited);
});

/**
 * THE BLOCKING RUNG, on the real preview frame. `lib/palette/gate.js` separates `ok`
 * from `blocked` so a theme that merely fails the contract stays visible while a
 * theme that reaches OFF THE DEVICE is paused out of a same-origin frame holding the
 * user's OpenRouter key (HARD RULE #24). The unit tests prove the verdict; this
 * proves the real author sees the reason and can recover from it.
 */
/** The VISIBLE refusal strip, matched by ELEMENT. Its `<Announce>` twin is a `<span>`
 *  carrying the same sentence for assistive tech, so a bare `getByText` matches both
 *  and trips strict mode — and `visible=true` does not separate them either, because
 *  `sr-only` clips the region to a 1px box rather than hiding it, which is exactly
 *  what keeps it in the accessibility tree. */
function paused(page: import('@playwright/test').Page) {
	return page.locator('p', { hasText: /The preview is paused/ });
}

test('CSS that reaches off the device is paused out of the preview, with a reason', async ({ page }) => {
	const clean = await exportedCss(page);
	await page.getByRole('button', { name: 'CSS', exact: true }).click();
	const cssBox = page.locator('.cm-content[aria-label="Palette CSS"]');
	await expect(cssBox).toBeVisible();
	await expect(page.getByText('Gate clean')).toBeVisible();

	await cssBox.click();
	await setCodeEditorContent(page, 'Palette CSS', `${clean}\n:root { --leak: url(https://evil.example/?beacon); }\n`);
	await expect(paused(page)).toBeVisible();
	await expect(page.getByText(/fetches a remote resource/)).toBeVisible();

	// THE REFUSAL REACHES A SCREEN READER, AND EXACTLY ONCE. It used to reach one not
	// at all: the strip was visible text with nothing in the a11y tree. It is now a
	// stable `<Announce>` live region (`lib/announce.tsx`) with the visible strip
	// marked `aria-hidden`, so the sentence is in the tree once — announced when it
	// arrives, and met once by someone navigating the panel rather than twice.
	//
	// Only the real browser computes this. jsdom has no accessibility tree, so the
	// unit tier can assert the attributes and never what they add up to.
	const cdp = await page.context().newCDPSession(page);
	type AxNode = { name?: { value?: string }; ignored?: boolean; role?: { value?: string } };
	const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as { nodes: AxNode[] };
	// `StaticText` only: Chromium gives every one of those an `InlineTextBox` child
	// carrying the same string, so counting raw name matches doubles each occurrence
	// and the assertion never means what it reads as.
	const spoken = nodes.filter(
		(n) => !n.ignored && n.role?.value === 'StaticText' && /The preview is paused/.test(n.name?.value ?? ''),
	);
	expect(spoken).toHaveLength(1);

	// …and it is recoverable. A gate you cannot get out of is one authors learn to
	// route around.
	await cssBox.click();
	await setCodeEditorContent(page, 'Palette CSS', clean);
	await expect(paused(page)).toHaveCount(0);
	await expect(page.getByText('Gate clean')).toBeVisible();
});

test('a comment that spells url( pauses the preview and names its line; rewording it recovers', async ({ page }) => {
	// The count check (lib/core/css-check.js, engineering/decisions/2026-12-02-segno-css-trust-levels.md): a `url(` the
	// text spells and CSS does not read is refused at 'untrusted', comments included. On the real surface: the preview
	// pauses, the finding names the line, and the author gets out by rewording the comment.
	const clean = await exportedCss(page);
	await page.getByRole('button', { name: 'CSS', exact: true }).click();
	const cssBox = page.locator('.cm-content[aria-label="Palette CSS"]');
	await expect(cssBox).toBeVisible();
	await expect(page.getByText('Gate clean')).toBeVisible();

	const line = clean.split('\n').length + 1;
	await cssBox.click();
	await setCodeEditorContent(page, 'Palette CSS', `${clean}\n/* see url( for the old icon */\n`);
	await expect(paused(page)).toBeVisible();
	await expect(page.getByText(/this line spells `url\(` where CSS does not read one/)).toBeVisible();
	await expect(page.getByText(`L${line}`, { exact: true })).toBeVisible();

	await cssBox.click();
	await setCodeEditorContent(page, 'Palette CSS', `${clean}\n/* see the old icon */\n`);
	await expect(paused(page)).toHaveCount(0);
	await expect(page.getByText('Gate clean')).toBeVisible();
});

test('a layout draft whose comment spells url( is held from Save, names its line, and recovers', async ({ page }) => {
	// The count check on the Layout tab: `gateCss` runs `checkCss` at 'untrusted', so a draft whose comment spells
	// `url(` reports `css-count` on the comment's line and Save is held until the comment is reworded.
	await page.getByRole('button', { name: 'Layout', exact: true }).click();
	const name = await page.getByRole('textbox', { name: 'Layout name' }).inputValue();
	const cssBox = page.locator('.cm-content[aria-label="Layout CSS"]');
	await expect(cssBox).toBeVisible();
	const save = page.getByRole('button', { name: 'Save', exact: true });
	const body = `section.${name} {\n  color: var(--text-body);\n}\n`;

	await cssBox.click();
	await setCodeEditorContent(page, 'Layout CSS', `${body}/* see url( for the old icon */\n`);
	await expect(page.getByText('css-count:4', { exact: true })).toBeVisible();
	await expect(page.getByText(/this line spells `url\(` where CSS does not read one/)).toBeVisible();
	await expect(save).toBeDisabled();

	await cssBox.click();
	await setCodeEditorContent(page, 'Layout CSS', `${body}/* see the old icon */\n`);
	await expect(page.getByText('css-count:4', { exact: true })).toHaveCount(0);
	await expect(page.getByText(/Palette-blind and scoped|ready to save/)).toBeVisible();
	await expect(save).toBeEnabled();
});

/** Click Save and wait for its confirmation, then for the save to land. */
async function saveAsset(page: import('@playwright/test').Page) {
	await raisesNotice(page, /^Saved/, () => page.getByRole('button', { name: 'Save', exact: true }).click());
	// WAIT FOR THE SAVE TO LAND, not only for its notice: the notice can come before this save
	// has cleared the unsaved-edits flag (Foundry.tsx `setHandDirty(false)` runs after the store write). A
	// "Back to Compose" taken in that gap arms "Leave and discard your CSS edits" instead of
	// leaving, and the next step waits for a Library button that never comes: the studio-smoke
	// failure on #3348. The CSS view says "Edit the stylesheet directly" only while nothing is
	// unsaved, so that text is the signal (HARD RULE #32: wait for a signal, not a duration).
	await expect(page.getByText(/^Edit the stylesheet directly/)).toBeVisible();
}

/**
 * VERSION HISTORY, on the real surface (HARD RULE #23).
 *
 * #1873 shipped the in-place overwrite — a Library "Edit" button and an id-pinned
 * Save — while `library/asset-history.js` sat at ZERO production callers, though its
 * own docblock says history "is what makes that overwrite safe to offer at all".
 * Every guard that change added is about not REACHING the overwrite; this is the one
 * that survives reaching it, so the claim it has to carry is bytes: the stylesheet
 * you had before the edit comes BACK, exactly.
 *
 * Nothing short of the real browser reaches it. The snapshot lives in IndexedDB,
 * which jsdom does not have; the edit runs through a real CodeMirror, which under
 * jsdom is a `<textarea>` fallback; and the restore is driven from a dialog rendered
 * into the top layer over a panel. It compares EXPORTED BYTES for the same reason the
 * hand-edit round trip above does — the export is the artifact a human receives, so
 * two downloads ask the question the claim is actually about.
 */
// @smoke — these two tests and the round-trip test below them are the only coverage anywhere for SAVING THE
// SAME THEME TWICE, and #1839 shipped a change that made the second save impossible: the
// button was disabled, permanently, naming the record the author had just created. Both
// went red and CI stayed green, because the pull-request tier is `--grep @smoke` and this
// file carried no tag. A regression net that CI does not run is not a net.
/**
 * Save version A, then version B over it: the second save is id-pinned (the first set the editing id), so THIS is the
 * overwrite that has to be recoverable. Shared by the two tests below.
 *
 * THE WORK IS KEPT SMALL ON PURPOSE: as one test, this ran 54–60 s of its 60 s at 8 workers, a third of it the shared
 * `gotoStudio`. Each version is the stylesheet with a comment APPENDED (CodeMirror's own end-of-document command,
 * `appendToCodeEditor`), not a whole-document replace, which makes the Foundry re-parse and re-audit the theme twice.
 * A's bytes come from ONE export right after its save: they are what a restore must bring back. That a save writes the
 * hand-edited bytes exactly is the hand-edit round trip's claim (above); that the second, id-pinned save writes B
 * exactly is the round-trip test's (below).
 */
async function saveTwoVersions(page: import('@playwright/test').Page, name: string): Promise<{ versionA: string }> {
	await page.getByRole('textbox', { name: 'Palette name' }).fill(name);
	// A is a CREATE — there is no previous record, so no version is taken.
	await page.getByRole('button', { name: 'CSS', exact: true }).click();
	const cssBox = page.locator('.cm-content[aria-label="Palette CSS"]');
	await expect(cssBox).toBeVisible();
	await cssBox.click();
	await appendToCodeEditor(page, 'Palette CSS', '/* version A */');
	await expect(page.getByText('Hand-edited')).toBeVisible();
	await saveAsset(page);
	const versionA = await exportedCss(page);
	expect(versionA).toContain('/* version A */');
	await cssBox.click();
	await appendToCodeEditor(page, 'Palette CSS', '/* version B */');
	await saveAsset(page);
	return { versionA };
}

/** Back to Compose and into the Library, whichever control the layout shows for it. */
async function openLibrary(page: import('@playwright/test').Page): Promise<void> {
	await page.getByRole('button', { name: 'Back to Compose' }).click();
	// Wait for whichever Library control the layout shows (the rail's "Open Library", or a bare
	// "Library") rather than a one-shot `count()`, which reads the page before it has settled.
	await page.getByRole('button', { name: 'Open Library' }).or(page.getByRole('button', { name: 'Library', exact: true })).first().click();
}

test('@smoke an edit over a saved theme keeps the earlier version, and the Library says so', async ({ page }) => {
	await saveTwoVersions(page, 'versioned');
	// The affordance is in the card's metadata line, not its action row — that row is already four controls wide at 390px.
	await openLibrary(page);
	const historyLink = page.getByRole('button', { name: 'Earlier versions of Versioned' });
	await expect(historyLink).toBeVisible();
	await expect(historyLink).toHaveText('1 version');
	await historyLink.click();
	await expect(page.getByRole('heading', { name: 'Earlier versions' })).toBeVisible();
	await expect(page.getByText('Before edit')).toBeVisible();
});

test('@smoke restoring the earlier version brings it back byte-identical', async ({ page }) => {
	const { versionA } = await saveTwoVersions(page, 'rollback');
	await openLibrary(page);
	await page.getByRole('button', { name: 'Earlier versions of Rollback' }).click();
	await raisesNotice(page, /^Restored /, () => page.getByRole('button', { name: /^Restore the / }).click());
	// THE CLAIM, as bytes: reopen the record and the file is version A again, without B's edit.
	await page.getByRole('button', { name: 'Edit Rollback' }).click();
	await expect(page.locator('.cm-content[aria-label="Palette CSS"]')).toBeVisible();
	const restored = await exportedCss(page);
	expect(restored).not.toContain('/* version B */');
	expect(restored).toEqual(versionA);
});

/**
 * The other half of the restore contract: restoring is ITSELF an overwrite, so the
 * state it replaced is checkpointed too. Without this a restore is a one-way door —
 * a mis-click costs you the edit you were trying to compare against — which is the
 * failure the kernel's "restore-that-checkpoints-first" shape exists to prevent.
 */
// @smoke — see the note on the test above; this one saves the same theme twice too.
test('@smoke restoring checkpoints the current version, so a mis-clicked restore is itself recoverable', async ({ page }) => {
	await page.getByRole('textbox', { name: 'Palette name' }).fill('roundtrip');

	// Kept small like the test above: each version is an appended comment, and B's bytes come from ONE export right
	// after its save, the file the round trip must bring back.
	await page.getByRole('button', { name: 'CSS', exact: true }).click();
	const cssBox = page.locator('.cm-content[aria-label="Palette CSS"]');
	await expect(cssBox).toBeVisible();
	await cssBox.click();
	await appendToCodeEditor(page, 'Palette CSS', '/* A */');
	await saveAsset(page);
	await cssBox.click();
	await appendToCodeEditor(page, 'Palette CSS', '/* B */');
	await saveAsset(page);
	const versionB = await exportedCss(page);
	expect(versionB).toContain('/* B */');

	await page.getByRole('button', { name: 'Back to Compose' }).click();
	// Wait for whichever Library control the layout shows (the rail's "Open Library", or a bare
	// "Library") rather than a one-shot `count()`, which reads the page before it has settled.
	await page.getByRole('button', { name: 'Open Library' }).or(page.getByRole('button', { name: 'Library', exact: true })).first().click();
	await page.getByRole('button', { name: 'Earlier versions of Roundtrip' }).click();
	await raisesNotice(page, /^Restored /, () => page.getByRole('button', { name: /^Restore the / }).click());

	// Two versions now: the "Before edit" snapshot of A, and a "Before restore"
	// snapshot of B — so the state the restore replaced is still reachable.
	const historyLink = page.getByRole('button', { name: 'Earlier versions of Roundtrip' });
	await expect(historyLink).toHaveText('2 versions');
	await historyLink.click();
	await expect(page.getByText('Before restore')).toBeVisible();

	// Restore that one and B comes back — the round trip closes.
	await raisesNotice(page, /^Restored /, () => page.getByRole('button', { name: /^Restore the / }).first().click());
	await page.getByRole('button', { name: 'Edit Roundtrip' }).click();
	await expect(page.locator('.cm-content[aria-label="Palette CSS"]')).toBeVisible();
	expect(await exportedCss(page)).toEqual(versionB);
});

/**
 * THE FINISH FACULTY'S CSS VIEW, on the real surface (HARD RULE #23).
 *
 * The last faculty whose generated CSS an author could not see at all. It is
 * READ-ONLY, and that is a property of the artifact rather than a shortcut: a finish
 * recipe is a structured four-layer object and `generateFinishCss` is a projection
 * with no inverse — the opaque print/export mirrors are emitted twice from one
 * source so they cannot drift, and a wash `type` swap is a whole different slot set.
 * So the two claims to prove here are that the CSS is VISIBLE and TRACKS the recipe,
 * and that it does not offer an edit it could not honor.
 *
 * The read-only half needs a real browser specifically: under jsdom `CodeField`
 * renders its `<textarea>` fallback, so `EditorView.editable` — the switch that stops
 * the field being a focus stop with a caret it will never honor — is never exercised.
 */
test('the Finish CSS view shows what Save would write, tracks the recipe, and refuses edits', async ({ page }) => {
	await page.getByRole('button', { name: 'Finish', exact: true }).click();
	await page.getByRole('textbox', { name: 'Finish name' }).fill('viewdemo');

	const cssBox = page.locator('.cm-content[aria-label="Finish CSS"]');
	await expect(cssBox).toBeVisible();

	// 1. It is the SLUG form — what Export/Save write — not the preview form.
	await expect(cssBox).toContainText('finish-viewdemo');
	await expect(page.getByText('· finish-viewdemo · read-only')).toBeVisible();

	// 2. It TRACKS the recipe. Toggling the spotlight is a whole different slot set,
	//    which is one of the reasons this view cannot be an editor.
	const before = (await cssBox.textContent()) || '';
	await page.getByRole('checkbox', { name: 'Spotlight one area' }).check();
	await expect(cssBox).not.toHaveText(before);

	// 3. It does not offer an edit. `EditorView.editable.of(false)` drops
	//    contenteditable, so the field is not a focus stop — a box that looked
	//    editable and silently ate keystrokes would read as broken, not read-only.
	await expect(cssBox).toHaveAttribute('contenteditable', 'false');
	const typed = (await cssBox.textContent()) || '';
	await cssBox.click();
	await page.keyboard.type('/* nope */');
	await expect(cssBox).toHaveText(typed);
});

// AN ARMED "ARE YOU SURE" DISARMS ON ITS OWN, as DeleteBtn does (delete-btn.tsx `useDisarmAfter`, 3 s). Left armed with
// no timeout, the red close X waited for any later click, which then threw away a hand-edited stylesheet (the jank sweep,
// item 13). The 3 s itself is pinned with fake timers in delete-btn.test.tsx; this checks the real Foundry wires it to
// both controls, waiting on the signal (the label going back), not on a duration (#32). Failing arm: on main the close
// X is still armed when the wait runs out.
test('@crosswidth @webkit-tablet the armed close X and the armed Fields toggle disarm on their own', async ({ page }) => {
	await page.getByRole('button', { name: 'CSS', exact: true }).click();
	const cssBox = page.locator('.cm-content[aria-label="Palette CSS"]');
	await expect(cssBox).toBeVisible();
	await cssBox.click();
	await appendToCodeEditor(page, 'Palette CSS', '/* a hand edit */');
	await expect(page.getByText('Hand-edited')).toBeVisible();

	await page.getByRole('button', { name: 'Back to Compose' }).first().click();
	await expect(page.getByRole('button', { name: 'Leave and discard your CSS edits' }).first()).toBeVisible();
	await expect(page.getByRole('button', { name: 'Leave and discard your CSS edits' })).toHaveCount(0, { timeout: 8000 });
	await expect(page.getByRole('button', { name: 'Back to Compose' }).first()).toBeVisible();

	await page.getByRole('button', { name: 'Fields', exact: true }).click();
	const armedFields = page.getByRole('button', { name: /Discard edits\?|Replace saved CSS\?/ });
	await expect(armedFields).toBeVisible();
	await expect(armedFields).toHaveCount(0, { timeout: 8000 });
	await expect(page.getByRole('button', { name: 'Fields', exact: true })).toBeVisible();
	// Disarming keeps the edit: it only takes back the "are you sure".
	await expect(page.getByText('Hand-edited')).toBeVisible();
});

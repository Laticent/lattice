import type { Locator, Page } from '@playwright/test';
import { buildDeckIndex } from '../src/lib/deck-outline/deck-outline';
import { insertEntry, insertVia, openInsertMenu } from './compose-insert';
import { expect, gotoStudio, openStripMenu, persistedSource, railButtons, slideCount, stripAction, test, waitForStudioPaint } from './studio-fixture';

/**
 * COMPOSE — the stress tier.
 *
 * Compose is the Studio's gateway for authors who will never open the Markdown
 * pane, so a defect here is not a rough edge: it is the whole surface. This file
 * is the oracle set that a randomized fuzz walk over the real Studio turned up —
 * every `test` below started as a reproduction, not as a guess about what might
 * break.
 *
 * WHAT THE FUZZ WALK DID, and why these oracles are the ones worth keeping: it
 * drove eleven op families against the shipped Studio in random order (type,
 * boundary keys, collapse, insert table, delete via the divider, the rail's
 * add/duplicate/move/step, pick a slide, insert from the gallery, select +
 * copy/cut/paste, wheel-scroll, and Markdown↔Compose round trips), asserting four
 * invariants after every single op. Those four are the `structural invariants`
 * test at the bottom; the named tests above it pin the specific defects the walk
 * found, because a fuzz failure tells you a deck broke but not which keystroke
 * broke it.
 *
 * The four invariants, and what each one caught:
 *   1. Compose's slide count == the rail's.
 *   2. Compose's slide count == the persisted SOURCE's.
 *   3. Every slide in the source still carries a `_class` directive. This is the
 *      one that fired: copy/paste re-created slide nodes through the clipboard's
 *      DOM round trip, which did not carry the `directives` attr, so a paste
 *      flattened every slide it touched to an unstyled `content`.
 *   4. `aria-expanded` on each collapse cap agrees with the `cs-collapsed` class.
 *
 * WHERE THESE RUN, and why it is a split rather than all-or-nothing. The whole
 * file runs in the nightly E2E tier (`studio-e2e-nightly.yml`, 04:41 UTC, which
 * greps out only `@perf`): 14 tests on `desktop`, plus the `@parity` one on the
 * three touch projects, 17 runs in total. But a net that only fires at 04:41 lets
 * a regression sit on `main` for up to a day, and the three defects below are
 * SILENT DATA LOSS or the two things a human actually reported — so those three
 * carry `@smoke` and run on the PR gate (`studio-smoke` → `--project=desktop
 * --grep @smoke`). Cost, measured ON THE RUNNER rather than locally, because that is the
 * surface the claim is about: the tier went from 40 tests to 43, the three added 17.5s of
 * test time (5.4 + 4.2 + 7.9), and `studio-smoke` ran 358s end to end against a worst
 * observed 829s. Take the runner's number, not a local one — the same three measured 12.9s
 * on a 4-core sandbox, which would have understated the real cost by a third.
 *
 * The rest stay nightly on purpose. The 34-step fuzz walk is the expensive one and
 * its value is breadth over time, not per-PR latency; the remaining oracles pin
 * defects that fail loudly rather than silently. If you add an oracle for a defect
 * that loses an author's work without telling them, tag it `@smoke` too.
 */

const COMPOSE = 'Compose — rich editor';

/** Switch the edit pane to Compose and wait for the ProseMirror surface to mount. */
async function toCompose(page: Page): Promise<void> {
	await page.getByRole('button', { name: COMPOSE, exact: true }).first().click();
	await page.locator('.cs-host .ProseMirror').waitFor();
	await page.locator('.cs-slide').first().waitFor();
}

/** One layout name per slide, read from the persisted deck source (a record's layout, as its bare first word or
 * `layout=`, or an old `_class`). `∅` = the
 *  slide names none at all, which is the shape of a layout assignment that got lost. */
async function slideClasses(page: Page): Promise<string[]> {
	const src = await persistedSource(page);
	if (!src) return [];
	// The persisted value is JSON; front-matter is stripped before the slide split so a
	// deck that opens with `---\n…\n---` does not read as an extra separator.
	let text = src;
	try {
		const v = JSON.parse(src);
		if (typeof v === 'string') text = v;
	} catch {
		/* already a bare string */
	}
	return text
		.replace(/^---\n[\s\S]*?\n---\n/, '')
		.split('\n\n---\n\n')
		// The slide's layout in either spelling: a record (`<!-- @meta{layout=kpi} -->`, what the Studio writes since the
		// clean break) or an old `<!-- _class: kpi -->` comment.
		.map((chunk) => chunk.match(/<!--\s*(?:_class:\s*|@meta\{(?=[\w-]+\s*[,}])|@meta\{(?:[^}]*?[,\s])?(?:layout|class)="?)([\w-]+)/)?.[1] ?? '∅');
}

/** Force the first persist so `slideClasses` has something to read (nothing is written on load). */
async function seedPersistence(page: Page): Promise<void> {
	await caretInto(page, 0);
	await page.keyboard.type('.');
	await expect.poll(() => slideClasses(page)).not.toHaveLength(0);
}

function composeSlide(page: Page, i: number) {
	return page.locator('.cs-slide').nth(i);
}
function slideContent(page: Page, i: number) {
	return composeSlide(page, i).locator('.cs-slide-content').first();
}
function collapseCap(page: Page, i: number) {
	return composeSlide(page, i).locator('.cs-sc-cap').first();
}
/**
 * Copy the current selection and wait until THIS copy is on the clipboard.
 *
 * Three traps, all hit on this file. (1) Firing ⌘V straight after ⌘C pastes before the
 * system clipboard has the copy, so the deck is untouched and an oracle that only checks
 * "nothing was lost" passes vacuously. (2) Polling for a NON-EMPTY clipboard is satisfied by
 * the PREVIOUS test's contents — the clipboard is shared across the whole browser — so the
 * wait looks like a wait and is not one. (3) Polling for a marker read from `innerText`
 * compares the RENDERED text against the SOURCE text, and Compose upper-cases the eyebrow in
 * CSS: the clipboard held "Why Lattice" while the marker said "WHY LATTICE", and a correct
 * copy timed out.
 *
 * So: wait for the clipboard to CHANGE from what it held before this copy. Specific to this
 * copy, and blind to how the text is cased on screen.
 */
const CLIP_SENTINEL = '__lattice-e2e-cleared__';
async function copyAndSettle(page: Page): Promise<void> {
	// WAIT FOR A NON-EMPTY SELECTION FIRST. ⌘C on a collapsed caret copies nothing, the
	// sentinel below never clears, and the failure reads "the clipboard never took this copy"
	// — which blames the clipboard for a selection that had not landed yet. This is the
	// difference between an oracle that is usually right and one that always is, and a
	// nightly tier that goes red once in a while is the same disease as an oracle that is
	// green for the wrong reason: nobody trusts either.
	await expect
		.poll(() => page.evaluate(() => (getSelection()?.toString() ?? '').length), { message: 'the selection never became non-empty, so there was nothing to copy' })
		.toBeGreaterThan(0);
	// CLEAR SECOND, then copy, then wait for the sentinel to be gone. Comparing against
	// whatever the clipboard held before works until two tests copy the same text; clearing
	// makes "not the sentinel" mean "this copy" unconditionally.
	await page.evaluate((v) => navigator.clipboard.writeText(v).catch(() => {}), CLIP_SENTINEL);
	await page.keyboard.press('ControlOrMeta+c');
	await expect
		.poll(() => page.evaluate(() => navigator.clipboard.readText().catch(() => CLIP_SENTINEL)), { message: 'the clipboard never took this copy' })
		.not.toBe(CLIP_SENTINEL);
}

/** The indices of every folded slide, straight off the DOM. */
function collapsedIndices(page: Page): Promise<number[]> {
	return page.evaluate(() =>
		[...document.querySelectorAll('.cs-slide')].map((s, i) => (s.classList.contains('cs-collapsed') ? i : -1)).filter((i) => i >= 0),
	);
}
/** The rail's currently-selected slide — what the preview is showing. */
function railCurrent(page: Page): Promise<number> {
	return page.evaluate(() =>
		[...document.querySelectorAll<HTMLButtonElement>('nav[aria-label="Slide navigator"] button[data-unit]')].findIndex(
			(b) => b.getAttribute('aria-current') === 'true' || b.getAttribute('aria-pressed') === 'true' || b.dataset.active === 'true',
		),
	);
}

/** The index of the slide the caret is in (Compose lights it `cs-slide-active`). */
function activeSlide(page: Page): Promise<number> {
	return page.evaluate(() => [...document.querySelectorAll('.cs-slide')].findIndex((s) => s.classList.contains('cs-slide-active')));
}

/** Put the caret in slide `i` and WITNESS that it landed before returning.
 *
 *  `.click()` resolves once the click has been dispatched, not once ProseMirror has moved
 *  its selection — so a keystroke sent on the next line can still be delivered to the
 *  PREVIOUSLY focused slide. That is not a theoretical gap: at 2 workers on 4 cores (the
 *  CI shape) the paste oracle below failed 3 runs out of 4, and the failure diff named the
 *  mechanism outright — it expected slide 4's text and received slide 0's, because the
 *  `⌘A` after the click had selected the slide the caret had not yet left. Serially it
 *  passed every time, which is exactly how a load-sensitive oracle earns the "flake" label
 *  and then gets ignored.
 *
 *  So this is the ONE way this file places a caret, including at the sites where nothing
 *  is typed afterwards. Uniformity is the point: a `.click()` with no witness is the shape
 *  that has to be absent for the next reader to trust the file, and where the caret does
 *  not matter the poll is already true and costs nothing. */
async function caretInto(page: Page, i: number): Promise<void> {
	await slideContent(page, i).click();
	await expect.poll(() => activeSlide(page), { message: `the caret never landed in slide ${i}` }).toBe(i);
}

test.beforeEach(async ({ page, browserName }) => {
	// Clipboard permission for EVERY test, not per-test. `copyAndSettle` polls
	// `navigator.clipboard.readText()`, which REJECTS without it — and the poll catches the
	// rejection to `''`, so an ungranted test does not error, it just never observes its own
	// copy and times out blaming the clipboard. Granting once here removes the whole class.
	// Chromium's names: WebKit knows neither, and only the gallery check runs there (@webkit-phone).
	if (browserName === 'chromium') await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await gotoStudio(page);
	await toCompose(page);
});

// ── Layout assignment survives the clipboard ─────────────────────────────
// The worst thing the fuzz walk found, because it is silent, total, and two
// keystrokes an author reaches by habit. A slide's `_class` lives in the slide
// node's `directives` attr, and `toDOM`/`parseDOM` — the CLIPBOARD contract, since
// ProseMirror serializes a copied slice through the schema rather than the
// nodeView — did not carry it. So a paste re-created every slide it covered with
// `directives: []`: seven boardroom layouts flattened to seven unstyled
// `content` slides, with nothing on screen to say so. deck-doc.ts now bridges the
// attr through a `data-directives` attribute.
// SELF-WITNESSING, deliberately. An oracle that copies and pastes back-to-back and then
// asserts "nothing changed" passes just as happily when the paste never happened — and it
// did not, against the very build this test exists to catch: the ⌘V fired before the
// clipboard had the copy, the deck was untouched, and the assertion was vacuously true.
// So the deck is DELETED between the copy and the paste. The empty deck is the witness
// that the clipboard really carried something, and restoring it is what exercises the
// slide-node round trip this defect lived in.
test('@smoke copying the whole deck and pasting it back keeps every slide’s component', async ({ page }) => {
	await seedPersistence(page);
	const before = await slideClasses(page);
	expect(before.length).toBeGreaterThan(3); // the seed deck, not a degenerate one
	expect(before).not.toContain('∅');

	await caretInto(page, 2);
	await page.keyboard.press('ControlOrMeta+a'); // this slide
	await page.keyboard.press('ControlOrMeta+a'); // escalate to the whole deck
	await copyAndSettle(page);
	await page.keyboard.press('Delete');
	// Witness: the deck is gone. Compose keeps ONE empty slide (its schema is `slide+`, so
	// the document cannot be empty) while the rail shows none — an empty deck genuinely has
	// no slides, and the Markdown pane reaches the identical state on its own select-all +
	// Delete, so this is the shell's shape for "empty", not something Compose does.
	await expect(page.locator('.cs-slide')).toHaveCount(1);
	// `.cs-slide-content`, not `.cs-slide` — the latter includes the divider bar, whose
	// register buttons read as text ("H1H2❦—").
	await expect(slideContent(page, 0)).toHaveText('');

	await page.keyboard.press('ControlOrMeta+v');
	await expect(railButtons(page)).toHaveCount(before.length); // witness: the clipboard held it

	await expect.poll(() => slideClasses(page)).toEqual(before);
});

// The same defect at one-slide scale: ⌘A inside a slide, copy, then paste over
// another slide's ⌘A selection. The destination used to end up classless; it now
// takes the COPIED slide's class, which is the coherent reading — a full-slide
// slice replaces the slide node, so pasting a slide over a slide gives you that
// slide. What must never happen again is the third outcome: no class at all.
test('pasting one slide over another never leaves a slide without a component', async ({ page }) => {
	await seedPersistence(page);
	const before = await slideClasses(page);
	const copied = await slideContent(page, 4).innerText();

	await caretInto(page, 4);
	await page.keyboard.press('ControlOrMeta+a');
	await copyAndSettle(page);
	await caretInto(page, 1);
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.press('ControlOrMeta+v');

	// Witness the paste by its TEXT before judging its class — see the note above.
	await expect.poll(() => slideContent(page, 1).innerText()).toBe(copied);
	await expect.poll(() => slideClasses(page)).not.toContain('∅');
	expect(await slideClasses(page)).toHaveLength(before.length); // and no slide was merged away
});

// ── A second click soon after the first goes where it lands ─────────────────
// prosemirror-view counts a mousedown within 500 ms and 10 px of the last one, on the SCREEN, as a double click, and
// its double click selects the word under the pointer. Where no word is (a slide's padding, the gap between blocks) it
// selected nothing, so the caret stayed in the slide the FIRST click chose and the next words went there. A person
// meets it with a click, a quick scroll and a click at the same spot; the paste test above met it as two clicks 214 ms
// apart at one point, each after its slide was scrolled to the middle of the pane (lib/compose/double-click-caret.ts).
// `Date.now` is frozen in the page for the two clicks, so prosemirror-view sees a double click on every machine, loaded
// or not, and the test does not depend on how fast the runner is (HARD RULE #32).
test('a quick second click on another slide puts the caret there, even where no word is', async ({ page }) => {
	// The left padding of a slide's content, halfway down: inside the slide, outside every text block.
	const padPoint = async (i: number) => {
		await slideContent(page, i).scrollIntoViewIfNeeded();
		const box = await slideContent(page, i).boundingBox();
		if (!box) throw new Error(`slide ${i} has no box`);
		return { x: Math.round(box.x + 2), y: Math.round(box.y + box.height / 2) };
	};
	const slideAt = (pt: { x: number; y: number }) =>
		page.evaluate(({ x, y }) => [...document.querySelectorAll('.cs-slide')].findIndex((s) => s.contains(document.elementFromPoint(x, y))), pt);

	const pt = await padPoint(4);
	await page.evaluate(() => {
		const w = window as unknown as { __realNow?: () => number };
		w.__realNow = Date.now;
		const t = Date.now();
		Date.now = () => t;
	});
	await page.mouse.click(pt.x, pt.y);
	await expect.poll(() => activeSlide(page), { message: 'the first click did not put the caret in slide 4' }).toBe(4);
	// Bring slide 1 under the same screen point, then click there again.
	const box = await slideContent(page, 1).boundingBox();
	if (!box) throw new Error('slide 1 has no box');
	await page.mouse.wheel(0, box.y + box.height / 2 - pt.y);
	await expect.poll(() => slideAt(pt), { message: 'slide 1 never came under the first click point' }).toBe(1);
	await page.mouse.click(pt.x, pt.y);
	await page.evaluate(() => {
		const w = window as unknown as { __realNow?: () => number };
		if (w.__realNow) Date.now = w.__realNow;
	});
	await expect.poll(() => activeSlide(page), { message: 'the second click left the caret in slide 4' }).toBe(1);
});

// ── A paste may GROW the deck ───────────────────────────────────────────────
// The structural guard reads the pre-transaction SELECTION to tell a deliberate
// cross-slide edit from an accidental Backspace-merge at a slide join. Sound for a
// keystroke, wrong for a paste: an author who put slides on the clipboard and
// pressed ⌘V has already declared intent, and judging that by the caret rejected
// every multi-slide paste there is. Measured before the fix: a seven-slide
// clipboard pasted at a caret, over one slide's selection, and into an emptied
// deck all left the deck exactly as it was, with no message. The guard now exempts
// a paste/drop — AFTER the locked-slide check, which a paste still may not bypass.
test('pasting a multi-slide clipboard over one slide grows the deck', async ({ page }) => {
	const n = await slideCount(page);

	await caretInto(page, 2);
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.press('ControlOrMeta+a'); // the whole deck
	await copyAndSettle(page);

	await caretInto(page, 1);
	await page.keyboard.press('ControlOrMeta+a'); // this slide only
	await page.keyboard.press('ControlOrMeta+v');

	// n slides replaced 1, so the deck is n + (n - 1) long. The assertion that matters is
	// simply that it GREW: before the fix this stayed at n, silently.
	await expect(railButtons(page)).toHaveCount(n + n - 1);
	await expect.poll(() => slideClasses(page)).not.toContain('∅');
});

// ── The clipboard bridge does not trust foreign HTML ────────────────────────
// That property is pinned at the PARSER, in `docs/src/lib/compose/deck-doc.clipboard.test.ts`,
// which fails on the mutation (the beacon URL and a forged `<style>` reach the deck source)
// and passes on the fix.
//
// An earlier note here claimed an e2e version "could not be made to fail even with both gates
// removed". That was true of MY attempt and false as a general statement — the checker pass
// built a working one, injecting through a real `ClipboardItem({'text/html': …})` plus ⌘V, and
// measured it dirty on the pre-fix build and clean on the fix. The claim is corrected rather
// than the test added: the parser is the seam, a unit test there is deterministic where the
// system clipboard is not, and it is the pin that a future edit to `readDirectives` will trip.

// ── A drag is not a paste ───────────────────────────────────────────────────
// The guard exemption briefly covered `uiEvent: 'drop'` on the same "the author declared
// intent" reasoning. prosemirror-view's `handleDrop` puts a delete AND an insert in one
// transaction, so dragging a slide's whole selection into a neighbor emptied the source
// slide and ProseMirror removed the node: a 7-slide deck silently became 6 and the
// `big-number` slide's `_class` went with it — by an ordinary mouse gesture.
test('dragging a slide’s selection into another slide does not destroy a slide', async ({ page }) => {
	await seedPersistence(page);
	const before = await slideClasses(page);

	await caretInto(page, 2);
	await page.keyboard.press('ControlOrMeta+a');
	const from = await slideContent(page, 2).boundingBox();
	const to = await slideContent(page, 1).boundingBox();
	if (!from || !to) throw new Error('slide 1 or 2 is not laid out');
	await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
	await page.mouse.down();
	await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
	await page.mouse.up();

	await expect(railButtons(page)).toHaveCount(before.length);
	await expect.poll(() => slideClasses(page)).toEqual(before);
});

// ── Collapse is a state, not a flicker ──────────────────────────────────────
// Collapse rode a ProseMirror node decoration re-established by node IDENTITY,
// which carries it through an in-Compose `slideOp` and through nothing else.
// Every slide op that lives OUTSIDE Compose — the rail, the add-slide gallery —
// rewrites the deck source, and the resync that follows threw the whole
// EditorState away, unfolding everything. The unit tier only ever exercised the
// `slideOp` path, so it stayed green while the shipped behavior was "fold a slide
// away, do one ordinary thing, it is open again".
// Folding ADJACENT slides. `DecorationSet.find(from, to)` matches anything OVERLAPPING the
// range, and a slide's fold decoration ends exactly where the next slide's begins — so the
// old `find(pos, pos + 1)` matched the PREVIOUS slide and removed its fold instead of adding
// this one's. Two clicks on the shipped surface. Pinned as a unit test too
// (`compose-collapse.test.ts`), and here because that bug was only ever visible by clicking.
test('folding a slide next to a folded one keeps both folded', async ({ page }) => {
	await collapseCap(page, 0).click();
	await expect.poll(() => collapsedIndices(page)).toEqual([0]);
	await collapseCap(page, 1).click();
	await expect.poll(() => collapsedIndices(page)).toEqual([0, 1]);
	await collapseCap(page, 2).click();
	await expect.poll(() => collapsedIndices(page)).toEqual([0, 1, 2]);
	// …and unfolding the middle one takes only that one.
	await collapseCap(page, 1).click();
	await expect.poll(() => collapsedIndices(page)).toEqual([0, 2]);
});

test('@smoke a folded slide stays folded — and follows its slide — across a rail move', async ({ page }) => {
	await collapseCap(page, 3).click();
	await expect.poll(() => collapsedIndices(page)).toEqual([3]);

	// The rail labels are 1-based, so "Slide 5" is index 4 — moving it earlier swaps it
	// with index 3, the folded one. The fold must FOLLOW its slide to index 4, which is
	// the whole point: this is matching on slide identity, not on a remembered index.
	await page.getByRole('button', { name: 'Slide 5 — table' }).click();
	await stripAction(page, 'move-before');

	await expect.poll(() => collapsedIndices(page)).toEqual([4]);
	// AND THE PREVIEW DID NOT SNAP. The restore dispatches a transaction on a fresh
	// EditorState whose selection sits at doc start, which edge-fired `onCursorSlide(0)`
	// and threw the shell's preview to slide 1 — but only when something was folded, i.e.
	// only in the state the restore exists to preserve. The fold assertion above cannot
	// see that; this can.
	expect(await railCurrent(page), 'the preview must not jump to slide 1 on a fold restore').not.toBe(0);
});

test('a folded slide stays folded across a gallery insert above it', async ({ page }) => {
	await collapseCap(page, 3).click();
	await expect.poll(() => collapsedIndices(page)).toEqual([3]);

	await caretInto(page, 0);
	await composeSlide(page, 0).getByRole('button', { name: 'Add slide below' }).click();
	await page.getByRole('button', { name: /^Insert Blank/i }).first().click();

	// One slide arrived above it, so it is now index 4 — still folded, and folded
	// because it is the SAME slide, not because index 3 happened to stay folded.
	await expect.poll(() => collapsedIndices(page)).toEqual([4]);
});

test('a folded slide stays folded across a rail duplicate', async ({ page }) => {
	// PUT THE CARET IN THE SLIDE FIRST. Collapsing does not move the shell's current
	// slide — `toggleCollapse` dispatches a meta-only transaction with no selection
	// change, so `onCursorSlide` never fires — and the rail's Duplicate acts on the
	// CURRENT slide. Without this click the rail duplicated slide 0 and the folded
	// slide shifted 5 → 6 for a reason that had nothing to do with the restore, which
	// is the assertion this test claims to make.
	await caretInto(page, 5);
	await collapseCap(page, 5).click();
	await expect.poll(() => collapsedIndices(page)).toEqual([5]);

	await stripAction(page, 'duplicate');
	// Slide 5 is duplicated in place, so the copies are at 5 and 6. Exactly ONE stays
	// folded — the restore is greedy and one-for-one — and the count is what pins that:
	// a restore that folded both, or neither, fails here.
	await expect.poll(() => collapsedIndices(page)).toHaveLength(1);
	expect([5, 6]).toContain((await collapsedIndices(page))[0]);
});

// ── Deleting the slide you are in ───────────────────────────────────────────
// `commit()` re-anchors the caret to its own slide node across the full-doc
// rebuild — but when that node is the one being deleted there was nothing to
// anchor to, and `replaceWith` mapped the selection to the END of the document.
// So deleting slide 2 of 7 threw the caret AND the preview (which follows it) to
// slide 7: clearing a few slides in a row walked you to the back of the deck.
test('deleting the slide you are editing lands on its neighbor, not the last slide', async ({ page }) => {
	const n = await slideCount(page);
	expect(n).toBeGreaterThan(3);

	await caretInto(page, 1);
	await composeSlide(page, 1).getByRole('button', { name: 'Delete slide' }).click();

	await expect(railButtons(page)).toHaveCount(n - 1);
	// The slide that slid into the deleted one's place — NOT `n - 2`, the end of the deck.
	await expect.poll(() => activeSlide(page)).toBe(1);
});

// ── The table door: offered where a table belongs, withheld where it does not ──
// The reported symptom was "slides that don't support tables allow the adding of a table",
// and the first fix here was wrong in an instructive way. It withheld the control on 57 of
// 61 layouts on the premise that the engine DROPS a table without a table slot. It does
// not — `lib/base/base.elements.css` § UNIVERSAL TABLE renders a plain pipe table at the
// boardroom bar on almost any layout, deliberately, and rendering one proved it.
//
// But refuting that premise settled a RENDERING question, not the EDITORIAL one that was
// actually asked. A table on a title slide renders beautifully and is still the wrong slide.
// So the door is withheld on a curated list of layouts whose whole anatomy is one statement,
// one number, or one picture — and kept everywhere else, `content` very much included.
// Typing or pasting a table still works: the control stands down, the capability does not.
test('@smoke the table door is withheld on a title slide and offered on content (the Insert menu names why)', async ({ page }) => {
	// `title` — a bookend. Withheld.
	await caretInto(page, 0);
	await openInsertMenu(page, { slide: composeSlide(page, 0) });
	await expect(insertEntry(page, 'Table')).toHaveAttribute('data-disabled', '');
	await expect(insertEntry(page, 'Table')).toContainText('does not suit this layout');
	await page.keyboard.press('Escape');

	// `content` — the catch-all body layout. This is the case the derived gate got wrong, and
	// getting it wrong removed the only in-Compose route to a table on the default slide.
	await composeSlide(page, 0).getByRole('button', { name: 'Add slide below' }).click();
	await page.getByRole('button', { name: /^Insert content/i }).first().click();
	await page.locator('[role="dialog"]').waitFor({ state: 'detached' });
	await caretInto(page, 1);
	await openInsertMenu(page, { slide: composeSlide(page, 1) });
	await expect(insertEntry(page, 'Table')).not.toHaveAttribute('data-disabled', '');
	await page.keyboard.press('Escape');
});

// And when it IS offered, what it inserts must be visible. The starter table was built with
// empty cells, which serializes to `|  |  |` and renders as two hairlines — invisible on a
// dark slide, and indistinguishable from a button that did nothing. That was the real defect
// behind the report.
test('inserting a table puts a visible table on the slide', async ({ page }) => {
	await caretInto(page, 0);
	await composeSlide(page, 0).getByRole('button', { name: 'Add slide below' }).click();
	await page.getByRole('button', { name: /^Insert content/i }).first().click();
	await page.locator('[role="dialog"]').waitFor({ state: 'detached' });

	await caretInto(page, 1);
	await insertVia(page, 'Table', { slide: composeSlide(page, 1) });

	const table = composeSlide(page, 1).locator('table');
	await expect(table).toHaveCount(1);
	await expect(table).toContainText('Column');

	// …and it reaches the deck source as a real GFM table with a non-empty header, which is
	// what makes it visible once the engine renders it.
	await expect
		.poll(async () => {
			const src = await persistedSource(page);
			let text = src ?? '';
			try {
				const v = JSON.parse(text);
				if (typeof v === 'string') text = v;
			} catch {
				/* already a bare string */
			}
			return /\|\s*Column\s*\|/.test(text);
		})
		.toBe(true);
});

// ── The slide you just added is the slide you are in ────────────────────────
// The rail moved to the new slide and the preview painted it, but the caret
// stayed put — so the next thing typed went into the OLD slide, and filling in
// the skeleton you had just chosen meant finding it and clicking into it first.
test('inserting from the gallery puts the caret in the new slide', async ({ page }) => {
	const n = await slideCount(page);
	await caretInto(page, 1);
	await composeSlide(page, 1).getByRole('button', { name: 'Add slide below' }).click();
	await page.getByRole('button', { name: /^Insert Blank/i }).first().click();

	await expect(railButtons(page)).toHaveCount(n + 1);
	await expect.poll(() => activeSlide(page)).toBe(2); // directly below the one we asked from
});

// ── Both pointer states of the insert reveal (@parity) ──────────────────────
// `onInsertLayout` reveals the new slide with `focus: hasFinePointer()`, and that
// ternary had never been driven on its FALSE side. It is not cosmetic: focusing the editor
// on a touch device raises the software keyboard, which on a tablet covers half the screen
// and has to be dismissed by hand — on every single insert. So on a coarse pointer the
// reveal must still MOVE (rail and caret land on the new slide) while declining focus, and
// on a fine pointer it must take the caret so the next keystroke edits what you just chose.
//
// ONE oracle, asserting whichever half applies, because `@parity` runs in BOTH pointer
// states by design (see playwright.config.ts) — `desktop` picks these up too, since its
// grepInvert only excludes @mobile and @webkit. A test that hard-coded the touch answer
// passed on `desktop-touch` and FAILED on `desktop`, which is the tag working as intended
// and the test not. Reading the branch's own input and asserting the matching outcome pins
// the ternary in both directions at once.
test('@parity inserting from the gallery reveals the new slide, taking focus only on a fine pointer', async ({ page }) => {
	const finePointer = await page.evaluate(() => window.matchMedia('(hover: hover) and (pointer: fine)').matches);
	const n = await slideCount(page);
	await caretInto(page, 1);
	await composeSlide(page, 1).getByRole('button', { name: 'Add slide below' }).click();
	await page.getByRole('button', { name: /^Insert Blank/i }).first().click();

	await expect(railButtons(page)).toHaveCount(n + 1);
	// The reveal itself is unconditional — the new slide is where you are, either way.
	await expect.poll(() => activeSlide(page)).toBe(2);

	// Focus in the editor's TEXT is what raises a keyboard; a non-editable control of the slide bar does not.
	const focused = await page.evaluate(() => !!(document.activeElement as HTMLElement | null)?.isContentEditable && !!document.querySelector('.cs-host .ProseMirror')?.contains(document.activeElement));
	expect(focused, finePointer ? 'a fine pointer should land the caret in the new slide' : 'a coarse pointer must not grab focus (it raises the keyboard)').toBe(finePointer);
});

// A sheet opened from a control while the editor has focus, then closed. A mouse gets its caret back in the editor.
// A tap close on a touch screen must not hand focus back to the editor's text (it can raise the keyboard), so focus goes
// to the control the opening tap landed on, and a screen reader keeps its place (ui/focus-return.ts, #3150). The gallery
// (PersistentSurface) is checked here, opened and closed the way the pointer does it: a tap on a touch project, a click on
// a mouse one. A plain sheet's branch (SheetContent) runs where a tap focuses no button, which Chromium's touch emulation
// does not reproduce; the iOS Simulator's sheet focus probe (docs/scripts/ios-safari/sheet-focus-probe.js) covers it.
async function openAndCloseFromTheEditor(page: Page, launcher: Locator): Promise<{ fine: boolean; onLauncher: boolean; inText: boolean }> {
	const fine = await page.evaluate(() => window.matchMedia('(hover: hover) and (pointer: fine)').matches);
	const press = (l: Locator) => (fine ? l.click() : l.tap());
	await caretInto(page, 1);
	await press(launcher);
	const dialog = page.getByRole('dialog').filter({ visible: true }).last();
	await expect(dialog).toBeVisible();
	await press(dialog.getByRole('button', { name: /^(Close|Back\b)/ }).first());
	await expect(dialog).toBeHidden();
	return page.evaluate((el) => {
		const a = document.activeElement as HTMLElement | null;
		return { fine: window.matchMedia('(hover: hover) and (pointer: fine)').matches, onLauncher: a === el, inText: !!a?.isContentEditable };
	}, await launcher.elementHandle());
}

test('@parity @crosswidth @webkit-phone closing the add-slide gallery from Compose: a mouse gets its caret back, a tap lands on the launcher', async ({ page }) => {
	const launcher = composeSlide(page, 1).getByRole('button', { name: 'Add slide below' });
	const r = await openAndCloseFromTheEditor(page, launcher);
	if (r.fine) expect(r.inText, 'a fine pointer should get its caret back in the editor').toBe(true);
	else {
		expect(r.inText, 'a coarse pointer must not land focus in the editor text (it can raise the keyboard)').toBe(false);
		expect(r.onLauncher, 'a tap close focuses the control that opened the gallery').toBe(true);
	}
});

// The same close on a COLD gallery, the shipped site's first open: its code arrives only on the click, so a shell
// stands in for it and the real gallery replaces it (studio/lazy-panel.tsx PanelLoader). The swap dropped the hand-back:
// the real surface read focus from the page, and a shell closed before its code arrived went before its close could
// run, so the caret never came back (the test above, red on the production build only, where the idle warm-up had not
// fetched the chunk by the click; ui/persistent-surface.tsx). Holding the chunk makes the cold open every run, on any
// build. Released while the shell is open, and released only after it closed: both end with the caret back.
for (const release of ['while open', 'after the close'] as const) {
	test(`@parity @crosswidth a cold add-slide gallery replaced by its code ${release} still gives the caret back`, async ({ page }) => {
		let arrive = () => {};
		const held = new Promise<void>((r) => {
			arrive = r;
		});
		await page.route(/\/SlidePicker\.[\w-]+\.js$/, async (route) => {
			await held;
			await route.continue();
		});
		await page.reload();
		await waitForStudioPaint(page); // `reload` returns at the load event, before the Studio hydrates (F3)
		await toCompose(page);
		const fine = await page.evaluate(() => window.matchMedia('(hover: hover) and (pointer: fine)').matches);
		const press = (l: Locator) => (fine ? l.click() : l.tap());
		const launcher = composeSlide(page, 1).getByRole('button', { name: 'Add slide below' });
		await caretInto(page, 1);
		await press(launcher);
		// The gallery by its name, shell or panel: whichever is drawn is the one visible.
		const gallery = page.getByRole('dialog', { name: 'New slide' }).filter({ visible: true });
		await expect(gallery.locator('[data-panel-shell]'), 'the gallery opened warm: nothing was held').toBeAttached();
		// Its slide-in over, so the press below lands on a control that has stopped moving (F10): this test is about the
		// swap, and a press lost mid-slide left the shell open, then the release opened the real panel (1 run in ~260).
		await gallery.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
		if (release === 'while open') {
			arrive();
			await expect(page.getByRole('button', { name: /^Insert Blank/i }).first()).toBeVisible();
		}
		await press(gallery.getByRole('button', { name: /^(Close|Back\b)/ }).first());
		// The press closed it before the code arrives (a lost press would leave it open, and the release would open the panel).
		await expect(page.locator('[data-slot="persistent-surface-box"][data-state="open"]')).toHaveCount(0);
		arrive();
		await expect(gallery).toBeHidden();
		const handle = await launcher.elementHandle();
		const at = () =>
			page.evaluate((el) => {
				const a = document.activeElement as HTMLElement | null;
				return { onLauncher: a === el, inText: !!a?.isContentEditable };
			}, handle);
		if (fine) await expect.poll(async () => (await at()).inText, { message: 'a fine pointer should get its caret back in the editor' }).toBe(true);
		else await expect.poll(at, { message: 'a tap close focuses the control that opened the gallery, not the editor' }).toEqual({ onLauncher: true, inText: false });
	});
}

// The caret comes back to the SLIDE it left, however slow the machine. The gallery's search field takes the page's
// selection, so the editor refocused on close holds no caret; the browser puts one at the start of the text, and
// ProseMirror restores its own only when that reset arrives within 200 ms of the focus. A loaded 4-worker run went past
// that, the caret landed in slide 0, and the test above lost slide 1's launcher (the surface now hands the caret back
// itself, ui/focus-return.ts `returnFocus`). The stall below makes the slow machine every run: 300 ms of main thread
// right after the editor's focus, before the browser reports where its caret is.
// Untagged, so only `desktop` (a mouse) runs it: a coarse pointer gets no caret back, which the test above covers.
test('closing the add-slide gallery gives a mouse its caret back on the same slide, on a slow machine too', async ({ page }) => {
	await caretInto(page, 1);
	await composeSlide(page, 1).getByRole('button', { name: 'Add slide below' }).click();
	const dialog = page.getByRole('dialog').filter({ visible: true }).last();
	await expect(dialog).toBeVisible();
	await page.evaluate(() => {
		const editor = document.querySelector('.cs-host .ProseMirror');
		const stall = (e: Event) => {
			if (e.target !== editor) return;
			document.removeEventListener('focusin', stall, true);
			const t = performance.now();
			while (performance.now() - t < 300) {
				/* a busy machine */
			}
		};
		document.addEventListener('focusin', stall, true);
	});
	await dialog.getByRole('button', { name: /^(Close|Back\b)/ }).first().click();
	await expect(dialog).toBeHidden();
	await expect.poll(() => page.evaluate(() => !!(document.activeElement as HTMLElement | null)?.isContentEditable)).toBe(true);
	// Where the browser says the caret is, once it has said it: the selection's slide, read from the DOM.
	await expect
		.poll(() => page.evaluate(() => [...document.querySelectorAll('.cs-slide')].findIndex((s) => s.contains(getSelection()?.anchorNode ?? null))))
		.toBe(1);
	await expect.poll(() => activeSlide(page)).toBe(1);
	await expect(composeSlide(page, 1).getByRole('button', { name: 'Add slide below' })).toBeVisible();
});

// A touch screen with a hardware keyboard picks a tile by key, so the gallery's close hands focus back to the editor
// (the last input was a key, not a tap). The insert has already moved Compose to the new slide without focusing it, so
// the caret saved when the gallery opened (slide 1) is stale: putting it back undid the insert's caret. The hand-back now
// skips a restore when the editor's content changed while the sheet was open, and Compose then puts back its own selection
// (FOCUS_RETURN, ui/focus-return.ts; #3636 review). Without the guard this ended on slide 1, 10 of 10; with the guard but
// not Compose's own restore, the stall below put it on slide 0.
test('@parity a touch screen that picks a gallery tile by keyboard ends with the caret on the new slide', async ({ page }) => {
	// The touch projects are the case; a mouse (desktop) runs the same steps by click, where the insert itself focuses
	// the editor, and must end on the new slide too.
	const fine = await page.evaluate(() => window.matchMedia('(hover: hover) and (pointer: fine)').matches);
	const press = (l: Locator) => (fine ? l.click() : l.tap());
	await press(slideContent(page, 1));
	await expect.poll(() => activeSlide(page)).toBe(1);
	const n = await page.locator('.cs-slide').count();
	await press(composeSlide(page, 1).getByRole('button', { name: 'Add slide below' }));
	const dialog = page.getByRole('dialog').filter({ visible: true }).last();
	await expect(dialog).toBeVisible();
	await page.getByPlaceholder(/^Search (\d+ )?slides/).fill('divider');
	const tile = page.getByRole('button', { name: /^Insert divider/i }).first();
	await tile.focus();
	// The slow machine, every run (as the test above): 300 ms of main thread right after the editor regains focus, past
	// ProseMirror's 200 ms window. A plain refocus then loses to the browser's reset at the start of the deck.
	await page.evaluate(() => {
		const editor = document.querySelector('.cs-host .ProseMirror');
		const stall = (e: Event) => {
			if (e.target !== editor) return;
			document.removeEventListener('focusin', stall, true);
			const t = performance.now();
			while (performance.now() - t < 300) {
				/* a busy machine */
			}
		};
		document.addEventListener('focusin', stall, true);
	});
	await page.keyboard.press('Enter');
	await expect(dialog).toBeHidden();
	await expect.poll(() => page.locator('.cs-slide').count()).toBe(n + 1);
	await expect.poll(() => activeSlide(page), { message: 'Compose should be on the inserted slide' }).toBe(2);
	await expect
		.poll(() => page.evaluate(() => [...document.querySelectorAll('.cs-slide')].findIndex((s) => s.contains(getSelection()?.anchorNode ?? null))))
		.toBe(2);
});

test('@parity the slide menu opens again straight after it closes', async ({ page }) => {
	// A closing menu used to stay mounted through its fade, and its press-outside watcher took the next press on the ⋯ as
	// outside, so the menu that press opened closed 9 ms later (strip-actions/menu.tsx; the walk below met it once in ten).
	const trigger = page.locator('[data-strip]').filter({ visible: true }).getByRole('button', { name: 'Slide actions' }).first();
	// A phone shows no slide strip beside Compose (its strip lives behind the preview); this check is for the widths that do.
	test.skip(!(await trigger.isVisible()), 'no slide strip beside Compose at this width');
	await openStripMenu(page);
	await slideContent(page, 0).click();
	await expect(trigger).toHaveAttribute('aria-expanded', 'false');
	await trigger.click();
	await expect(trigger).toHaveAttribute('aria-expanded', 'true');
	await expect(page.locator('[data-strip-menu-content][data-state="open"]')).toBeVisible();
});

// ── The fuzz walk itself ────────────────────────────────────────────────────
// A deterministic random walk (fixed seed, so a failure is replayable) over the
// op families a non-technical author actually reaches, asserting the four
// structural invariants after every op. It is deliberately NOT a script of one
// scenario: the defects above were found by ORDERS nobody would think to write
// down — a cut, then a rail move, then a mode switch, then a paste.
/** One walk step's hang deadline: above the 15 s an `expect` inside it may wait, about 5x the slowest step measured under load. */
const STEP_HANG = 30_000;
/** The whole walk test, boot included: the slowest run estimated from the measurements (about 84 s), with room above it. */
const WALK_BUDGET = 120_000;

/** The ACTIVE deck's persisted source (`persistedSource` returns whichever deck's key comes first). */
function activeSource(page: Page): Promise<string> {
	return page.evaluate(() => {
		const id = JSON.parse(window.localStorage.getItem('lattice-studio-active') ?? 'null')?.deckId;
		const raw = (id && window.localStorage.getItem(`lattice-studio-src-${id}`)) || '';
		// Stored as JSON (see `slideClasses`); a bare string is accepted too.
		try {
			const v = JSON.parse(raw);
			return typeof v === 'string' ? v : raw;
		} catch {
			return raw;
		}
	});
}

test('a randomized walk over the compose ops holds the structural invariants', async ({ page }) => {
	// THE BUDGET IS SIZED FOR THE SLOWEST RUNNER MEASURED, and each step carries its own hang deadline (F4).
	// Alone the walk takes about 8 s after an 8 s boot. Under 4 workers and 8 CPU burners each run took 52–58 s, and in
	// a full sweep the boot alone took 15.8 s and the steps about 2 s each (a Delete click spent 4.2 s re-rendering), so
	// 22 of the 34 steps fit in the old 60 s and the test failed with every invariant holding. The slowest run, estimated
	// from the worst boot and step times, is about 84 s (16 s boot + 34 × 2 s; the slowest recorded is 78 s); WALK_BUDGET
	// leaves room above that and still bounds a run that crawls on every step. A hang that no action or expect timeout
	// bounds (a bare page.evaluate, or many waits in one op) fails its step at STEP_HANG, named.
	test.setTimeout(WALK_BUDGET);
	// Fixed seed. Every op DRAWS unconditionally (see `deleteSlide`) so the stream does
	// not depend on live DOM state, which is what makes a failure replayable rather than
	// merely reproducible-if-you-are-lucky. Be clear about the scope, though: one seed at
	// 34 steps is a REGRESSION NET, not the sweep that found these defects — that was six
	// seeds x 60 ops driven from a scratch harness. This is the part worth committing.
	let s = 20260902 >>> 0;
	const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
	const int = (n: number) => Math.floor(rnd() * n);
	const pick = <T>(a: T[]): T => a[int(a.length)];

	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)));

	const ops: Record<string, () => Promise<void>> = {
		async type() {
			const n = await page.locator('.cs-slide').count();
			await slideContent(page, int(n)).click();
			await page.keyboard.type(pick(['abc', '# ', '- ', '1. ', '> ', '**b**', '`c`', '---', 'éè 🎉']));
		},
		async key() {
			await page.keyboard.press(pick(['Backspace', 'Delete', 'Enter', 'Tab', 'Home', 'End', 'ControlOrMeta+z', 'ControlOrMeta+Shift+z', 'ControlOrMeta+b']));
		},
		async collapse() {
			const n = await page.locator('.cs-slide').count();
			await collapseCap(page, int(n)).click();
		},
		async deleteSlide() {
			const n = await page.locator('.cs-slide').count();
			// DRAW FIRST, then decide. An early return that skips the draw makes the RNG
			// stream depend on the live slide count, so every op after it shifts and the
			// "fixed seed, so a failure is replayable" claim below stops being true. Draw
			// unconditionally; only the ACTION is conditional.
			const i = int(n);
			if (n <= 2) return;
			await slideContent(page, i).click();
			await composeSlide(page, i).getByRole('button', { name: 'Delete slide' }).click();
		},
		async rail() {
			// The move controls are legitimately DISABLED at the ends of the deck (earlier on
			// the first slide, later on the last). Skipping a disabled one is the walk being
			// correct about the app, not the walk avoiding a bug — a disabled control that the
			// walk insisted on clicking would report a 15s timeout as if it were a defect.
			// The draw happens before the enabled check, for the determinism reason above.
			// The strip's actions live in its slide menu (components/studio/strip-actions); a disabled item stays in the menu, so the walk
			// reads its state there and closes the menu instead of picking it.
			const name = pick(['duplicate', 'move-before', 'move-after', 'Previous slide', 'Next slide']);
			if (name === 'Previous slide' || name === 'Next slide') {
				const btn = page.getByRole('button', { name, exact: true }).first();
				if (await btn.isEnabled()) await btn.click();
				return;
			}
			// A `railPick` tap on the pill that is already current opens this menu too, and the ⋯ would then close it.
			// `openStripMenu` opens it only when its ⋯ says it is closed.
			await openStripMenu(page);
			const item = page.locator(`[data-strip-menu-content][data-state="open"] [data-strip-action="${name}"]`);
			if ((await item.getAttribute('data-disabled')) === null) await item.click();
			else await page.keyboard.press('Escape');
		},
		async railPick() {
			const n = await railButtons(page).count();
			const pill = railButtons(page).nth(int(n));
			// A tap on the pill that is already current toggles the slide menu instead (strip-actions/gestures.ts), and the ⋯'s
			// `aria-expanded` follows a render later. Read it before the tap and wait for it to flip, or the next op reads the
			// old state and its ⋯ click undoes the toggle (seen once in 100 runs; HARD RULE #34's repeat run on #3150).
			const trigger = page.locator('[data-strip]').filter({ visible: true }).getByRole('button', { name: 'Slide actions' }).first();
			const wasCurrent = (await pill.getAttribute('aria-current')) === 'true';
			const menuBefore = wasCurrent && (await trigger.isVisible()) ? await trigger.getAttribute('aria-expanded') : null;
			await pill.click();
			// Wait for the pick to land before the next op reads the strip (F3, engineering/decisions/2026-11-06-flaky-tests.md).
			await expect(pill).toHaveAttribute('aria-current', 'true');
			if (menuBefore !== null) await expect(trigger).not.toHaveAttribute('aria-expanded', menuBefore);
		},
		async copyPaste() {
			const n = await page.locator('.cs-slide').count();
			const src = int(n);
			const clipBefore = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
			await slideContent(page, src).click();
			await page.keyboard.press('ControlOrMeta+a');
			await page.keyboard.press(pick(['ControlOrMeta+c', 'ControlOrMeta+x']));
			// WAIT FOR THE CLIPBOARD TO ACTUALLY HOLD THE COPY. Back-to-back ⌘C ⌘V fires the
			// paste against an empty clipboard, and this op then degrades silently into
			// "select and copy" — which is how a walk like this one stayed green over the very
			// class-wipe defect the named tests above pin. A non-empty check is not enough in
			// the named tests (a previous test's contents satisfy it); here the walk has no
			// stable marker to poll for, so it waits for the clipboard to CHANGE instead.
			await expect.poll(() => page.evaluate(() => navigator.clipboard.readText().catch(() => ''))).not.toBe(clipBefore);
			await slideContent(page, int(n)).click();
			await page.keyboard.press('ControlOrMeta+v');
		},
		async scroll() {
			await page.locator('.cs-host').hover();
			await page.mouse.wheel(0, pick([-900, -300, 300, 900, 2400]));
		},
	};
	const names = Object.keys(ops);

	await seedPersistence(page);
	// 34 steps, not a round number: measured against the pre-fix build, this seed first
	// reaches a class-losing paste at step 31, and a walk that stops before its own defect
	// is a walk that certifies nothing.
	let lastCount = 0;
	let lastClassed = 0;
	for (let step = 0; step < 34; step++) {
		const op = pick(names);
		// Each step is its own hang guard (F4, engineering/decisions/2026-11-06-flaky-tests.md): a step that stops
		// making progress fails at STEP_HANG with its number and op in the title, instead of the whole walk
		// running out of one shared total partway through, with every check still holding.
		await test.step(`step ${step}: ${op}`, async () => {
			await ops[op]();

			// 1 + 2: Compose, the rail, and the persisted source agree on the slide count. Compose
			// shows one card per AUTHORED slide (chunk); the rail one pill per RENDERED slide, which
			// is more than one per chunk when the deck splits on headings (Fuoco, #1570). Both are
			// read off the slide index of the persisted source, polled for its ~400 ms debounce.
			const composeCount = await page.locator('.cs-slide').count();
			await expect
				.poll(
					async () => {
						const ix = buildDeckIndex(await activeSource(page));
						return `compose ${composeCount}/${ix.units.length} · rail ${await railButtons(page).count()}/${ix.partBase[ix.units.length]}`;
					},
					{ message: `after "${op}": compose vs rail vs source` },
				)
				.toMatch(/^compose (\d+)\/\1 · rail (\d+)\/\2$/);
			await expect
				.poll(async () => (await slideClasses(page)).length, { message: `after "${op}": compose vs source` })
				.toBe(composeCount);

			// 3: no slide lost its layout assignment. Counted, not a blanket "no slide without a `_class`": a strip
			// op on a slide that headings split off a block (2026-10-27-slide-structure-strip.md §6) writes that slide as
			// a block of its own, which has no `_class` because it never had one (the engine renders it as the default,
			// as before the op). So the slides that HAVE a class may only become fewer when slides go: a paste that wipes
			// a class leaves the count of slides alone and the count of classed ones one short.
			const classes = await slideClasses(page);
			const classed = classes.filter((c) => c !== '∅').length;
			if (classes.length >= lastCount) expect(classed, `after "${op}": a slide lost its _class (${JSON.stringify(classes)})`).toBeGreaterThanOrEqual(lastClassed);
			lastCount = classes.length;
			lastClassed = classed;

			// 4: the disclosure state a screen reader hears matches the one a sighted user sees.
			const folded = await collapsedIndices(page);
			const aria = await page.evaluate(() => [...document.querySelectorAll('.cs-slide')].map((s) => s.querySelector('.cs-sc-cap')?.getAttribute('aria-expanded')));
			expect(aria, `after "${op}": aria-expanded disagrees with the fold`).toEqual(aria.map((_, i) => (folded.includes(i) ? 'false' : 'true')));

			expect(errors, `after "${op}"`).toEqual([]);
		}, { timeout: STEP_HANG });
	}
});

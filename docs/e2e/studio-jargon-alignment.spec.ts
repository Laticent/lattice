// RAIL SELECTION vs WHAT THE PREVIEW SHOWS, on the real reported deck.
//
// Reported: "the slide I am previewing via the preview slide selection is not the slide text that is
// in full view in the editor. I feel like the count or something is off." That is an INDEX/COUNT
// misalignment, not staleness — and `examples/gallery-jargon.md` is the deck it was seen on. It sets
// `pagination: true` and a running `header:`, so the deck-context gate renders the WHOLE deck and
// narrows by index, which is exactly the path where an index can name the wrong section.
//
// The deck is not perturbed with markers: each slide is identified by its OWN first heading, read out
// of the source, so nothing about the deck's layout or splitting changes to accommodate the test.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fenceRanges } from '../src/lib/slide-directives';
import { expect, gotoStudio, livePreview, railButtons, setEditorContent, test } from './studio-fixture';

// These specs are ES modules, so `__dirname` does not exist.
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DECK = fs.readFileSync(path.join(HERE, '../../examples/gallery-jargon.md'), 'utf8');

/** An INDEPENDENT slide splitter, deliberately not the Studio's — so the rail-count assertion below
 *  has something to disagree with. Read the limits before trusting it:
 *
 *  It is NOT parity with `lint.ts`. That claim was true when written and is now false: since #1271
 *  (2026-08-05) `lint.ts` derives boundaries from the engine's own markdown-it via
 *  `lib/core/slide-boundaries.mjs`, not a regex. This replica still matches `\n-{3,}\n`, so the two
 *  disagree on at least six real forms — `***`, `___`, `- - -`, a trailing space after `---`, an
 *  indented `  ---`, and a `---` inside an HTML comment. `examples/gallery-jargon.md` uses plain
 *  `---` throughout, which is the only reason this passes.
 *
 *  So: adding any of those forms to the deck reds this file for a DECK reason, reported as a rail
 *  count mismatch — "the count is off", which is the user report these specs exist for. Whether to
 *  keep an independent splitter (and teach it the other forms) or import the real one (and lose the
 *  independence) is an open call, not settled here. */
function splitSlides(src: string): string[] {
	const fences = fenceRanges(src);
	const inFence = (i: number) => fences.some(([a, b]) => i >= a && i < b);
	const re = /\n-{3,}\n/g;
	const out: string[] = [];
	let pos = 0;
	let m: RegExpExecArray | null;
	while ((m = re.exec(src))) {
		if (inFence(m.index + 1)) continue;
		out.push(src.slice(pos, m.index));
		pos = m.index + m[0].length;
	}
	out.push(src.slice(pos));
	return out.map((s) => s.trim()).filter(Boolean);
}
const stripFm = (s: string) => s.replace(/^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n/, '');

/** The first heading text of a slide, as the reader would see it. */
function headingOf(slide: string): string | null {
	const m = slide.match(/^#{1,3}[ \t]+(.+?)[ \t]*$/m);
	if (!m) return null;
	// Strip inline markup and the authored trailing period the engine normalizes.
	return m[1].replace(/[*`_[\]]/g, '').replace(/\.$/, '').trim() || null;
}

test('jargon deck: every rail selection previews THAT slide', async ({ page }) => {
	test.setTimeout(600_000);
	const authored = splitSlides(stripFm(DECK));
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	// The rail count IS the Studio's slide count. If it disagrees with the splitter the test
	// replicates, that alone is the "count is off" the report describes — so assert it explicitly
	// rather than adapting to whatever the UI says.
	await expect
		.poll(() => railButtons(page).count(), { timeout: 60_000 })
		.toBe(authored.length);

	const wrong: string[] = [];
	for (let i = 0; i < authored.length; i++) {
		const want = headingOf(authored[i]);
		if (!want) continue; // a slide with no heading cannot be identified this way
		await railButtons(page).nth(i).click();
		try {
			await expect
				.poll(async () => (await livePreview(page).locator('.lattice section').first().innerText()).replace(/\s+/g, ' '), { timeout: 8_000 })
				.toContain(want);
		} catch {
			const got = (await livePreview(page).locator('.lattice section').first().innerText()).replace(/\s+/g, ' ').slice(0, 90);
			wrong.push(`rail ${i + 1}/${authored.length}: expected ${JSON.stringify(want)}, preview showed ${JSON.stringify(got)}`);
		}
	}
	expect(wrong, `${wrong.length} of ${authored.length} rail selections previewed the wrong slide:\n${wrong.join('\n')}`).toEqual([]);
});

/** The line the editor's reveal scrolls to: a slide's first line of actual CONTENT. Mirrors
 *  `deckEditableOffset` in docs/src/lib/deck-outline/deck-outline.ts — skip blank lines and lone directive
 *  comments (`<!-- _class: … -->` and siblings), fall back to the slide's first line when a slide is
 *  nothing but directives. Replicated rather than imported so the test states the contract
 *  independently of the module it checks — and unlike `splitSlides` above, this one IS still parity:
 *  `deckEditableOffset` walks past blank lines and lone directive comments with the same rule. */
function editableLineOf(slide: string): string {
	const isDirective = (l: string) => /^<!--(?:(?!-->).)*-->$/.test(l);
	const lines = slide.split('\n').map((l) => l.trim());
	return lines.find((l) => l && !isDirective(l)) ?? lines[0];
}

// THE REPORTED PAIR: rail selection vs what the EDITOR frames. The test above checks rail→preview,
// which was already correct; the report was that the editor shows a DIFFERENT slide than the one
// selected. `slideStartOffset` counted the front matter's closing `---` as separator #0, so
// the editor's reveal of slide k framed slide k-1 on every deck with front matter.
test('jargon deck: the editor frames the slide the rail selected', async ({ page }) => {
	test.setTimeout(600_000);
	const authored = splitSlides(stripFm(DECK));
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await expect.poll(() => railButtons(page).count(), { timeout: 60_000 }).toBe(authored.length);

	const wrong: string[] = [];
	// PRECISION MATTERS HERE, and two weaker signals were tried and thrown away before any of this. The
	// DOM selection came back empty (a rail click moves focus off the editor). "Slide i's first line is
	// in the rendered DOM" PASSED with the bug reintroduced, because CodeMirror builds a margin of lines
	// around the viewport — a one-slide error still leaves the target line in the DOM. So this measures
	// the SCROLL POSITION, against the contract the editor's reveal (`revealFocus` in Editor.tsx) ACTUALLY implements:
	//
	//   `v.dispatch({ effects: EditorView.scrollIntoView(caret, { y: 'start', yMargin: 8 }) })`
	//   where `caret = deckEditableOffset(index, unit, part)` (Editor.tsx `revealFocus`)
	//
	// — TOP-ANCHOR the slide's first editable line, which is the line after its `<!-- _class: … -->`
	// directive. So the discriminating measurement is that line's distance from the TOP of the
	// scroller: 0 (± the 8px margin and sub-pixel rounding) when slide i is framed, and a whole slide
	// away (≥ ~150px; the deck's slides are 6–16 lines at ~26px) under an off-by-one. Measured on a
	// real run, all eight sampled rails land it at +5px.
	//
	// THIS ASSERTION WAS REWRITTEN, and the old one is why (#1315). It read "the editor's vertical
	// center falls inside slide i", which was correct for the reveal of the day — `scrollIntoView` over
	// the whole slide RANGE with `y: 'center'`. #1301 deliberately replaced that with the top-anchored
	// editable line (centering leaves the previous slide's tail above the one you picked, and how much
	// of it you see depends on how long that slide happens to be), and did not update this spec. It has
	// been failing 7 of 8 rails on main ever since — on a suite that is NIGHTLY, off the PR gate — while
	// the behavior it guards was correct the whole time. A guard pinned to a superseded contract reports
	// nothing about the contract that replaced it.
	//
	// A sample across the deck rather than all 58: each step scrolls and measures. Index 0 and the last
	// slide are in deliberately — 0 is the front-matter case, and the last is the one CodeMirror could
	// not clamp-free center under the old contract. Both top-anchor cleanly here, because `scrollPastEnd`
	// gives the scroller enough slack to bring the final line to the top.
	const indices = [0, 1, 2, 3, 7, 20, 40, authored.length - 1];
	// Matching a rendered line by its TEXT is only sound while that text is unique in the document —
	// otherwise a duplicate elsewhere could stand in for the line under test. Assert it rather than
	// assume it, so editing the deck surfaces here instead of silently weakening the measurement.
	const docLines = DECK.split('\n').map((l) => l.trim());
	for (const i of indices) {
		const t = editableLineOf(authored[i]);
		expect(docLines.filter((l) => l === t).length, `sampled slide ${i}'s first editable line ${JSON.stringify(t)} is not unique in the deck, so it cannot identify a rendered line`).toBe(1);
	}
	const TOLERANCE = 40; // ~1.5 lines: absorbs yMargin + rounding, far under one slide
	// THE SETTLE IS COUNTED IN FRAMES, not timed (HARD RULE #32, F1). The reveal is a scroll the click dispatches and
	// CodeMirror lays out on its next measure, so a prompt one lands within a handful of the page's own frames on any
	// machine; a deferred one (the 2.5 s defer that motivated the old budget) needs well over a hundred. A loaded runner
	// paints fewer frames per second, which only makes a deferral cheaper in frames, never a prompt reveal dearer.
	// 30 frames is half a second at 60 fps, several times what a prompt reveal takes.
	const SETTLE_FRAMES = 30;
	// The caret is only readable when the editor took focus, which on this project it does:
	// `StudioShell.goToSlide` passes `focus: hasFinePointer()`, and the desktop project reports
	// `(hover: hover) and (pointer: fine)` — verified, not assumed. A rail pick on a TOUCH device
	// deliberately skips the focus (it would raise the keyboard), so this half of the contract is
	// desktop-only by design. Where the caret cannot be read the index is recorded and reported rather
	// than silently passed.
	const caretUnmeasured: number[] = [];
	const measure = (text: string, waitFrames = 0) =>
		page.evaluate(
			async ({ text, waitFrames, tolerance }: { text: string; waitFrames: number; tolerance: number }) => {
				const sample = () => {
				const scroller = document.querySelector('.cm-scroller');
				if (!scroller) return null;
				const s = scroller.getBoundingClientRect();
				const lines = [...scroller.querySelectorAll('.cm-line')];
				const el = lines.find((l) => (l.textContent ?? '').trim() === text);
				// What IS at the top right now — an off-by-one names the slide it framed instead. Skip
				// blank lines: the line above a slide's first content is usually its directive's blank
				// neighbor, and reporting "" tells the reader nothing.
				const atTopEl = lines.find((l) => l.getBoundingClientRect().bottom > s.top + 1 && (l.textContent ?? '').trim());
				const atTopText = (atTopEl?.textContent ?? '').trim().slice(0, 60);
				// THE CARET, not just the scroll. the reveal has a two-part contract — frame the slide
				// AND park the caret on its first editable line, so the next keystroke edits the slide you
				// picked instead of corrupting its `_class` directive (#1288/#1291). Measuring only the
				// scroll left that half unguarded at EVERY tier: pointing the selection at the raw slide
				// start (the directive line) while leaving the scroll correct keeps all three specs green
				// and puts the author's first keystroke inside the comment.
				//
				// Read the NATIVE selection, not a cursor element: this editor enables no `drawSelection`
				// extension, so there is no `.cm-cursor` to measure — CodeMirror leaves the caret to the
				// browser's contenteditable. Climb from the selection anchor to its `.cm-line` and compare
				// text, which is exact rather than geometric.
				const sel = window.getSelection();
				let node: Node | null = sel?.rangeCount ? sel.anchorNode : null;
				while (node && !(node instanceof HTMLElement && node.classList.contains('cm-line'))) node = node.parentNode;
				const caretLine = node instanceof HTMLElement ? (node.textContent ?? '').trim() : null;
				if (!el) return { found: false, offset: 0, atTopText, caretLine };
				return { found: true, offset: Math.round(el.getBoundingClientRect().top - s.top), atTopText, caretLine };
				};
				// With `waitFrames`, sample once per animation frame until the line is framed or the frames run out, and
				// say how many it took: the settle is counted in the page's own frames, never in milliseconds.
				let m = sample();
				let frames = 0;
				while (waitFrames > 0 && frames < waitFrames && (!m?.found || Math.abs(m.offset) > tolerance)) {
					await new Promise((r) => requestAnimationFrame(r));
					frames++;
					m = sample();
				}
				return m ? { ...m, frames } : null;
			},
			{ text, waitFrames, tolerance: TOLERANCE },
		);
	for (const i of indices) {
		await railButtons(page).nth(i).click();
		const want = editableLineOf(authored[i]);
		// POLL to the settled state rather than sleeping a guessed interval — a fixed wait is a bet that a
		// loaded CI box finishes in the time the author guessed, and losing that bet reads as a real
		// failure. Bounded so a genuinely wrong position still reports: the loop exits on the deadline
		// with the LAST measurement, which the assertions below then judge.
		//
		// Polling to success is safe HERE (unlike the caret→preview test below) because a rail click
		// moves the editor to a slide it was not on, so the passing state is the one this click produces
		// — not one that was already true beforehand. The one exception is the boundary: the reveal's
		// dispatch is synchronous but its SCROLL is not — CodeMirror ends `update` with
		// `requestMeasure()`, which applies the scroll target inside a `requestAnimationFrame` callback
		// one frame later. So a read taken before that frame sees the PREVIOUS slide's position, and for
		// consecutive sampled indices that stale reading is the one a +1 off-by-one would need to pass.
		// Yield a frame first so the loop cannot open that window. (In practice Playwright's click
		// round-trip already outlasts a frame — measured 44–225ms — but "in practice" is not a contract.)
		await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
		// AND THE SETTLE IS PART OF THE ASSERTION: correct AND prompt. Polling to success alone would absorb any stall
		// shorter than its deadline and report green (deferring the scroll dispatch by 2.5 s passed a plain poll and
		// failed the old sleep, demonstrated). So the frames it took are counted and held to a budget.
		// One evaluate that samples every frame until the line is framed, bounded at SETTLE_FRAMES; a stall past
		// that is reported below, by its frame count.
		const m = await measure(want, SETTLE_FRAMES + 1);
		const settleFrames = m?.frames ?? 0;
		if (!m) {
			wrong.push(`rail ${i}: no editor scroller found`);
		} else if (!m.found) {
			wrong.push(`rail ${i}: slide ${i}'s first editable line ${JSON.stringify(want)} is not rendered at all`);
		} else if (Math.abs(m.offset) > TOLERANCE) {
			wrong.push(
				`rail ${i}: slide ${i}'s first editable line ${JSON.stringify(want)} sits ${m.offset}px from the top of the editor (want 0 ±${TOLERANCE}) — a different slide is framed; the line at the top is ${JSON.stringify(m.atTopText)}`,
			);
		} else if (settleFrames > SETTLE_FRAMES) {
			wrong.push(
				`rail ${i}: the editor framed the right slide but took ${settleFrames} frames to do it (budget ${SETTLE_FRAMES}) — a reveal this slow is a visible stall after every rail click`,
			);
		} else if (m.caretLine === null) {
			caretUnmeasured.push(i);
		} else if (m.caretLine !== want) {
			wrong.push(
				`rail ${i}: the slide is framed but the CARET sits on ${JSON.stringify(m.caretLine.slice(0, 60))} instead of slide ${i}'s first editable line ${JSON.stringify(want)} — the next keystroke would edit the wrong line (a caret in the _class directive corrupts it, #1288/#1291)`,
			);
		}
	}
	// The caret half is only guarded where it could be READ. If the cursor layer never rendered, say so
	// loudly rather than reporting a coverage level this run did not achieve.
	expect(caretUnmeasured, `the caret could not be measured on rails ${caretUnmeasured.join(', ')} — the cursor layer did not render, so the reveal's caret contract went unchecked`).toEqual([]);
	expect(wrong, `the editor framed the wrong slide:\n${wrong.join('\n')}`).toEqual([]);
});

// THE OTHER DIRECTION, and the one the report named FIRST: "the slide I am editing is not the slide
// displayed in the preview." Moving the caret drives the shown slide — Editor.tsx feeds
// `slideIndexAt(doc, selection.head)` to `onCursorSlide`, which sets the active slide. The fix to
// `slideIndexAt` is unit-covered, but the property a human checks is this one: click into a slide's
// text and the preview must show THAT slide.
test('jargon deck: clicking into a slide previews THAT slide', async ({ page }) => {
	test.setTimeout(600_000);
	const authored = splitSlides(stripFm(DECK));
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await expect.poll(() => railButtons(page).count(), { timeout: 60_000 }).toBe(authored.length);

	const wrong: string[] = [];
	const skipped: number[] = [];
	const indices = [1, 2, 3, 7, 20, 40, authored.length - 1];
	const previewText = async () => (await livePreview(page).locator('.lattice section').first().innerText()).replace(/\s+/g, ' ');
	const park = headingOf(authored[0]);
	if (!park) throw new Error('the deck\'s slide 0 has no heading, so the park on it cannot be read off the preview');
	for (const i of indices) {
		const want = headingOf(authored[i]);
		// No heading (the sampled quote slide) — it cannot be identified in the preview by text. Counted
		// as a skip like every other, so the all-skipped guard below sees the true total.
		if (!want) {
			skipped.push(i);
			continue;
		}
		// THE PREVIEW MUST START SOMEWHERE ELSE. Revealing slide i with the rail — the obvious way to
		// build its lines — also moves the PREVIEW to slide i, which makes the assertion below true
		// before the click under test does anything. That is not hypothetical: with the rail-reveal
		// shape, deleting `await line.click()` outright left this test GREEN. It could detect a wrong
		// index mapping and could not detect a click that did nothing at all.
		//
		// So: park the preview on slide 0, then SCROLL the editor to build slide i's lines. An app-made scroll
		// of the CodeMirror scroller moves no caret, so the preview stays on slide 0 while slide i becomes
		// clickable (a READER's scroll would move it: see the wheel below) — and the pass condition turns into an observable CHANGE (0 → i) that a dead click
		// cannot produce. That also retires the 400ms settle this used to need: there is now a positive
		// signal to poll for, so nothing here is a guessed interval.
		await railButtons(page).nth(0).click();
		// AND WAIT FOR THAT PARK'S REVEAL TO LAND before scrolling. The click dispatches a scroll that CodeMirror applies
		// on its next measure; a step of ours that builds slide i's line first is then undone by it, the line is
		// virtualized away, and the click below waits on a detached element (1 run in 30). Slide 0's first editable
		// line framed at the top of the editor is the reveal done.
		await page.waitForFunction(
			(text) => {
				const scroller = document.querySelector('.cm-scroller');
				const line = scroller && [...scroller.querySelectorAll('.cm-line')].find((l) => (l.textContent ?? '').trim() === text);
				return !!line && Math.abs(line.getBoundingClientRect().top - scroller.getBoundingClientRect().top) <= 40;
			},
			editableLineOf(authored[0]),
			{ polling: 'raf', timeout: 15_000 },
		);
		// AND THE PREVIEW'S HALF OF THE PARK: slide 0 of THIS deck painted, read off the preview before anything is
		// clicked. The rail count above comes from the editor's source, not from the preview, so it says nothing about
		// what the preview drew. The flake's second shape was the preview frozen on the welcome deck for all seven
		// iterations; its cause is not known yet (a render that failed, one that hung, or a source that never arrived).
		// If it comes back it fails HERE, with the preview's own status line in the message, so the run names its cause.
		try {
			await expect.poll(previewText, { timeout: 30_000 }).toContain(park);
		} catch {
			const status = await page.locator('[aria-label="Live deck preview"] [role="status"]').allInnerTexts();
			throw new Error(
				`slide ${i}: the preview never showed slide 0 (${JSON.stringify(park)}) of the deck the test set; it shows ${JSON.stringify((await previewText()).slice(0, 90))}, and its status line reads ${JSON.stringify(status.join(' | ') || '(none)')}`,
			);
		}
		const ownLines = authored[i].split('\n').map((l) => l.trim()).filter((l) => l.length > 8);
		const target = ownLines[ownLines.length - 1];
		// A slide of nothing but short lines yields no target; `hasText: undefined` would silently drop
		// the text filter and click an arbitrary line, so skip rather than measure the wrong thing.
		if (!target) {
			skipped.push(i);
			continue;
		}
		// `hasText` is a SUBSTRING match, so this is only sound while the target appears once. Test 2's
		// pre-check has the same requirement for the same reason; assert it here too rather than
		// inheriting today's deck as a silent assumption.
		if (DECK.split('\n').filter((l) => l.trim().includes(target)).length !== 1) {
			skipped.push(i);
			continue;
		}
		const line = page.locator('.cm-line', { hasText: target }).first();
		// BUILD THE LINE WITH THE EDITOR'S OWN SCROLL, not by nudging `scrollTop`. The old loop added 600px per poll
		// until the line existed, and under load it broke two ways: it could not reach the last slide inside its 10 s
		// bound, so the slide went down as a skip (7 runs in 8 at 6 workers with 4 busy-loops on 4 cores), or it built the line just
		// before a pull-back (below) virtualized it away, so the click timed out on a detached line behind `.cm-gap`.
		// `EditorView.scrollIntoView` centers the line in one step and re-anchors it through CodeMirror's own measure,
		// so the click needs no scroll of its own. An effect with no `selection` moves no caret, so the preview stays
		// parked on slide 0 (Editor.tsx reports to the hub only on `selectionSet` or a doc change).
		// FIRST, TAKE THE VIEW AS AN AUTHOR WOULD. The rail pick that parked the editor on slide 0 starts a framing
		// (Editor.tsx `frameSlide`) that, for a few layouts and up to 3 s, scrolls the caret back into view whenever it
		// leaves it; only a wheel, a tap, a pointer press or a key in the editor ends it. A scroll the page makes is none of
		// those, so the framing yanked it back to slide 0: measured, scrollTop 0 and the target unbuilt after the scroll
		// below, 3 runs in 32 at 6 workers with 4 busy-loops on 4 cores. The same pull-back likely undid the 600px loop this
		// replaced. One real wheel notch over the editor is the author's gesture that hands the view over.
		const scrollerBox = await page.locator('.cm-scroller').first().boundingBox();
		if (!scrollerBox) throw new Error('the editor scroller has no box, so the wheel that ends the framing has nowhere to go');
		await page.mouse.move(scrollerBox.x + scrollerBox.width / 2, scrollerBox.y + scrollerBox.height / 2);
		// `mouse.wheel` resolves before the page has the event, so wait for the event itself: the key below must come
		// after the wheel, or the wheel opens the reader's window again after the key closed it.
		const wheeled = page.evaluate(() => new Promise<void>((done) => document.querySelector('.cm-scroller')?.addEventListener('wheel', () => done(), { once: true, capture: true })));
		await page.mouse.wheel(0, 40);
		await wheeled;
		// THEN HAND THE SCROLL BACK TO THE APP. Since #4302 (ea38a54e2) a scroll the READER makes in an editor moves the
		// preview to the slide at its reading line (lib/reading-follow.ts, decision 2026-12-18-reader-scroll-moves-the-focus).
		// The wheel above is reader input, so the scroll below, inside its INTENT_MS, read as the reader's and sent the
		// preview to slide i before the click: slides 40 and 57 failed "already showed it BEFORE the click" on every run
		// on main. A key that is not a paging key ends the reader's window (`watchReaderScroll`: work in the page after
		// the reader's last input makes the next scroll the app's), so the scroll below builds slide i's line and leaves
		// the preview parked. Dispatched on the body: no caret moves and no editor keymap sees it.
		await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true })));
		const scrolled = await page.evaluate((text) => {
			const el = document.querySelector('[aria-label="Deck source"]');
			// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle (as studio-fixture.ts does).
			const handle = el as any;
			const view = handle?.cmTile?.root?.view ?? handle?.cmView?.rootView?.view;
			if (!view) return false;
			const doc = view.state.doc;
			for (let n = 1; n <= doc.lines; n++) {
				const l = doc.line(n);
				if (l.text.trim().includes(text)) {
					view.dispatch({ effects: view.constructor.scrollIntoView(l.from, { y: 'center' }) });
					return true;
				}
			}
			return false;
		}, target);
		if (!scrolled) {
			wrong.push(`slide ${i}: the editor's document has no line ${JSON.stringify(target.slice(0, 40))}, so it could not be scrolled to`);
			continue;
		}
		// The scroll has landed when the line is rendered wholly inside the scroller's visible box: then `click`
		// has nothing to scroll, and its own stability check waits out any last re-measure.
		try {
			await page.waitForFunction(
				(text) => {
					const scroller = document.querySelector('.cm-scroller');
					const el = scroller && [...scroller.querySelectorAll('.cm-line')].find((l) => (l.textContent ?? '').includes(text));
					if (!scroller || !el) return false;
					const box = scroller.getBoundingClientRect();
					const r = el.getBoundingClientRect();
					return r.height > 0 && r.top >= box.top && r.bottom <= box.bottom;
				},
				target,
				{ polling: 'raf', timeout: 15_000 },
			);
		} catch {
			const at = await page.evaluate((text) => {
				const scrollers = [...document.querySelectorAll('.cm-scroller')];
				const scroller = scrollers[0];
				const el = scroller && [...scroller.querySelectorAll('.cm-line')].find((l) => (l.textContent ?? '').includes(text));
				const box = scroller?.getBoundingClientRect();
				const r = el?.getBoundingClientRect();
				return { scrollers: scrollers.length, scrollTop: scroller?.scrollTop, box: box && [box.top, box.bottom], line: r ? [r.top, r.bottom] : null, top: document.elementFromPoint(box ? box.left + 40 : 0, box ? box.top + 5 : 0)?.textContent?.slice(0, 50) };
			}, target);
			wrong.push(`slide ${i}: the editor's scroll to line ${JSON.stringify(target.slice(0, 40))} did not bring it into view (${JSON.stringify(at)})`);
			continue;
		}
		// The preview is still on slide 0 — assert that, so a failure to park it can never masquerade as
		// a passing click below.
		const before = await previewText();
		if (want && before.includes(want)) {
			wrong.push(`slide ${i}: the preview already showed it BEFORE the click, so this iteration could not test anything`);
			continue;
		}
		await line.click();
		try {
			await expect.poll(previewText, { timeout: 8_000 }).toContain(want);
		} catch {
			wrong.push(
				`clicked into slide ${i} (line ${JSON.stringify(target.slice(0, 40))}): preview showed ${JSON.stringify((await previewText()).slice(0, 90))}, expected ${JSON.stringify(want)}`,
			);
		}
	}
	// SKIPS ARE REPORTED AND FLOORED. "Not all of them skipped" was too weak: under CPU contention the
	// old 10s scroll loop shed indices, and 6 of 7 could skip while the run still went green —
	// measured, at 14x throttle the LAST slide (the one this file singles out as the hard case) dropped
	// out silently. The editor's own scroll replaced that loop, and a line it cannot bring into view is
	// now a failure, not a skip; the floor stays as the guard on the skips that remain. The only index
	// that may skip is a sampled slide with no heading, which cannot be identified in the preview by
	// text; anything beyond that is coverage erosion and says so by name.
	// Derived from the deck, not written down: the floor used to read `[3]`, and when #3095 put a divider
	// before the quote slide every sampled slide gained a heading, so the test failed for covering MORE.
	const legit = indices.filter((i) => !headingOf(authored[i]));
	if (skipped.length) console.log(`[alignment] skipped slides: ${skipped.join(', ')}`);
	expect(skipped, `more slides were skipped than this deck can legitimately skip — coverage eroded rather than failed`).toEqual(legit);
	expect(wrong, `the preview showed a different slide than the one being edited:\n${wrong.join('\n')}`).toEqual([]);
});

import { expect, expectNotice, gotoStudio, readStorage, test } from './studio-fixture';

// The PHONE-NATIVE "Watch demo" tour, `first-look` (@mobile — 390px single-pane project). It is the
// one tour left: the full walkthrough this file drove first became Studio lessons (2026-10-05).
// The desktop demo choreographs a cursor across the side-by-side editor+preview; a
// phone has ONE pane, so this storyboard alternates: tap Edit → type a slide → tap
// Preview → reveal, per slide. The load-bearing risk is that the mobile pane is
// conditionally rendered — the editor UNMOUNTS on Preview and REMOUNTS on the swap
// back — so the real oracle is end-to-end: the three-slide phone deck must land in the
// persisted "My First Deck" IN ORDER, with no slide dropped or duplicated by a
// remount race. If per-slide alternation + typeTail-across-remount works, the source
// is exactly three `_class` slides ending in the radar's last line.
//
// Mechanics (mount/unmount, typing, pane-swap, render) are NOT iOS-specific, so this
// 390px Chromium run is valid verification of them (HARD RULE #23). What it can NOT
// stand in for — real touch, iOS sheet behavior, the nested transform-scaled iframe —
// is owed on a real iPhone and tracked in the decision doc.

test.describe.configure({ timeout: 180_000 });

const STAGE = '.vetrina-stage';
const FIRST_DECK = 'My First Deck';

/** The persisted source of the demo-built "My First Deck" (empty until it's typed). We
 *  read THIS deck's src key specifically (not the first `src-*` key) so the seeded deck
 *  can't masquerade as the result. Autosave debounces ~400ms — read via expect.poll. */
async function firstDeckSource(page: import('@playwright/test').Page): Promise<string> {
	const idxRaw = await readStorage(page, 'feybon-studio-deck-index');
	if (!idxRaw) return '';
	let id = '';
	try {
		const d = (JSON.parse(idxRaw) as { id: string; title?: string }[]).find((x) => x.title === FIRST_DECK);
		id = d?.id ?? '';
	} catch {
		return '';
	}
	if (!id) return '';
	return (await readStorage(page, `feybon-studio-src-${id}`)) ?? '';
}

/** What the running tour has done so far: the text in whichever editor it types into, and the saved deck's length. */
function tourProgress(page: import('@playwright/test').Page): Promise<string> {
	return page.evaluate(() => {
		const ed = document.querySelector('#studio-pane-editor .cm-content, #studio-pane-editor .ProseMirror');
		return `${(ed?.textContent ?? '').length}`;
	}).then(async (typed) => `${typed}|${(await firstDeckSource(page)).length}`);
}

/**
 * Wait until the tour has typed the whole deck AND the Studio has saved it, for as long as the tour keeps going (flaky
 * shape F4, engineering/decisions/2026-11-06-flaky-tests.md). The tour types for about 70 s on an idle machine and the
 * Studio saves only when it pauses between slides (the 400 ms autosave restarts on every keystroke), so the last save
 * lands about 0.4 s after the last keystroke. A fixed 90 s total left a loaded runner a 20 s margin: on webkit-phone,
 * with the integration tier running beside two workers, the tour finished typing and the deadline ran out before its
 * last save (the editor held all three slides, the saved deck two). Each step instead waits for PROGRESS, a keystroke
 * or a save, and fails only when 30 s pass with neither: a tour that stopped, or a save that never lands, still fails.
 */
async function untilTourSaved(page: import('@playwright/test').Page): Promise<void> {
	let seen = '';
	while (!(await firstDeckSource(page)).includes(DECK_END)) {
		const before = seen;
		await expect
			.poll(async () => (seen = await tourProgress(page)), { timeout: 30_000, message: `the tour made no progress for 30 s (typed|saved: ${before}): no keystroke reached the editor and no save landed` })
			.not.toBe(before);
	}
}

/** The slide count in a source string, one class line per slide, in either spelling: the tours write a record
 *  (`<!-- @meta{title} -->`, record note §15), an older deck a `<!-- _class: … -->` comment. */
// A slide record, whichever way it names the layout: `@meta{title}` (FFM §2.3), `layout=` or `class=`.
const slideClasses = (src: string) => (src.match(/<!--\s*(?:_class:|@meta\{)/g) ?? []).length;

/** The last line `first-look` types — the radar's final value. Its arrival means the whole deck,
 *  every slide in full, is in the editor (tour-kit.ts SLIDE.radar). */
const DECK_END = '  - Sentiment `5`';

/** Launch a tour from the persistent phone entry — "Menu" opens the StudioDrawer
 *  (2026-07-26-studio-mobile-eight-cell-bar.md; a bottom Sheet, replacing the old inlined "···"
 *  DropdownMenu). As of the "Two Doors" rebuild the tour cards no longer sit on the drawer's
 *  index: they live one level in, behind the "Show me" DOOR, which pushes a second level into
 *  the SAME sheet. So the phone path to a tour is three taps, and this helper walks all three
 *  — which is also the point of asserting it here: the drawer is the ONLY mobile entry to a
 *  guided tour (`StudioShell.tsx`'s tour menu is gated `!mobile`), and there is no first-run
 *  banner any more (the posture dial replaced it). Defaults to `first-look` (3 slides:
 *  title · big-number · radar). */
async function startMobileDemo(page: import('@playwright/test').Page, tourId = 'first-look'): Promise<void> {
	await page.getByRole('button', { name: 'Menu' }).click();
	await page.getByRole('button', { name: 'Show me' }).click();
	await page.locator(`[data-tour="${tourId}"]`).first().click();
}

test('@mobile the phone demo types the 3-slide deck across pane-swaps and completes', async ({ page }) => {
	await gotoStudio(page);
	await startMobileDemo(page);

	// The stage mounts over the single pane.
	await expect(page.locator(STAGE)).toBeVisible();

	// It alternates Edit⇄Preview, typing each slide; the built "My First Deck" grows to
	// the FULL three-slide phone deck — title → big-number → radar, in order —
	// proving typeTail survived every editor unmount/remount.
	await untilTourSaved(page);
	const src = await firstDeckSource(page);
	expect(slideClasses(src)).toBe(3); // no slide dropped, none duplicated by a remount race
	expect(src.indexOf('@meta{title}')).toBeLessThan(src.indexOf('@meta{big-number}'));
	expect(src.indexOf('@meta{big-number}')).toBeLessThan(src.indexOf('@meta{radar}'));

	// It completes on its own: the stage detaches and the deck is LEFT BEHIND.
	await expect(page.locator(STAGE)).toHaveCount(0, { timeout: 120_000 });
	// The completion notice NAMES NO DECK — the shared `use-studio-demo` notice reads
	// "Demo complete — the deck is yours to edit." A deck is titled by its first heading
	// since #1248, so by the end this one is called whatever the tour typed, not
	// "My First Deck". The desktop sibling (demo.spec.ts) was updated for that and this
	// one was not. FIRST_DECK survives below: the stable creation LABEL in the index is
	// still that, which is what firstDeckSource keys on.
	await expectNotice(page, 'yours to edit');
	// Still a single "My First Deck" (deduped fixture — a re-run never doubles it).
	expect(await firstDeckSource(page)).toContain(DECK_END);
});

test('@mobile under prefers-reduced-motion the demo still TYPES the full deck (legible tier, not a collapse)', async ({ page }) => {
	// The reduced-motion regression this guards: a reduced-motion device used to collapse the
	// whole run to instant placement, so the iPhone demo raced past unwatchably. Vetrina now
	// resolves reduced-motion to the `legible` tier — vestibular motion off, but the typing
	// reveal KEPT. Force the OS preference and prove the run still builds the three-slide deck
	// in order and completes (it neither no-ops nor hangs under reduce). The char-by-char
	// cadence itself is unit-covered (motion.test.ts: system+reduce → still=false); this is the
	// real-surface guard that the end-to-end run survives the preference. (Chromium exercises
	// the media query + flag wiring; iOS Safari specifics remain owed on-device per the doc.)
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await gotoStudio(page);
	await startMobileDemo(page);

	await expect(page.locator(STAGE)).toBeVisible();
	await untilTourSaved(page);
	const src = await firstDeckSource(page);
	expect(slideClasses(src)).toBe(3);
	expect(src.indexOf('@meta{title}')).toBeLessThan(src.indexOf('@meta{big-number}'));
	await expect(page.locator(STAGE)).toHaveCount(0, { timeout: 120_000 });
});

test('@mobile Stop ends it mid-run, and what it typed is kept', async ({ page }) => {
	await gotoStudio(page);
	await startMobileDemo(page);
	await expect(page.locator(STAGE)).toBeVisible();
	// Poll for TYPED text ("Q4 Board Update"), not `_class: title` — the fresh deck's seed template carries a
	// `_class: title` too, so that marker would race the blank-then-type and fire before real content lands.
	await expect.poll(() => firstDeckSource(page), { timeout: 60_000 }).toContain('Q4 Board Update');
	await page.getByRole('button', { name: 'Stop', exact: true }).click();
	await expect(page.locator(STAGE)).toHaveCount(0, { timeout: 15_000 });
	expect(await firstDeckSource(page)).toContain('Q4 Board Update');
	// The launch affordance is back.
	await expect(page.getByRole('button', { name: 'Menu' })).toBeVisible();
});

// ── Does the editor FOLLOW what the demo types? ────────────────────────────────────────────
//
// The phone types through the CONTROLLED `setSource` path — a native insert races the React
// `value` prop and drops characters (the first test above is what pins that) — and a controlled
// replace moves no caret, so CodeMirror has nothing to scroll to. `use-studio-demo`'s
// `followEditor` is the compensation, and until this spec existed nothing checked it.
//
// WHAT THIS DOES AND DOES NOT CLAIM. It is not a reproduction of a broken follow: measured across
// the whole tour, the OLD implementation (`scrollTop = scrollHeight` on a selector-found
// `.cm-scroller`) and the current one (CodeMirror's own `revealTail`) score the SAME worst gap on
// both engines reachable here — 0px on Chromium at 390px, 53px on real WebKit at an iPhone box.
// So this is the coverage that was missing, not a red arm turned green, and the fragility the
// change removes (a guessed scroller, and an extent CodeMirror may not have measured yet) is
// structural rather than something either engine shows us today.
//
// THE ORACLE IS CODEMIRROR'S OWN GEOMETRY, for a reason this file's other cases do not need. The
// question "is the end of the document visible" has two parts we must not answer ourselves: WHICH
// element scrolls (`view.scrollDOM`, not our guess at `.cm-scroller`) and WHERE a document
// position is on screen (`coordsAtPos`, which answers null when the position is not even
// rendered — the strongest form of "not following"). Sampling a scrollTop would not distinguish a
// view that follows from one that scrolled once and clamped short.
//
// AND IT IS MEASURED AGAINST THE *VISIBLE* BOX, WHICH IS NOT THE SCROLLER'S BOX. This is the
// correction that made the case able to fail at all, and the reason the numbers in the decision
// record's table were identical before and after the change that table was measuring. The
// sampler compared the tail to `scrollDOM.getBoundingClientRect().bottom` — "is the tail inside
// the editor" — while the thing being reported was "I cannot see what it is typing". Those come
// apart exactly here: a running tour paints its caption OVER the bottom of the editor, from a
// body-portalled fixed layer at z-index 2147482000 that nothing in the host's layout can see. On
// a phone that caption was `scrim`, a 230px gradient reaching 90% opacity at the bottom edge — and
// `revealTail` was landing the tail flush with that edge. Measured with the old reveal: the tail
// sat 115px inside the gradient on Chromium at 390x844 and 225px inside it on real WebKit at an
// iPhone 15 Pro box, while this sampler scored both 0px. So the visible bottom is the scroller's
// bottom OR the top of the tour's chrome, whichever is higher — `--vt-chrome-bottom`, which
// Vetrina publishes for exactly this (docs/src/lib/vetrina/README.md § "The caption is an
// occluder"). Off a tour the property is absent and this is byte-identical to the old oracle.
//
// IT SAMPLES ONLY WHILE THE DOCUMENT IS GROWING, and that gate is load-bearing rather than
// cautious. An editor showing a document taller than its pane, parked at the top, is the CORRECT
// state when nobody is typing — and the studio fixture seeds a deck of ~1,900 characters, so an
// ungated sampler recorded exactly that as a 2,702px failure before the demo had typed a
// character. "Follow the typing" is a claim about the typing.
//
// SUSTAINED, not instantaneous, exactly as vetrina-geometry.spec.ts argues: an insert is measured
// by CodeMirror after the frame that caused it, so the tail is legitimately a frame or two behind.
// What a missing follow looks like is an offset that never closes.
type TailSample = { off: number; scrollTop: number; overflow: number; rendered: boolean };
type TailReport = { samples: number; edits: number; typed: number; worst: TailSample | null; maxOff: number; maxRun: number; bottomBand: number; topBand: number; vv: number; error?: string };
// SUSTAIN IS THE DISCRIMINATOR, NOT SLACK. What separates an engine's measure lag from a follow
// that is broken is DURATION: the lag is a couple of frames and then the view catches up, while a
// broken follow never closes. Measured on the shipped build, the longest run of frames over budget
// is 0 on BOTH engines — the transients below never reach the budget at all — while a `revealTail`
// mutated to a no-op is over it for the rest of the typing.
//
// It used to be 6, which was enough while the oracle saturated at 0 and the budget never had to
// tolerate a real transient. Once the oracle measured against the VISIBLE box (see above), WebKit's
// legitimate 283px lag became visible, and holding the arm on DEPTH alone would have meant a budget
// between 283 and the 457px a genuinely broken follow produces — 1.14x at best, a coin flip.
// Widening the window instead is what lets the budgets below sit close to the transient and still
// leave the real defect 1.9x / 1.5x clear of them.
const TAIL_SUSTAIN = 20;
// Characters the tour must type into an overflowing editor for the follow to have been measured at all: a fifth of
// what Compose receives (about 250), so it fails only when the editor was never both tall and being typed into.
const TAIL_TYPED_MIN = 50;
const TAIL_TYPING_MS = 500; // a doc that changed this recently is being typed into
// The slack absorbs the frame or two between an insert and the engine's measure of it, and it is
// PER ENGINE because that lag is.
//
// BOTH NUMBERS GREW WHEN THE ORACLE ABOVE CHANGED, and the arithmetic is worth following, because
// it says the growth is the ruler and not a regression. On real WebKit the worst the tail ever
// reaches is the SAME absolute position before and after the fix — y=712 in a 659px window. Against
// the old ruler (the scroller's own bottom, 659) that reads 53px; against the new one (the top of
// the caption, 429) the identical frame reads 283px. One position, two rulers, and only the second
// one is about what a viewer can see. Chromium is the same story with the old reading SATURATED:
// its tail never passed 844, so `max(0, co.bottom - 844)` could only ever print 0, and the same
// frames measure 49px against a visible bottom of 614.
//
// Measured on the shipped build: the worst INSTANTANEOUS gap is 49px on Chromium at 390x844 (three
// runs, identical; 582/583/589 samples) and 283px on real WebKit at an iPhone 15 Pro box (two runs,
// identical; 326/339 samples).
//
// **THE BUDGET HAS TO BE BELOW THE CAPTION, and that is what decides these numbers.** The defect
// this file exists to catch is a tail parked at the scroller's bottom edge — the full 230px `scrim`
// band, under the caption. A budget above 230 cannot see it: the tail sits permanently covered,
// scores under budget, and the arm goes green forever. An earlier revision set WebKit to 300
// precisely so its 283px transient would never cross — a budget LARGER than the defect, which
// would have caught only the mutant that deletes the reveal outright (457px) and passed every
// partial regression: the margin halved, a new style's `occludes` returning null, the publish
// channel broken.
//
// So the budgets sit below the band and TAIL_SUSTAIN does the discriminating. WebKit's 283px
// transient IS above its 120px budget on the frame it happens — deliberately — and the arm holds
// because that transient lasts a couple of frames while a covered tail never closes.
//
// The SETTLED gap on both engines is 0: the tail parks with its bottom edge within a pixel of the
// caption's top (615 against a caption at 614 on Chromium, 429 against 429 on WebKit).
const TAIL_SLACK = { chromium: 60, webkit: 120 };

async function expectTailFollows(page: import('@playwright/test').Page, slack: number, pageScale?: number, bottomBand = 0): Promise<void> {
	const pageErrors: string[] = [];
	page.on('pageerror', (e) => pageErrors.push(String(e)));
	// The caption leaves the bottom edge to an editor this tall, so a caption that stays there is put in its place:
	// whatever the stage publishes, the page reads this band.
	if (bottomBand)
		await page.addInitScript((px) => {
			const set = CSSStyleDeclaration.prototype.setProperty;
			CSSStyleDeclaration.prototype.setProperty = function (name, value, priority) {
				set.call(this, name, name === '--vt-chrome-bottom' ? `${px}px` : value, priority);
			};
		}, bottomBand);

	// Sample from inside the page, continuously: the typing runs for tens of seconds and a
	// retrying matcher would simply wait for a moment the tail happens to be visible.
	await page.addInitScript(
		([sustain, slackPx, typingMs]: [number, number, number]) => {
			const w = window as unknown as { __tail: TailReport };
			const band = (edge: string) => Number.parseFloat(document.documentElement.style.getPropertyValue(`--vt-chrome-${edge}`)) || 0;
			w.__tail = { samples: 0, edits: 0, typed: 0, worst: null, maxOff: 0, maxRun: 0, bottomBand: 0, topBand: 0, vv: 0 };
			let run = 0;
			let lastView: unknown = null;
			let lastLen = -1;
			let lastChange = 0;
			const tick = () => {
				try {
					// biome-ignore lint/suspicious/noExplicitAny: reaching CodeMirror through its DOM handle.
					const view = (document.querySelector('#studio-pane-editor .cm-content') as any)?.cmTile?.root?.view;
					const sc: HTMLElement | undefined = view?.scrollDOM;
					const overflow = sc ? sc.scrollHeight - sc.clientHeight : 0;
					// ARMING, and two things have to be excluded or the case fails on correct behavior.
					// (1) The FIRST observation of a view is not a change: the fixture's seeded ~1,900
					// character deck is sitting there before the demo types anything, and counting its
					// arrival as typing recorded it as a 2,702px failure. (2) A pane swap REMOUNTS the
					// editor, so a fresh view arrives already holding the whole document — also not a
					// change, and where it is scrolled is not the follow's business until the next
					// keystroke. So a view starts un-armed and only its own growth arms it.
					if (view !== lastView) {
						lastView = view;
						lastLen = view ? view.state.doc.length : -1;
						lastChange = 0;
						run = 0;
					} else if (view) {
						const len = view.state.doc.length;
						if (len !== lastLen) {
							// The characters that landed since the last frame, into a document taller than its pane: the work the
							// guard below counts. Counted in characters, not frames: a frame that saw five keystrokes adds five.
							if (overflow > 60) {
								w.__tail.edits++;
								w.__tail.typed += Math.max(0, len - lastLen);
							}
							lastLen = len;
							lastChange = performance.now();
						}
					}
					const typing = lastChange > 0 && performance.now() - lastChange < typingMs;
					// Only meaningful once the document is taller than the pane AND something is
					// actively typing into it.
					if (view && sc && overflow > 60 && typing) {
						const co = view.coordsAtPos(view.state.doc.length);
						const box = sc.getBoundingClientRect();
						// The band the running tour is painting over, in px up from the window's bottom
						// edge. Absent (no tour, or a build without the fix) → 0 → `visibleBottom` is
						// the scroller's own bottom, which is what this used to compare against.
						const chrome = band('bottom');
						// The caption steps to the top edge when it would stand on the editor. Then the line being typed must be
						// below it, as it must be above a caption at the bottom.
						const topBand = band('top');
						w.__tail.bottomBand = Math.max(w.__tail.bottomBand, chrome);
						w.__tail.topBand = Math.max(w.__tail.topBand, topBand);
						// THE SAME FRAME `tourChromeOverlap` NOW WORKS IN. The published band is measured
						// against the LAYOUT viewport, which a software keyboard does not shrink, so the
						// lowest line a viewer can see is the visual viewport's bottom when there is one.
						// Headless has no keyboard, so `vv` equals `innerHeight` here and this arm reads
						// exactly as it did — but if the oracle kept the layout-only formula it would stop
						// being a ruler for the helper the moment either one moved.
						//
						// IT DELIBERATELY DOES NOT CARRY THE HORIZONTAL TEST the helper also gained. This
						// spec drives the phone Studio, whose caption bar spans the editor pane but for 12px
						// a side, so the test would be a no-op here. Leaving it out keeps the
						// oracle STRICTER than the implementation rather than looser, which is the safe
						// direction for a ruler: on a hypothetical narrow-caption project it would demand
						// clearing the helper no longer asks for, and fail loudly, rather than certify a
						// reveal that landed under a caption.
						const vv = window.visualViewport;
						const seen = vv && vv.height > 0 ? Math.min(window.innerHeight, vv.offsetTop + vv.height) : window.innerHeight;
						// How far the VISUAL viewport fell short of the layout one — the divergence a
						// software keyboard produces, and the one the `@vv` arm induces for real with a
						// page-scale factor. 0 whenever the two agree, which is every headless default.
						w.__tail.vv = Math.max(w.__tail.vv, window.innerHeight - seen);
						const visibleBottom = Math.min(box.bottom, window.innerHeight - chrome, seen);
						// How far the END of the document is from being on screen. `coordsAtPos` is null
						// when the tail is not rendered at all, and then the distance from the bottom of
						// the scroll range is the honest measure of how far behind the view is.
						const off = co ? Math.max(0, co.bottom - visibleBottom, Math.max(box.top, topBand) - co.top) : overflow - sc.scrollTop;
						w.__tail.samples++;
						w.__tail.maxOff = Math.max(w.__tail.maxOff, Math.round(off));
						run = off > slackPx ? run + 1 : 0;
						// The longest run seen, sustained or not — the number TAIL_SUSTAIN is set from,
						// and the one that says how much headroom a passing run actually had.
						w.__tail.maxRun = Math.max(w.__tail.maxRun, run);
						if (run >= sustain && (!w.__tail.worst || off > w.__tail.worst.off)) {
							w.__tail.worst = { off: Math.round(off), scrollTop: Math.round(sc.scrollTop), overflow: Math.round(overflow), rendered: !!co };
						}
					} else {
						run = 0;
					}
				} catch (e) {
					w.__tail.error = String(e);
				}
				requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
		},
		// The tuple assertion is load-bearing for the callback's own parameter type: the array
		// literal infers as `number[]`, which Playwright cannot match to a 3-tuple destructure.
		[TAIL_SUSTAIN, slack, TAIL_TYPING_MS] as [number, number, number],
	);

	await gotoStudio(page);
	await startMobileDemo(page);
	await expect(page.locator(STAGE)).toBeVisible();
	// SHRINK THE VISUAL VIEWPORT FOR REAL, on the engine, once the tour is up. A page-scale factor
	// IS pinch-zoom, and pinch-zoom shrinks the VISUAL viewport while leaving the LAYOUT one alone —
	// the same divergence a software keyboard produces, and the one this swimlane is about. It is
	// not a keyboard and nothing here claims it is; what it does is put a REAL `window.visualViewport`
	// disagreeing with `window.innerHeight` in front of the shipped code, instead of the jsdom stub
	// the unit arms use. Measured on this engine: at scale 2 on a 390x844 box, `innerHeight` stays
	// 844 while `visualViewport.height` reads 422.
	//
	// AFTER the demo starts, not before, for two reasons. The zoomed layout overlaps the mobile
	// chrome enough that the start control gets pointer-intercepted (measured: a 15s click timeout).
	// And a keyboard rises mid-session too, so shrinking the viewport into a RUNNING tour is the
	// more faithful shape anyway — it exercises the resize listener, not just the mount path.
	//
	// 1.85 IS DERIVED, and the derivation is the difference between an arm that pins the branch and
	// one that only looks like it does. 1.5 was tried first and the mutant SURVIVED it: the
	// divergence came out 227px, putting the visible bottom at 617 while the caption's own line is
	// 844-230 = 614 — so the caption still bound, by 3px, and `visibleBottom()` never entered the
	// answer. The requested factor is also not the effective one (1.5 measured as ~1.37 here), so it
	// has to be calibrated against what the engine actually reports rather than assumed.
	//
	// Two bounds, both load-bearing, with the phone pane at 741px and `keep` 48 (half-clamp 346):
	//   LOWER — the visible bottom must clear the caption's line by enough that a mutant reading
	//           `innerHeight` lands the tail more than `slack` (60px) low. That needs vvBottom < 555.
	//   UPPER — it must stay inside the half-clamp, or the CORRECT code also fails, on the documented
	//           partial lift rather than on a defect. That needs vvBottom > 440.
	// Target is the middle of [440, 555]; 1.85 lands ~500, where the correct code is 0px off and the
	// mutant is ~114px off — a 114px separation rather than the 3px 1.5 gave.
	if (pageScale) {
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: pageScale });
	}
	await untilTourSaved(page);

	const tail = await page.evaluate(() => (window as unknown as { __tail: TailReport }).__tail);
	// Guard the oracle itself: a sampler that threw, or that never saw an overflowing editor being
	// typed into, reports a clean `null` and is otherwise indistinguishable from a pass.
	expect(pageErrors, `the page threw: ${pageErrors.join(' | ')}`).toEqual([]);
	expect(tail.error, 'the sampler threw inside the page, so it measured nothing').toBeUndefined();
	// Counted in CHARACTERS, the work the tour did into an overflowing editor, and in enough frames to hold one
	// sustained run. Both earlier counts were frames in disguise (HARD RULE #32 shape F1): first 200 frames of typing,
	// then 40 "edits", where an edit was a frame in which the text grew, so keystrokes that landed between two frames
	// counted once. A loaded CI runner painting fewer frames read 32 to 39 edits and failed 9 runs in 20 (studio-e2e
	// dispatch 47608754958) while the tour typed the same text. The tour types about 485 characters into an
	// overflowing source editor and 250 into Compose, on every engine and at any frame rate.
	expect(tail.typed, 'the editor was never both overflowing and being typed into — this proves nothing').toBeGreaterThan(TAIL_TYPED_MIN);
	expect(tail.samples, 'too few frames sampled while typing to hold one sustained run').toBeGreaterThan(TAIL_SUSTAIN);
	// GUARD THE RULER ITSELF. `--vt-chrome-bottom` is what turns this from "is the tail inside the
	// editor" into "is the tail inside the VISIBLE part of it", and it is read with `|| 0` — so a
	// regression that stopped the stage publishing would blind this oracle and restore the defect
	// in one stroke, and the arm would go green. That is the exact shape of failure this whole
	// change is about, so the sampler records whether it ever saw a real band and says so here.
	expect(Math.max(tail.bottomBand, tail.topBand), 'the stage never published where its caption stands, so this measured the OLD blind ruler').toBeGreaterThan(0);
	if (bottomBand) expect(tail.bottomBand, 'the band at the bottom never reached the page').toBe(bottomBand);
	// GUARD THE SECOND RULER THE SAME WAY. With a page scale applied the visual viewport MUST have
	// disagreed with the layout one; if it did not, the engine ignored the override and this arm
	// quietly re-ran the ordinary case under a different name — worse than not running it at all.
	if (pageScale) {
		expect(tail.vv, `the visual viewport never diverged from the layout one (max ${tail.vv}px), so the page-scale override did nothing and this measured the ordinary case`).toBeGreaterThan(150);
	}
	// And the headroom the pass actually had, as an assertion rather than a log line: a legitimate
	// transient is a couple of frames, so a run anywhere near the window is drift worth seeing.
	// THE HEADROOM ASSERTION IS FOR A STEADY-STATE RUN, and the `@vv` arm is deliberately not one:
	// it steps the viewport mid-typing, so the view legitimately spends frames catching up (measured:
	// 13 against the 20-frame window). Holding it to half the window there would be asserting that a
	// correct reveal reacts instantly to a viewport change, which it does not and should not.
	// The SUSTAINED oracle below is untouched and is what actually catches the defect — a mutant
	// reading `innerHeight` sits ~114px low for the rest of the run, not for 13 frames.
	if (!pageScale) {
		expect(tail.maxRun, `the longest run over budget was ${tail.maxRun} frames against a ${TAIL_SUSTAIN}-frame window — the headroom this case relies on is gone`).toBeLessThan(TAIL_SUSTAIN / 2);
	}
	expect(
		tail.worst,
		tail.worst
			? `the tail was ${tail.worst.off}px off screen for ${TAIL_SUSTAIN}+ consecutive frames while typing (scrollTop ${tail.worst.scrollTop} of ${tail.worst.overflow}, tail ${tail.worst.rendered ? 'rendered' : 'NOT rendered'})`
			: '',
	).toBeNull();
	// Printed on a PASS too: the headroom this case actually has, so "it still passes" can be read
	// as a number rather than taken on faith. `vv` is the visual-viewport divergence the run saw —
	// 0 on every ordinary arm, and the whole subject of the `@vv` one.
	console.log(`[tail] ${tail.typed} characters in ${tail.edits} edits and ${tail.samples} samples while typing, worst instantaneous offset ${tail.maxOff}px (slack ${slack}px), longest run over budget ${tail.maxRun} frames (of ${TAIL_SUSTAIN}), caption band ${tail.topBand}px at the top, ${tail.bottomBand}px at the bottom, visual-viewport divergence ${tail.vv}px`);
}

test('@mobile the editor follows the typing — the tail of the deck stays on screen', async ({ page }) => {
	await expectTailFollows(page, TAIL_SLACK.chromium);
});

test('@mobile the editor keeps the line being typed above a caption that stands at the bottom', async ({ page }) => {
	await expectTailFollows(page, TAIL_SLACK.chromium, undefined, 200);
});

// THE SAME DRIVE WITH THE VISUAL VIEWPORT GENUINELY SMALLER THAN THE LAYOUT ONE.
//
// This is the arm that answers the one thing the rest of this swimlane could not. Every number
// behind `visibleBottom()` was, until this existed, measured in jsdom against a stub we wrote
// ourselves — and the first version of that stub was physically impossible (it shrank `height` as
// `offsetTop` grew, holding their sum invariant, which no engine does). A claim about how a browser
// reports its visual viewport cannot rest on our own model of a browser.
//
// A software keyboard is still not reachable here. But a keyboard is not the only thing that
// shrinks the visual viewport and leaves the layout viewport alone — PINCH-ZOOM does exactly that,
// it is what `Emulation.setPageScaleFactor` drives, and `visibleBottom()` cannot tell the two
// apart because it reads `height` and `offsetTop` and never asks why. So this exercises the real
// branch, with numbers Chromium produced, through the shipped `revealTail` → `tourChromeMargin` →
// `tourChromeOverlap` → `visibleBottom` chain inside the real Studio.
//
// What it establishes: the mechanism is right on a real engine. What it does NOT establish: that
// iOS's keyboard produces this geometry, or that this is the reported symptom. Both remain
// UNVERIFIED and are marked so in
// `engineering/decisions/2026-09-14-the-keyboard-is-the-other-occluder.md`.
test('@mobile @vv the editor follows the typing when the VISUAL viewport is smaller than the layout one', async ({ page }) => {
	await expectTailFollows(page, TAIL_SLACK.chromium, 1.85);
});

// THE SAME ON REAL WEBKIT AT AN IPHONE BOX, because the report this came from was an iPhone and
// the thing being asked is "does the editor scroll": which element scrolls, and how soon after an
// insert it is measured, are engine answers. Still not iOS — real touch, Safari's collapsing
// chrome and the visual-viewport offset the software keyboard introduces are not reachable here
// (engineering/decisions/2026-09-14-tour-caption-is-an-occluder.md, "what is not verified").
test('@webkit-phone the editor follows the typing on real WebKit too', async ({ page }) => {
	await expectTailFollows(page, TAIL_SLACK.webkit);
});

// ── And the same question for the OTHER editor ────────────────────────────────────────────────
//
// A tour started in COMPOSE mode types through the same controlled `setSource` path — the
// markdown editor is not mounted in that mode, so `buildTypeOps` never picks the native channel —
// and a controlled replace moves no caret there either. `ComposeHandle.revealTail` is the
// compensation, and this is its real surface: jsdom has no layout, so the unit arms in
// `ComposeView.sync.test.tsx` stub both geometry reads and can only pin the wiring (HARD RULE #23).
//
// THE ORACLE IS DIFFERENT BY NECESSITY. ProseMirror hangs no back-reference to its view off the
// DOM, so there is no `coordsAtPos` to ask from out here. What stands in is the end of the
// rendered document — the last element inside `.ProseMirror` — measured against the visible part
// of `.cs-host`. That is weaker than the CodeMirror oracle (it cannot report "the tail is not
// rendered at all") and it is the strongest one available without a test hook in the React component.
async function expectComposeTailFollows(page: import('@playwright/test').Page, slack: number): Promise<void> {
	const pageErrors: string[] = [];
	page.on('pageerror', (e) => pageErrors.push(String(e)));

	await page.addInitScript(
		([sustain, slackPx, typingMs]: [number, number, number]) => {
			const w = window as unknown as { __tail: TailReport };
			const band = (edge: string) => Number.parseFloat(document.documentElement.style.getPropertyValue(`--vt-chrome-${edge}`)) || 0;
			w.__tail = { samples: 0, edits: 0, typed: 0, worst: null, maxOff: 0, maxRun: 0, bottomBand: 0, topBand: 0, vv: 0 };
			let run = 0;
			let lastLen = -1;
			let lastChange = 0;
			let lastHost: unknown = null;
			let lastPm: unknown = null;
			const tick = () => {
				try {
					const host = document.querySelector('#studio-pane-editor .cs-host') as HTMLElement | null;
					const pm = host?.querySelector('.ProseMirror') as HTMLElement | null;
					const last = pm?.lastElementChild as HTMLElement | null;
					const len = pm ? (pm.textContent ?? '').length : -1;
					// A remount arrives holding the whole document — not a change, same as the
					// CodeMirror sampler above, which keys on the VIEW. So key on the view here too, not
					// only on the host: the ProseMirror view mounts inside a host that is already there,
					// and under load it lands after the sampler has seen the empty host. Counting that
					// arrival (no editor, then the whole 1,252-character welcome deck) as typing measured
					// an untouched 2,338px document at scrollTop 0, about 17 s before the tour typed
					// anything: 8 of 24 loaded runs on main failed that way
					// (followups.d/3087-p4-mobile-load-only-flakes.md).
					if (host !== lastHost || pm !== lastPm) {
						lastHost = host;
						lastPm = pm;
						lastLen = len;
						lastChange = 0;
						run = 0;
					} else if (len !== lastLen) {
						// Characters, not frames, as in the CodeMirror sampler above.
						if (host && host.scrollHeight - host.clientHeight > 60) {
							w.__tail.edits++;
							w.__tail.typed += Math.max(0, len - lastLen);
						}
						lastLen = len;
						lastChange = performance.now();
					}
					const typing = lastChange > 0 && performance.now() - lastChange < typingMs;
					const overflow = host ? host.scrollHeight - host.clientHeight : 0;
					if (host && last && typing && overflow > 60) {
						const box = host.getBoundingClientRect();
						const chrome = band('bottom');
						// The caption steps to the top edge when it would stand on the editor. Then the line being typed must be
						// below it, as it must be above a caption at the bottom.
						const topBand = band('top');
						w.__tail.bottomBand = Math.max(w.__tail.bottomBand, chrome);
						w.__tail.topBand = Math.max(w.__tail.topBand, topBand);
						// Same frame as the editor sampler above — see its note.
						const vv = window.visualViewport;
						const seen = vv && vv.height > 0 ? Math.min(window.innerHeight, vv.offsetTop + vv.height) : window.innerHeight;
						const visibleBottom = Math.min(box.bottom, window.innerHeight - chrome, seen);
						const line = last.getBoundingClientRect();
						const lineHeight = Number.parseFloat(getComputedStyle(last).lineHeight) || 24;
						const off = Math.max(0, line.bottom - visibleBottom, topBand - (line.bottom - lineHeight)); // the whole last line, not only its foot
						w.__tail.samples++;
						w.__tail.maxOff = Math.max(w.__tail.maxOff, Math.round(off));
						run = off > slackPx ? run + 1 : 0;
						w.__tail.maxRun = Math.max(w.__tail.maxRun, run);
						if (run >= sustain && (!w.__tail.worst || off > w.__tail.worst.off)) {
							w.__tail.worst = { off: Math.round(off), scrollTop: Math.round(host.scrollTop), overflow: Math.round(overflow), rendered: true };
						}
					} else {
						run = 0;
					}
				} catch (e) {
					w.__tail.error = String(e);
				}
				requestAnimationFrame(tick);
			};
			requestAnimationFrame(tick);
		},
		[TAIL_SUSTAIN, slack, TAIL_TYPING_MS] as [number, number, number],
	);

	await gotoStudio(page);
	// Switch the phone to the RICH editor before the tour starts. No tour changes `editMode`, so
	// this is the only way into the state — an author who chose Compose and then asked for a tour.
	await page.getByRole('button', { name: 'Compose — rich editor' }).click();
	await expect(page.locator('#studio-pane-editor .cs-host .ProseMirror')).toBeVisible();
	await startMobileDemo(page);
	await expect(page.locator(STAGE)).toBeVisible();
	await untilTourSaved(page);

	const tail = await page.evaluate(() => (window as unknown as { __tail: TailReport }).__tail);
	expect(pageErrors, `the page threw: ${pageErrors.join(' | ')}`).toEqual([]);
	expect(tail.error, 'the sampler threw inside the page, so it measured nothing').toBeUndefined();
	// Edits, not frames: see the editor sampler's guard above.
	expect(tail.typed, 'Compose was never both overflowing and being typed into — this proves nothing').toBeGreaterThan(TAIL_TYPED_MIN);
	expect(tail.samples, 'too few frames sampled while typing to hold one sustained run').toBeGreaterThan(TAIL_SUSTAIN);
	expect(Math.max(tail.bottomBand, tail.topBand), 'the stage never published where its caption stands, so this measured a blind ruler').toBeGreaterThan(0);
	expect(
		tail.worst,
		tail.worst ? `the tail was ${tail.worst.off}px off screen for ${TAIL_SUSTAIN}+ consecutive frames while typing (scrollTop ${tail.worst.scrollTop} of ${tail.worst.overflow})` : '',
	).toBeNull();
	console.log(`[compose-tail] ${tail.typed} characters in ${tail.edits} edits and ${tail.samples} samples while typing, worst instantaneous offset ${tail.maxOff}px (slack ${slack}px), longest run over budget ${tail.maxRun} frames (of ${TAIL_SUSTAIN}), caption band ${tail.topBand}px at the top, ${tail.bottomBand}px at the bottom`);
}

test('@mobile a tour started in COMPOSE mode follows its typing too', async ({ page }) => {
	await expectComposeTailFollows(page, TAIL_SLACK.chromium);
});

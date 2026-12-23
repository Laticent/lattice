import type { Page } from '@playwright/test';
import { countDocuments, documentsMade, rewritesMade } from './preview-documents';
import { chooseGalleryFamily, expect, gotoStudio, openAddSlide, test } from './studio-fixture';

// METAMORPHIC oracles for the add-slide gallery's live-preview window.
//
// WHY METAMORPHIC, and not another ceiling assertion. `gallery-preview-budget.spec.ts`
// asserts the one thing we have an absolute oracle for: the live count peaks below a
// ceiling. That is a THRESHOLD, and a threshold is exactly what cannot be written for the
// question actually in front of us — "is 32 live engine documents the right number on an
// iPhone?" has no oracle here, because the number that kills a tab depends on the device,
// the other tabs, and the OS. Picking a new constant and asserting it writes the answer
// into the test.
//
// A metamorphic relation needs no oracle. It states that two runs which SHOULD agree do
// agree — so it stays true whatever the budget is set to, and it keeps being the gate
// after the budget is re-tuned, after the window is re-shaped, and (if it comes to that)
// after live tiles are replaced by something cheaper. That is the property worth having
// BEFORE touching any of it: a suite that says whether a change BROKE the gallery,
// independent of whether the change made memory better.
//
// ── WHAT AN LRU WINDOW DOES AND DOES NOT PROMISE ────────────────────────────────────
// The first cut of this file got its relations wrong in an instructive way, and the
// correction is worth keeping, because the same mistake is the obvious one to make again.
// It asserted "the same scroll offset holds the same number of live previews, however you
// got there" — and that FAILED, at 7 vs 18 previews at the top of the grid.
//
// It failed because it contradicted the design. A tile may stay mounted after it leaves the
// observer band: what is bounded is RETENTION, not what is on screen, so the mounted set is a
// function of where you have BEEN, not only of where you ARE. A relation that forbids that
// forbids the feature. (What does the retaining has changed twice since — a budget that follows
// the band, then a pool of frames that are re-pointed and never destroyed — and these relations
// survived both, which is the property they were written for.)
//
// What an LRU window DOES promise, and what these relations therefore assert:
//   · the retained set SATURATES — it stops growing, rather than never growing;
//   · the VISIBLE set is path-independent — what you can actually see is a function of the
//     offset alone, whatever route took you there;
//   · state does not survive a close — the gallery stays MOUNTED between opens (its frames are
//     kept, because WebKit never frees a preview document; ui/persistent-surface.tsx), but it
//     is hidden, and a reopen makes no new documents;
//   · a recycled tile comes back correct.
// Measured shape of the current implementation, for whoever reads a failure here: at
// 390x844 the gallery shows 3 tiles and settles at ~13 mounted, at 820x1180 it shows 6 and
// settles at ~12, at 1440x900 it shows 7 and settles at ~17. Retention saturates on the
// FIRST traversal; a later pass may settle LOWER as the band contracts (measured on WebKit
// at 21 then 16), which is why MR-1 is one-sided.
//
// ── SCOPE (HARD RULE #23) ───────────────────────────────────────────────────────────
// These run in Chromium and — tagged `@webkit-phone` below — in real WebKit at the
// iPhone 15 Pro device profile. WebKit on Linux is the same ENGINE as iOS Safari and NOT
// the same memory manager: no jetsam, no per-tab content-process ceiling, no OS memory
// pressure. A green run here is evidence the window BEHAVES correctly. It is NOT evidence
// that a phone survives it, and nothing in this file should be quoted as if it were. The
// device claim is unreachable from this sandbox and is marked UNVERIFIED.

const SCROLLER = 'div.overflow-y-auto.overscroll-contain';

/** Whether the gallery is on screen at all. A closed gallery stays mounted, hidden. */
const galleryShown = (page: Page) =>
	page.evaluate((sel) => {
		const sc = document.querySelector(sel);
		return !!sc && sc.getClientRects().length > 0;
	}, SCROLLER);

/** Live engine preview documents mounted anywhere in the page. */
const liveFrames = (page: Page) => page.evaluate(() => document.querySelectorAll('iframe.live').length);

/** Preview documents MOUNTED in the gallery — in-band plus retained-out-of-band. */
const mounted = (page: Page) =>
	page.evaluate((sel) => {
		const sc = document.querySelectorAll(sel)[0];
		return sc ? sc.querySelectorAll('iframe.live').length : 0;
	}, SCROLLER);

/** Preview documents the user can actually SEE — those intersecting the scroller's own box.
 *  This is the half of the mounted set that is a pure function of the scroll offset, and it
 *  is therefore what the path-independence relations are written against. */
const visible = (page: Page) =>
	page.evaluate((sel) => {
		const sc = document.querySelectorAll(sel)[0] as HTMLElement | undefined;
		if (!sc) return 0;
		const r = sc.getBoundingClientRect();
		let n = 0;
		for (const fr of sc.querySelectorAll('iframe.live')) {
			const b = fr.getBoundingClientRect();
			if (b.bottom > r.top && b.top < r.bottom) n++;
		}
		return n;
	}, SCROLLER);

/**
 * Wait until the preview window has QUIESCED — the mounted count unchanged across several
 * consecutive samples — and return it.
 *
 * Every relation in this file reads a SETTLED state, because the window is asynchronous by
 * construction: the observer's task, the budget sweep and each tile's srcdoc write all land
 * on their own beats. The first cut of this file spent a fixed sleep waiting for that, which
 * is a bet that a loaded box finishes inside a guessed interval — and `check-ownership.js`'s
 * e2e-sleep gate rejected it, correctly: the thing being waited for HAS a signal, and this is
 * it. Polling stability instead is also strictly more robust, since a slow CI box gets more
 * time rather than a flake.
 *
 * Stability, not a target number, deliberately: the count a relation is about is exactly what
 * the test does not know in advance (that is the point of a metamorphic oracle), so the only
 * pollable property is that it has stopped moving.
 */
async function quiesced(page: Page, timeout = 25_000): Promise<number> {
	let last = -1;
	let stable = 0;
	await expect
		.poll(
			async () => {
				const n = await mounted(page);
				stable = n === last ? stable + 1 : 0;
				last = n;
				return stable;
			},
			{ timeout, intervals: [300], message: 'the preview window never stopped changing' },
		)
		.toBeGreaterThanOrEqual(4);
	return last;
}

/** Scroll by a continuous rAF loop — how a human flings a grid, and the only mode that makes
 *  IntersectionObserver coalesce its entries (see gallery-preview-budget.spec.ts's note on
 *  why a stepped scroll cannot see the defect class this guards). */
async function flick(page: Page, down: boolean) {
	await page.evaluate(
		async ([sel, goingDown]) => {
			const el = document.querySelectorAll(sel as string)[0] as HTMLElement;
			if (!el) return;
			await new Promise<void>((done) => {
				const step = () => {
					el.scrollTop += (goingDown ? 1 : -1) * 260;
					const atEnd = goingDown ? el.scrollTop >= el.scrollHeight - el.clientHeight - 1 : el.scrollTop <= 0;
					if (atEnd) done();
					else requestAnimationFrame(step);
				};
				requestAnimationFrame(step);
			});
		},
		[SCROLLER, down] as const,
	);
}

/** Let a few animation frames pass in the page. The thing `stepTo` needs between steps is an
 *  idle OBSERVER TASK, which is a frame-count property rather than a wall-clock one — so this
 *  counts frames instead of guessing milliseconds. */
const dwell = (page: Page, frames = 8) =>
	page.evaluate(
		(n) =>
			new Promise<void>((done) => {
				let i = 0;
				const tick = () => (++i >= n ? done() : requestAnimationFrame(tick));
				requestAnimationFrame(tick);
			}),
		frames,
	);

/** Jump straight to an offset — one assignment, no intermediate frames. */
async function jumpTo(page: Page, top: number) {
	await page.evaluate(
		([sel, y]) => {
			const el = document.querySelectorAll(sel as string)[0] as HTMLElement;
			if (el) el.scrollTop = y as number;
		},
		[SCROLLER, top] as const,
	);
}

/** Walk to an offset in discrete steps, each with an idle window — the mode that gives the
 *  observer a clean task per step, and delivers no coalesced batches at all. */
async function stepTo(page: Page, top: number, stride = 300) {
	for (let y = 0; y <= top; y += stride) {
		await jumpTo(page, y);
		await dwell(page);
	}
	await jumpTo(page, top);
}

/**
 * Tile boxes inside the scroller's viewport that are NOT showing a painted slide — the
 * author-visible symptom, and the only floor worth holding a count against.
 *
 * A count floor like "more than one preview is mounted" is satisfied by a gallery that
 * collapsed to two tiles with five blank boxes on screen, which is the exact shape a
 * retention regression would take. This asks the question that matters instead.
 *
 * NOT zero even when everything is healthy: measured on the built site, a settled gallery
 * carries one unpainted box at 390x844 and at 820x1180 alike. The Blank tile is one such box: it
 * draws no slide by design, and this count includes it. The callers allow for that; they are
 * guarding against a wall of empty cards, not against one. Blank tiles after a REOPEN were a real
 * defect, not this slack (the pass ran mid-slide; preview-pool.tsx): MR-8 holds that at zero,
 * leaving the Blank tile out.
 *
 * ── WHY THE FRAME IS FOUND BY RECT AND NOT BY DESCENT ───────────────────────────────
 * A pooled preview is not a CHILD of the tile it shows. `preview-pool.tsx` holds a small
 * fixed set of frames in one absolutely-positioned layer and MOVES them over whichever
 * tiles are worth rendering — moving an iframe in the DOM reloads it, so the pool
 * repositions rather than reparents. `box.querySelector('iframe.live')`, which this helper
 * used to do, therefore finds nothing on a pooled grid and finds the frame on an un-pooled
 * one (Present's overview, Reshape's variants). Matching by rect is the one question both
 * contracts answer identically — and it is the question the reader actually has: is there a
 * painted slide ON this card.
 *
 * Returns the LABEL too, so the recycle relation can ask "did THIS layout come back
 * painted" without a second, differently-shaped walk. The label comes off the tile's own
 * control (`aria-label="Insert …"`), which survives a recycle because it is the tile's, not
 * the frame's.
 */
const tileReport = (page: Page) =>
	page.evaluate((sel) => {
		const sc = document.querySelectorAll(sel)[0] as HTMLElement | undefined;
		const out: { blank: number; seen: number; painted: Record<string, boolean> } = { blank: 0, seen: 0, painted: {} };
		if (!sc) return out;
		const r = sc.getBoundingClientRect();
		const frames = [...document.querySelectorAll<HTMLIFrameElement>('iframe.live')];
		for (const box of sc.querySelectorAll('.aspect-video')) {
			const b = box.getBoundingClientRect();
			if (b.bottom <= r.top || b.top >= r.bottom || b.height < 4) continue;
			out.seen++;
			// The frame sitting over this box: same top-left to within a pixel or two. A pooled
			// frame is placed at the box's own rect, an un-pooled one IS inside it — both land here.
			const fr = frames.find((f) => {
				const q = f.getBoundingClientRect();
				return q.width > 4 && Math.abs(q.top - b.top) < 3 && Math.abs(q.left - b.left) < 3;
			});
			let painted = false;
			try {
				painted = !!fr?.contentDocument?.querySelector('.lattice, section[data-lattice-slide]');
			} catch {
				painted = false;
			}
			if (!painted) out.blank++;
			const label = box.closest('[aria-label]')?.getAttribute('aria-label') || '';
			if (label) out.painted[label] = painted;
		}
		return out;
	}, SCROLLER);

/** Previews shown by an expanded LOOKS PANEL. The panel is the picker's only `scroll-mt-2`
 *  row (SlidePicker's `LooksPanel`), which is what makes it addressable at all — its look
 *  tiles share the grid tiles' `Insert …` aria-label prefix, so a role query cannot tell the
 *  two apart.
 *
 *  Counted by OVERLAP rather than by descent, for the reason `tileReport` gives: the panel's
 *  previews come from the same pool layer as the grid's and are positioned over the panel,
 *  not parented into it. */
const panelFrames = (page: Page) =>
	page.evaluate(() => {
		const panel = document.querySelector('[class*="scroll-mt-2"]');
		if (!panel) return 0;
		const p = panel.getBoundingClientRect();
		if (p.height < 4) return 0;
		let n = 0;
		for (const f of document.querySelectorAll('iframe.live')) {
			const q = f.getBoundingClientRect();
			if (q.width > 4 && q.top >= p.top - 3 && q.bottom <= p.bottom + 3) n++;
		}
		return n;
	});

const scrollHeight = (page: Page) =>
	page.evaluate((sel) => {
		const el = document.querySelectorAll(sel)[0] as HTMLElement | undefined;
		return el ? el.scrollHeight : 0;
	}, SCROLLER);

/** Wait until the first band has actually mounted previews, so a baseline is a real windowed
 *  set rather than zero. */
async function firstBandPainted(page: Page) {
	await expect.poll(() => mounted(page), { timeout: 30_000, message: 'the gallery never mounted a preview' }).toBeGreaterThan(1);
}

// Tolerance for a count comparison. The in-band set is viewport-derived and the observer is
// asynchronous, so two settled reads of the same logical state can differ by a tile or two
// without anything being wrong. Anything larger is the signal.
const SLACK = 4;

/** State two settled counts agree, with both numbers in the message — a bare comparison tells
 *  you a relation failed and nothing about how badly. */
function agree(a: number, b: number, what: string) {
	expect(Math.abs(a - b), `${what}: ${a} vs ${b} (slack ${SLACK})`).toBeLessThanOrEqual(SLACK);
}

test.describe('add-slide gallery — metamorphic relations over the live-preview window', () => {
	test('@crosswidth MR-1 · retention saturates: the second and third traversals add nothing', async ({ page }, testInfo) => {
		test.setTimeout(150_000);
		await gotoStudio(page);
		await openAddSlide(page, testInfo.project.name === 'mobile');
		await firstBandPainted(page);
		await quiesced(page);

		// One traversal is enough to sweep the whole 69-tile catalog past the band, so a window
		// that retains everything is already at its maximum after pass 1. The relation is about
		// what pass 2 and pass 3 do — nothing.
		const afterPass: number[] = [];
		for (let pass = 0; pass < 3; pass++) {
			await flick(page, true);
			await quiesced(page);
			await flick(page, false);
			await jumpTo(page, 0);
			await quiesced(page);
			afterPass.push(await mounted(page));
		}

		// THE RELATION, and it is ONE-SIDED on purpose. Not "the count returns to what it was" —
		// an LRU window promises no such thing, and the first cut of this file failed for
		// asserting it (see the header). What it promises is that the set stops GROWING.
		//
		// Shrinking is not a violation, it is the bound working: under the budget that preceded the
		// pool, the ceiling followed the in-band set, so a traversal ending contracted it and a later
		// sweep trimmed further. Measured on WebKit at the iPhone 15 Pro profile, passes 1 and 2
		// settled at 21 then 16 — a window doing MORE of its job, which a symmetric comparison called
		// a regression. The pool does not shrink at all, so today only the growth half can trip;
		// the one-sidedness is what let this relation outlive the design it was written against.
		//
		// Growth is the defect this guards (#1463): a window that accumulates instead of
		// recycling rises pass over pass, and no amount of slack hides three passes of it.
		expect(afterPass[1], `mounted previews GREW between traversal 1 and 2: ${afterPass[0]} → ${afterPass[1]}`).toBeLessThanOrEqual(afterPass[0] + SLACK);
		expect(afterPass[2], `mounted previews GREW between traversal 2 and 3: ${afterPass[1]} → ${afterPass[2]}`).toBeLessThanOrEqual(afterPass[1] + SLACK);
		// And the window is still a WINDOW. A set that shrank to nothing satisfies the one-sided
		// growth checks above perfectly, and — since the comment there licenses shrinking as "the
		// budget working" — a genuine bleed would present as exactly the monotone decline they
		// permit. So the floor is the author-visible symptom rather than a count: after three
		// traversals the tiles on screen are painted, not a wall of empty cards.
		const rest = await tileReport(page);
		expect(rest.seen, 'no tile box was on screen, so nothing was checked').toBeGreaterThan(1);
		expect(rest.blank, `${rest.blank} of ${rest.seen} tile boxes on screen are blank after three traversals`).toBeLessThanOrEqual(2);
	});

	test('@crosswidth MR-2 · what you can SEE depends on the offset, never on the route', async ({ page }, testInfo) => {
		test.setTimeout(150_000);
		await gotoStudio(page);
		await openAddSlide(page, testInfo.project.name === 'mobile');
		await firstBandPainted(page);

		const h = await scrollHeight(page);
		expect(h, 'the gallery has no scrollable height, so there is no route to vary').toBeGreaterThan(0);
		const target = Math.floor(h * 0.55);

		const reach = async (how: 'jump' | 'step' | 'flick') => {
			await jumpTo(page, 0);
			await quiesced(page);
			if (how === 'jump') await jumpTo(page, target);
			else if (how === 'step') await stepTo(page, target);
			else {
				await flick(page, true);
				await jumpTo(page, target);
			}
			await quiesced(page);
			return visible(page);
		};

		const byJump = await reach('jump');
		const byStep = await reach('step');
		const byFlick = await reach('flick');
		expect(byJump, 'no preview was visible at 55% depth, so nothing was compared').toBeGreaterThan(0);

		// THE RELATION, and note it is over the VISIBLE set, not the mounted one. Which tiles are
		// RETAINED legitimately depends on the route (a flick passes every tile, a jump passes
		// none), so the mounted count is not path-independent and must not be asserted to be.
		// What the user can see is a pure function of the offset — and this is the relation the
		// coalesced-entry bug violates: a flick delivers `[intersecting, not-intersecting]` as
		// one batch where a stepped scroll never does, so a hook reading the wrong entry lands in
		// a different VISIBLE state depending only on how you got there.
		agree(byJump, byStep, 'visible previews at 55% depth, reached by jump vs by stepped scroll');
		agree(byJump, byFlick, 'visible previews at 55% depth, reached by jump vs by flick');
	});

	// BOTH device tiers, each pinned. The tier decides the pool's ceiling (28 on FULL, 12 on LITE), and an unpinned run
	// takes whichever tier the machine's load measures: under 4-way load the sandbox reads LITE, and only there did the
	// gallery's twelve plain tiles fill the ceiling and push the Mermaid tile out of its frame on every reopen (2 of 24
	// runs red). A pass that depends on load is #32's defect; a pass on one tier says nothing about the other.
	for (const tier of ['full', 'lite'] as const) {
		test(`@crosswidth MR-3 · opening and closing the gallery is idempotent (${tier})`, async ({ page }, testInfo) => {
			test.setTimeout(210_000);
			const compact = testInfo.project.name === 'mobile';
			await countDocuments(page);
			await gotoStudio(page, { query: `?tier=${tier}` });

			const opened: number[] = [];
			const closed: number[] = [];
			const made: number[] = [];
			const rewrites: number[] = [];
			for (let cycle = 0; cycle < 3; cycle++) {
				if (cycle === 0) await openAddSlide(page, compact);
				else await reopen(page, compact);
				await firstBandPainted(page);
				// PRIME THE POOL before the first count, so (c) compares against a pool at its high-water
				// mark. The pool makes a slot for a tile SHAPE (a Mermaid tile, a local layout's CSS)
				// only when one of its 220ms passes runs while that tile is in band, and a flick crosses
				// rows faster than that: which shapes a flick catches depends on where its passes happen
				// to fall. Measured at 1440x900 under 8-way load, 5 runs in 8 failed (c) with 5 to 9
				// documents, and every one was a NEW slot (`createElement('iframe')` and its first
				// `srcdoc`) for a tile the first flick had crossed between passes; no kept frame was
				// rewritten, and all eight runs ended at the same total. A stepped walk rests on every
				// row, so every shape gets its slot before close #1 is counted.
				if (cycle === 0) {
					const bottom = await page.evaluate((sel) => {
						const el = document.querySelectorAll(sel)[0] as HTMLElement | undefined;
						return el ? el.scrollHeight - el.clientHeight : 0;
					}, SCROLLER);
					await stepTo(page, bottom);
					await jumpTo(page, 0);
					await quiesced(page);
				}
				await flick(page, true);
				await quiesced(page);
				opened.push(await mounted(page));

				await page.keyboard.press('Escape');
				await expect.poll(() => galleryShown(page), { timeout: 20_000, message: 'the gallery stayed on screen after close' }).toBe(false);
				await quiesced(page);
				closed.push(await liveFrames(page));
				made.push(await documentsMade(page));
				rewrites.push(await rewritesMade(page));
			}

			// THE RELATION, three times over.
			// (a) Closing leaves NO PER-OPEN RESIDUE. This is the one that matters most to a user,
			//     because they open this gallery once per slide they add — a per-open residue is the
			//     shape that ends a session in a tab discard. It used to read "closing releases every
			//     preview document" (≤ 2 left, the Studio's own preview). The gallery now stays mounted
			//     and KEEPS its frames, hidden, so the next open re-points them: WebKit never frees a
			//     destroyed one. So the relation is stated as what it always guarded — the count after
			//     every close is the same, within SLACK for MR-1's reason (a later traversal can settle a
			//     frame or two higher than the first).
			for (const [i, n] of closed.entries()) {
				expect(n, `close #${i + 1} left ${n} live preview documents against ${closed[0]} after close #1 — a per-open residue`).toBeLessThanOrEqual(closed[0] + SLACK);
				// And an absolute ceiling: the pool's HARD_MAX_SLOTS (28, preview-pool.tsx) plus the
				// Studio's own preview and one spare. A level count at a runaway height is not a pass.
				expect(n, `close #${i + 1} holds ${n} live preview documents, past the pool's hard ceiling`).toBeLessThanOrEqual(30);
			}
			// (c) A reopen MAKES no documents. Element counts cannot see a frame rebuilt in place or a
			//     full `srcdoc` rewrite into a kept one (./preview-documents), and each is a document
			//     WebKit never frees.
			expect(made[2] - made[0], `reopens #2 and #3 made ${made[2] - made[0]} preview documents`).toBeLessThanOrEqual(SLACK);
			// (d) A reopen REWRITES no kept frame, with no slack at all. (c) has to allow a pool that grows on a later traversal;
			//     a frame thrown away and rebuilt in place is never growth. Under LITE (ceiling 12) the twelve plain tiles on
			//     screen took the one Mermaid frame and the Mermaid tile rewrote a plain one, two rewrites on every reopen,
			//     which (c)'s slack hid in most runs (preview-pool.tsx, SHAPE_SPARE).
			expect(rewrites[2] - rewrites[0], `reopens #2 and #3 rewrote ${rewrites[2] - rewrites[0]} kept preview frames`).toBe(0);
			// (b) Opening is the SAME each time. Cycle 3 must look like cycle 1 — a window carrying
			//     state across opens climbs here even when each individual close looks clean.
			agree(opened[0], opened[opened.length - 1], `mounted previews after a full scroll, open #1 vs open #${opened.length}`);
		});
	}

	test('@crosswidth MR-4 · a filter round-trip leaves the gallery where it found it', async ({ page }, testInfo) => {
		test.setTimeout(150_000);
		await gotoStudio(page);
		await openAddSlide(page, testInfo.project.name === 'mobile');
		await firstBandPainted(page);

		// WARM the window before taking a baseline. A just-opened gallery has retained nothing,
		// and every comparison state below has been scrolled — so a cold baseline compares a cold
		// state against a warm one and "fails" on retention working exactly as designed. (That is
		// the mistake this file's first cut made; see the header.) One traversal saturates it.
		await flick(page, true);
		await quiesced(page);
		await flick(page, false);
		await jumpTo(page, 0);
		await quiesced(page);
		const baselineVisible = await visible(page);
		const baselineMounted = await mounted(page);

		const tabs = page.getByRole('tablist', { name: 'Slide categories' }).filter({ visible: true });
		const all = tabs.getByRole('tab', { name: 'All' });

		// Every facet, from the strip or from its More menu: a phone folds these three, and a
		// round-trip that skipped them would hold the relation by testing nothing.
		for (const facet of ['Statement', 'Comparison', 'Progression']) {
			await chooseGalleryFamily(page, facet);
			await quiesced(page);
			await flick(page, true);
			await quiesced(page);
			await all.click();
			await jumpTo(page, 0);
			await quiesced(page);

			// THE RELATION. A facet round-trip is a no-op on what the gallery shows. The result set
			// changes underneath the mounted tiles here, which is where a tile can be unmounted
			// without its budget slot being released — a leak invisible while you stay in one view.
			// Asserted on the visible set for identity and on the mounted set for saturation: the
			// retained tiles may be DIFFERENT ones after the round-trip, but there must not be more.
			agree(baselineVisible, await visible(page), `visible previews at the top of All, before vs after a ${facet} round-trip`);
			const m = await mounted(page);
			expect(m, `a ${facet} round-trip grew the mounted set from ${baselineMounted} to ${m}`).toBeLessThanOrEqual(baselineMounted + SLACK);
		}

		// The same relation across the SEARCH boundary — the other way the result set changes
		// under the grid, and the condition #1463 was originally reported against.
		const search = page.getByPlaceholder(/Search slides|Search \d+ slides/);
		await search.fill('compare options');
		await quiesced(page);
		await flick(page, true);
		await quiesced(page);
		await search.fill('');
		await jumpTo(page, 0);
		await quiesced(page);
		agree(baselineVisible, await visible(page), 'visible previews at the top of All, before vs after a search round-trip');
		const afterSearch = await mounted(page);
		expect(afterSearch, `a search round-trip grew the mounted set from ${baselineMounted} to ${afterSearch}`).toBeLessThanOrEqual(baselineMounted + SLACK);
	});

	test('@crosswidth MR-5 · a recycled tile renders what it rendered the first time', async ({ page }, testInfo) => {
		test.setTimeout(150_000);
		await gotoStudio(page);
		await openAddSlide(page, testInfo.project.name === 'mobile');
		await firstBandPainted(page);
		await quiesced(page);

		// What each tile on screen IS and whether it actually painted: the layout's label,
		// taken from the tile's own control (stable across a recycle), mapped to whether a
		// rendered slide is showing on it — the thing a recycle could silently lose.
		//
		// A MAP, not a list, and that distinction is the whole correctness of this test. A list
		// compared with `toEqual` also asserts how MANY tiles are mounted, which is retention —
		// a different property, owned by MR-1, and one that legitimately differs between a cold
		// first read and a warm second one. Measured at 390x844: 3 tiles mounted before the
		// traversal and 6 after, the first three identical and painted. That is the window
		// working, and a list comparison called it a regression.
		const painted = async () => (await tileReport(page)).painted;

		const before = await painted();
		const names = Object.keys(before);
		expect(names.length, 'no gallery tile was readable, so nothing was compared').toBeGreaterThan(1);
		expect(
			names.filter((k) => before[k]).length,
			`only ${names.filter((k) => before[k]).length} of ${names.length} first-band tiles painted a slide`,
		).toBeGreaterThan(1);

		// Drive the first band far enough out of the window that the budget reclaims it, then come back.
		await flick(page, true);
		await quiesced(page);
		await flick(page, false);
		await jumpTo(page, 0);
		await quiesced(page);
		const after = await painted();

		// THE RELATION, and the one that makes the other five mean anything. Every count relation
		// above is satisfied perfectly by a window that mounts NOTHING; this one requires each tile
		// that was painted before the round-trip to be mounted and painted after it — same
		// layout, still rendering a slide, not a blank frame the counts would happily certify.
		const lost = names.filter((k) => before[k] && after[k] !== true);
		expect(lost, `these tiles were painted before a recycle round-trip and are blank or gone after it: ${lost.join(' · ')}`).toEqual([]);
	});

	test('@crosswidth MR-6 · a looks panel gives its previews back when it closes', async ({ page }, testInfo) => {
		test.setTimeout(150_000);
		await gotoStudio(page);
		await openAddSlide(page, testInfo.project.name === 'mobile');
		await firstBandPainted(page);
		await quiesced(page);

		// Any tile that HAS looks — the toggle's accessible name carries the variant count.
		const toggle = page.getByRole('button', { name: /looks — \d+ variants?/ }).first();
		// The first bands always hold a layout with looks; if none shows its toggle, that is the regression (HARD RULE #33).
		await expect(toggle, 'no layout in the first bands exposes a variant-looks toggle').toBeVisible();
		await toggle.scrollIntoViewIfNeeded();
		await quiesced(page);
		const beforeVisible = await visible(page);
		expect(await panelFrames(page), 'a looks panel was already open before the test opened one').toBe(0);

		await toggle.click();
		await quiesced(page);
		const inPanel = await panelFrames(page);

		await toggle.click();
		await quiesced(page);

		// Expanding really does mount previews — otherwise "collapsing returns to baseline" is
		// trivially true and this test guards nothing. Counted INSIDE the panel rather than as a
		// rise in the visible total, because the panel displaces grid tiles as it opens: measured
		// on the desktop dialog, visible previews went 7 → 5 while the panel itself mounted six.
		// A rise in the total is not what expanding a panel does.
		expect(inPanel, 'expanding the looks panel mounted no previews of its own').toBeGreaterThan(0);
		// THE RELATION. A panel's previews belong to the panel: closing it takes them off screen
		// and puts the grid back the way it was. Asserted on the visible set for the reason MR-2
		// gives — the panel's tiles may legitimately stay RETAINED after it closes, but they must
		// stop being shown, and the grid behind must return to the state the panel interrupted.
		expect(await panelFrames(page), 'the looks panel kept previews on screen after it was collapsed').toBe(0);
		agree(beforeVisible, await visible(page), 'visible previews before expanding a looks panel vs after collapsing it');
	});
	test('MR-7 · crossing the phone breakpoint keeps the gallery and its documents', async ({ page }, testInfo) => {
		// A rotated phone or an iPad in Split View crosses the breakpoint. The gallery's phone sheet
		// and desktop dialog were two React components, so the crossing unmounted one and every frame with
		// it: 14 fresh documents on the next open (measured by the adversarial review). They are one
		// persistent host now, re-dressed at the breakpoint.
		test.skip(testInfo.project.name !== 'desktop', 'drives its own viewport sizes');
		test.setTimeout(150_000);
		await countDocuments(page);
		await gotoStudio(page);
		await openAddSlide(page, false);
		await firstBandPainted(page);
		await quiesced(page);
		await page.keyboard.press('Escape');
		await expect.poll(() => galleryShown(page), { timeout: 20_000 }).toBe(false);
		const before = await documentsMade(page);
		const size = page.viewportSize() ?? { width: 1440, height: 900 };
		// Wait on the gallery's own re-dress, not a clock. The kept box carries the house class of
		// the form it is dressed as: `lx-sheet` for the phone sheet (ui/sheet.tsx), `lx-dialog-motion`
		// for the centered dialog (ui/dialog.tsx). Named classes, not layout utilities: this used to
		// read `top-[50%]`, which #4421 replaced with a visual-viewport transform, so every run read
		// "sheet" (20 of 20 on main). A missing box reads `none`, so neither poll can pass on nothing.
		// The gallery's box, found by its search field (docked on the phone, in the header on the
		// dialog): other persistent surfaces (Share, the phone's layout menu) keep a box of their own.
		const dressedAs = () =>
			page.evaluate(() => {
				const box = [...document.querySelectorAll('[data-slot="persistent-surface-box"]')].find((b) => b.querySelector('input[aria-label="Search slides"]'));
				return box?.classList.contains('lx-sheet') ? 'sheet' : box?.classList.contains('lx-dialog-motion') ? 'dialog' : 'none';
			});
		expect(await dressedAs(), 'the gallery was not dressed as the dialog before the crossing').toBe('dialog');
		await page.setViewportSize({ width: 390, height: 844 });
		await expect.poll(dressedAs, { message: 'the gallery was not re-dressed as the phone sheet' }).toBe('sheet');
		await page.setViewportSize(size);
		await expect.poll(dressedAs, { message: 'the gallery was not re-dressed as the dialog' }).toBe('dialog');
		await reopen(page, false);
		await firstBandPainted(page);
		await quiesced(page);
		const made = (await documentsMade(page)) - before;
		expect(made, `a breakpoint crossing cost ${made} preview documents on the next open`).toBeLessThanOrEqual(SLACK);
	});

	// MR-8: what a reopen SHOWS. Every relation above counts documents; none asked whether the tiles on screen show their
	// slides after a reopen, and at 390x844 on LITE two of them did not. The pass a reopen runs lands while the phone sheet
	// is still sliding up: it measured the lower tiles as off screen and gave their frames to tiles nobody could see, and
	// no pass ran once the sheet stopped. The fix runs a pass when an animation or transition on the surface ends
	// (preview-pool.tsx). MR-3 could not see it: it flicks to the bottom before each close, and those tiles still hold
	// frames when it reopens. This one opens and closes at the top, which is where a person adds a slide. Both tiers,
	// each pinned (the ceiling decides how many frames there are to give away). The Blank tile draws no slide by design.
	for (const tier of ['full', 'lite'] as const) {
		test(`@crosswidth MR-8 · every tile on screen shows its slide after a reopen (${tier})`, async ({ page }, testInfo) => {
			test.setTimeout(150_000);
			const compact = testInfo.project.name === 'mobile';
			// AS SHIPPED, not through `gotoStudio`: that seeds the Craft posture and the Source pane, a different layout, and the
			// blank tiles were met in the default one, the Studio a new visitor gets.
			await page.goto(`/studio/?tier=${tier}`, { waitUntil: 'domcontentloaded' });
			// The defect needs the reopen's pass to land WHILE the surface still moves; at full speed that is a race the test
			// lost 1 run in 12 with the fix taken out. Playing the page's animations at a fifth of their speed (a slow phone)
			// makes the slide outlast the pass every time, without a sleep (HARD RULE #32). Chromium only: both projects
			// that run this are.
			const cdp = await page.context().newCDPSession(page);
			await cdp.send('Animation.enable');
			await cdp.send('Animation.setPlaybackRate', { playbackRate: 0.2 });
			const unpainted = async () =>
				Object.entries((await tileReport(page)).painted)
					.filter(([label, painted]) => !painted && !label.startsWith('Insert Blank'))
					.map(([label]) => label.split(' — ')[0]);
			for (let open = 0; open < 3; open++) {
				if (open === 0) await openAddSlide(page, compact);
				else await reopen(page, compact);
				await firstBandPainted(page);
				await expect.poll(unpainted, { timeout: 20_000, message: `open #${open + 1}: tiles on screen that show no slide` }).toEqual([]);
				await page.keyboard.press('Escape');
				await expect.poll(() => galleryShown(page), { timeout: 20_000, message: 'the gallery stayed on screen after close' }).toBe(false);
			}
		});
	}
});

/** Reopen the picker from whatever state the Studio was left in after a close, through whichever
 *  "New slide" door is visible (a phone's round door sits in both panes). `compact` changes nothing
 *  now; it is kept so the call sites read the same at every width. */
async function reopen(page: Page, _compact: boolean) {
	await page.getByRole('button', { name: 'New slide', exact: true }).filter({ visible: true }).first().click();
	// The door splits into Before | After (2026-10-27-slide-structure-strip.md §5); After opens the gallery.
	await page.getByRole('button', { name: 'New slide after', exact: true }).filter({ visible: true }).first().click();
	// The gallery is back when its scroller exists; its previews are the caller's business.
	await page.locator(SCROLLER).first().waitFor({ state: 'visible' });
}

// The two relations that exercise the window's asynchronous machinery hardest — retention
// across a traversal, and the open/close cycle a user actually repeats — on the engine a phone
// runs. Deliberately a SUBSET: a WebKit project is expensive here and the other four test the
// same code through the same DOM APIs.
//
// This is NOT a device verification and must not be quoted as one. WebKit-on-Linux has no
// jetsam and no content-process memory ceiling, so it can pass every relation while an iPhone
// still reloads the tab. What it covers is engine-divergent behavior in IntersectionObserver
// delivery and srcdoc teardown, which Chromium cannot stand in for — the reason `webkit-phone`
// exists at all (see playwright.config.ts).
test('@webkit-phone MR-1 + MR-3 hold on the engine a phone actually runs', async ({ page }) => {
	test.setTimeout(210_000);
	await countDocuments(page);
	await gotoStudio(page);
	await openAddSlide(page, true);
	await firstBandPainted(page);
	await quiesced(page);

	const passes: number[] = [];
	for (let pass = 0; pass < 2; pass++) {
		await flick(page, true);
		await quiesced(page);
		await flick(page, false);
		await jumpTo(page, 0);
		await quiesced(page);
		passes.push(await mounted(page));
	}
	// One-sided, for the reason MR-1 gives above — and this is the surface that proved it
	// necessary: the ceiling follows the band, so a settled count may fall between passes.
	expect(passes[1], `WebKit: mounted previews GREW between traversal 1 and 2: ${passes[0]} → ${passes[1]}`).toBeLessThanOrEqual(passes[0] + SLACK);
	const rest = await tileReport(page);
	expect(rest.seen, 'WebKit: no tile box was on screen, so nothing was checked').toBeGreaterThan(1);
	expect(rest.blank, `WebKit: ${rest.blank} of ${rest.seen} tile boxes on screen are blank`).toBeLessThanOrEqual(2);

	await page.keyboard.press('Escape');
	await expect.poll(() => galleryShown(page), { timeout: 20_000, message: 'WebKit: the gallery stayed on screen after close' }).toBe(false);
	await quiesced(page);
	// Closing KEEPS the gallery's documents, hidden, so the next open re-points them — the WebKit
	// fix itself (ui/persistent-surface.tsx). What must hold is that a REOPEN mints none: WebKit
	// never frees a preview document, so any new one on reopen is permanent. One is the pool's
	// high-water mark growing by a frame.
	const madeAtClose = await documentsMade(page);
	await reopen(page, true);
	await firstBandPainted(page);
	await quiesced(page);
	// Reachable by ROLE, not only by sight: on the phone the reopen goes through the drawer, a Radix
	// modal whose `hideOthers` marked the kept gallery aria-hidden (ui/persistent-surface.tsx). A
	// gallery a screen reader cannot find passed every check above.
	await expect(page.getByRole('dialog', { name: 'New slide', exact: true }), 'WebKit: the reopened gallery is hidden from assistive tech').toBeVisible();
	const madeOnReopen = (await documentsMade(page)) - madeAtClose;
	expect(madeOnReopen, `WebKit: reopening the gallery created ${madeOnReopen} preview documents`).toBeLessThanOrEqual(1);
});

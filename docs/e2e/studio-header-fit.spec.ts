import { motionSettled } from './barriers';
import { CHROME, expect, gotoStudio, test } from './studio-fixture';

// The Studio top bar is one non-wrapping flex row in which every control is
// `shrink-0` except the deck switcher. When it runs out of width it does not wrap
// or scroll — the controls at its end simply leave the screen, silently. That is
// #1381 (the ⋯ Menu, a tablet's only route to Library / Reader views / Workspace
// settings, pushed clean off a 700px viewport) and it is the standing failure mode
// of every future addition to this row.
//
// Two guards existed for it and NEITHER can block a merge on its own:
//   • `check:overflow` measures the real geometry, but its CI step is
//     `continue-on-error` — it can go red without failing anything.
//   • the `StudioShell.test.tsx` cover runs in jsdom, which has NO LAYOUT. It can
//     assert what renders; it cannot assert that what renders FITS.
// So the fit itself was held by desk arithmetic, and #1401 then had to re-derive it
// from scratch. This spec is the missing MEASURED oracle: a real browser, the real
// built site, the eight widths the header claims to support, on the per-PR `@smoke`
// subset. It does not block a merge either — `studio-smoke` is deliberately advisory
// until a nightly green streak promotes it (#800, and the experience-gating framework
// in 2026-06-28-experience-gating-playwright.md §3) — but it turns "someone should
// re-measure" into a run that reports on every PR touching the docs.
//
// It asserts four things at once, because they are one contract:
//   1. the header fits inside itself (`scrollWidth <= clientWidth`);
//   2. the ⋯ Menu — the control the overflow eats first — is fully on-screen;
//   3. Read / Write / Craft render as WORDS at every width the dial appears at
//      (#1401: below 1100 the words were not merely hidden but unreachable on a
//      touch tablet, where the tooltip carrying them never fires);
//   4. the deck pill's own content fits inside the deck pill (#1417) — the one
//      failure the first three are all structurally blind to, see `readPill`.
// Plus the invariant #1371 shipped: the tail controls hold their x across the three
// dial stops, so stepping the dial never slides the row under your finger.

// 1280 is in this list because it is where the row broke and nothing saw it. `XL` was
// declared below as a threshold the assertions reason ABOUT, while the viewport list
// stepped 1100 → 1440 straight over it — so the one width where Tailwind's `xl` turns on
// the ⌘K label AND the Craft row is at its tightest was never actually rendered. A
// breakpoint this file already names is a width it should visit.
const WIDTHS = [700, 720, 760, 820, 1024, 1099, 1100, 1280, 1440];
const DESKTOP = 1100; // the app's own boundary (use-breakpoint.ts), not Tailwind's `lg`
const XL = 1280; // Tailwind's `xl` — where the deck pill grows its slide-count meta
const TOLERANCE = 2; // sub-pixel rounding, same as check:overflow
const X_DRIFT = 1; // sub-pixel only: #1371's defect was a 70px jump, not a rounded pixel
// Every geometry read waits for the row to STOP MOVING first. Stepping the dial at ≥1100
// used to swap a slim header for the full one, and the deck pill then reflowed for
// ~100ms (250px → 240px), dragging Present from 630 to 616 as it went. There is one
// header now, so that particular reflow is gone — but the settle stays: a read taken
// the instant React commits the button is a read of a row mid-flight: it reported
// 616 / 616 / 631 locally and 616 / 616 / 617 on CI — the SAME defect, sized by how
// busy the machine is. A tolerance cannot fix that; it only picks which machines
// flake. Waiting for two consecutive identical reads can, and it makes the assertions
// mean what they say: the SETTLED row fits, and the SETTLED cluster does not move.
//
// SETTLE is a signal, not a sample (HARD RULE #32): the row has stopped moving when its layout has settled and every
// finite animation and transition in the header has finished (`motionSettled`). This replaces reading every 100 ms
// until two consecutive reads agreed, which sampled quiet rather than waiting for the reflow to end.
// The row must not merely FIT at its floor — it must fit with room left. `scrollWidth <=
// clientWidth` cannot fail until the row is ALREADY over; this is the tripwire that goes
// off while there is still margin to lose.
//
// READ THE BASIS BEFORE CHANGING THE NUMBER. Spare is measured as extra content the row
// can absorb before `scrollWidth` exceeds `clientWidth`, and that measurement was re-based
// once already: when the header became `overflow-x: auto`, the same physical row went from
// reporting 35px to 25px, because an `overflow: visible` box omits its end padding from
// `scrollWidth` and a scroll container includes it. The row did not change; the ruler did.
// A number compared against the wrong basis is worse than no number.
//
// **RE-BASED A SECOND TIME (#1417), and this one was not a change of ruler — it was the
// discovery that the ruler had been reading a number that did not exist.** The old
// measurement was 25px. Roughly 20 of those 25 were the deck pill shrinking past the
// intrinsic width of its own `shrink-0` children: capacity the row could only "spend" by
// rendering its own chevron outside the pill's box. Floor the pill honestly and the SAME
// pre-fix row measures **-11px** — it did not fit at 700px at all, and never had. So the
// old 25 was not headroom that this change consumed; it was headroom that was never there.
//
// THAT 19px NUMBER WAS WRONG, and with it the claim that 16 is a meaningful floor. This
// docblock read "**19px** (700px, Craft, fonts loaded), agreeing to the pixel between
// `spareAt` here and an independent puppeteer rig". Re-measured 2026-09-05 with `spareAt`'s
// own algorithm at the same width and stop, on the built site: **246px** — and **252px** on
// a build from before this branch, so the 19 has been wrong for longer than the branch is.
//
// The reason it matters is not the arithmetic. 188 of those 246 are the DECK PILL'S OWN
// shrink range (230px down to its 42px floor), i.e. capacity the row can only "spend" by
// truncating the deck title — the very thing #1417 says is not headroom.
//
// **RE-BASED A THIRD TIME, AND THIS ONE CHANGED THE MEANING (#2072).** `spareAt` now PINS
// the deck pill at its rendered width before searching, so what it returns is what the ROW
// has spare rather than what the TITLE can be made to give up. Measured at 700/Craft on a
// built site, four consecutive runs on one machine: **56px pinned**, **246px unpinned** —
// and the unpinned figure reproduces #2072's to the pixel.
//
// WHAT MADE THE OLD FLOOR INERT WAS THE BASIS, NOT THE NUMBER, and the distinction is worth
// keeping straight because it says what to protect. Against the unpinned basis, adding a
// whole new `icon-sm` control at this width still leaves **202px** of reported spare — so
// no floor in the low tens could ever have moved for it, and this file's ratchet rule ("if
// a change frees width, raise it to match") never once fired. Against the pinned basis the
// same control takes the row from 56px to **12px**, which even 16 would have caught.
//
// SO THE FLOOR IS DERIVED FROM WHAT IT IS FOR: going off *while there is still margin to
// lose*. 48 sits 8px under the measured 56 — it fires once a change has spent an eighth of
// the row's real headroom. 16 would fire only after 44 of those 56px were gone, which is a
// smoke alarm in the next room. The only spread ever observed is 2px (56 here against the
// 58 #2072 measured on other hardware); within one machine it is 0px across four runs, so
// 48 is four times the largest observed cross-machine drift.
//
// That the floor can still fail is not asserted here, it is DEMONSTRATED — see the
// 'floor still fires' arm below, which adds a control and watches this number catch it.
//
// Note the tolerance is thinner than it was (3px, not 9): the fonts are self-hosted woff2
// and this spec waits on `document.fonts.ready`, so cross-runner metric drift should be
// sub-pixel rather than the several px the original 9 was guarding against. If CI ever does
// flake here, the answer is to free width in the row, NOT to lower this number.
//
// What it is NOT: a guarantee about the FALLBACK font. With the webfont blocked the dial
// grows 219px → 240px and spare falls to ~4px — the row still fits (`over` is 0), but no
// floor in this range would hold there. That state is excluded by design: the spec waits
// for `document.fonts.ready`, so this number always describes the same font state. What
// USED to happen in that state — the pill silently absorbing the extra 21px by clipping
// itself — is now caught by `readPill` regardless of font state, since that assertion is
// about the pill against its own content, not against a width budget.
//
// It is a FLOOR, not a target. If a change frees width, raise it to match — the same
// ratchet discipline every budget in `tools/check-ownership.js` carries, so the margin
// cannot erode one PR at a time. Lowering it is how this row regresses.
const MIN_SPARE_AT_FLOOR = 48;

// THE DECK TITLE IS FIXED HERE, NOT READ FROM THE SAMPLE DECK. The deck pill grows with the open
// deck's title (it has no width cap, on purpose), and the spare above is measured with the pill
// pinned at that width, so the floor measures the row's controls only while the title holds still.
// The Studio opens on the Welcome sample deck, whose title is copy that changes: the #3893 rewrite
// lengthened it from 26 to 37 characters and took 21px from this number with no control added.
// The reference is the 26-character title the 56px above was measured with.
const REFERENCE_TITLE = 'Markdown for the boardroom';
async function openWithReferenceTitle(page: import('@playwright/test').Page): Promise<void> {
	await page.addInitScript((title) => {
		localStorage.setItem('lattice-studio-src-welcome', JSON.stringify(`<!-- @meta{title} -->\n\n# ${title}`));
	}, REFERENCE_TITLE);
	await gotoStudio(page);
}

// Step the dial by ARIA NAME, never by text: an icon-only dial has no text, so a
// textContent lookup would match nothing, the click would be a no-op, and every
// control would report "stable" for the emptiest possible reason. `aria-pressed`
// flipping is what proves the step actually happened.
// Names come from CHROME.postureStops, not hardcoded here: the third stop was
// renamed Build → Craft on 2026-08-11, and this list is nightly-only, so a private
// copy is the #780 drift waiting to happen. The visible WORD is the last space-
// separated token before the em dash — the dial renders exactly that.
const STOPS = CHROME.postureStops.map((name) => ({ name, word: name.split(' —')[0] }));

/** The tail controls whose x must not move when the dial steps (#1371). Present and
 *  Share are in both headers; the rest exist per tier, and a missing one is skipped
 *  rather than failed — the comparison is across STOPS at one width, not across widths.
 *  Names come from `CHROME` where the contract already carries them, so a rename is a
 *  one-file fix there (the #780 failure mode) rather than a sweep. 'Present', 'Share'
 *  and the tablet 'Settings' button have no CHROME entry — 'Slide settings' is a
 *  different control — so they stay literal here. */
// The row's trailing run. `Settings` used to be here and is not any more: it was a
// tablet-only inline button, and the 2026-08-18 width ladder moved it into the overflow
// menu at every width along with Coach and Chat. `searchOverflow` closes the run at every
// width from 700 up — it is the row's permanent right edge. Send feedback left the row for the ☰ menu
// on 2026-12-12 (studio-settings-ia.md §4), with the theme, light/dark and tours controls.
const TAIL = ['Present', 'Share', CHROME.searchOverflow];

type HeaderShape = { over: number; menu: { x: number; right: number } | null; x: Record<string, number>; tall: { name: string; h: number }[] };

async function readHeader(page: import('@playwright/test').Page, tail: string[], menuName: string): Promise<HeaderShape> {
	return page.evaluate(([names, menuLabel]) => {
		const h = document.querySelector('[data-studio-root] header');
		if (!h) throw new Error('no [data-studio-root] header — the selector or the route moved');
		// Rewind the row before reading any rect. The header is a scroll container now
		// (StudioShell's `overflow-x-auto`), so every `getBoundingClientRect().x` is a
		// function of `scrollLeft` — and merely FOCUSING the ⋯ Menu makes the browser
		// scroll it into view. Without this, "the ⋯ Menu is fully on-screen" could be
		// satisfied by the very scrolling that only happens when the row does NOT fit,
		// i.e. the oracle would go green exactly when its defect is present. Measured:
		// at `minimumFontSize: 24` and 700px, `menu.right` reads 745 at `scrollLeft: 0`
		// and 690 after focus scrolls it 55px, with the row 55px over throughout.
		h.scrollLeft = 0;
		const at = (name: string) => {
			const el = [...h.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === name);
			return el ? el.getBoundingClientRect() : null;
		};
		const menu = at(menuLabel);
		const x: Record<string, number> = {};
		for (const n of names) {
			const r = at(n);
			if (r) x[n] = Math.round(r.x);
		}
		// The VERTICAL oracle. Everything else in this file measures the row's WIDTH, so a
		// control that runs out of horizontal room and resolves it by WRAPPING is invisible
		// to all of it: `scrollWidth === clientWidth` the whole time, because the row did
		// fit — the control just got taller than the bar. That is exactly how the ⌘K pill
		// shipped two-line and 56px tall inside a 54px header at 1280 in Craft, in both
		// color modes, with every horizontal guard green. A control taller than the bar it
		// sits in is clipped by definition, so this needs no tolerance past rounding.
		const tall = [...h.querySelectorAll('button')]
			.map((b) => ({
				name: b.getAttribute('aria-label') || (b.textContent || '').trim().slice(0, 40) || '<button>',
				h: Math.round(b.getBoundingClientRect().height),
			}))
			.filter((c) => c.h > h.clientHeight + 1);
		return {
			over: h.scrollWidth - h.clientWidth,
			menu: menu ? { x: Math.round(menu.x), right: Math.round(menu.right) } : null,
			x,
			tall,
		};
	}, [tail, menuName] as const);
}


/**
 * THE WHOLE ROW, in order, with every box — the oracle for "zero shift between the stops".
 *
 * `readHeader` above measures four TAIL controls, because for most of this file's life the
 * three stops genuinely drew different rows at desktop (a slim Read/Write header, a full
 * Craft one) and only the trailing run could be compared. That is what #1414 was: the tail
 * landed back where it started while everything left of it — the rules, the deck control, the
 * appearance box — appeared, vanished or moved on every dial step.
 *
 * There is ONE header now (2026-09-05), so the strongest available assertion is available:
 * the row's whole control set, its ORDER and every box must be byte-identical across Read,
 * Write and Craft at a given width. Anything a stop changes about this band fails here.
 *
 * Separators are included, keyed by their position among the rules. They are not controls —
 * they carry no role and no name — but they are the substance of the complaint this test now
 * guards ("the vertical divider is not consistent between read, write and craft"), and a
 * name-keyed control census is exactly the shape of oracle that cannot see them.
 *
 * KNOWN BLIND SPOT, stated so nobody reads this as a total census: it sees `button`,
 * `a[href]` and separators. A stop-dependent `<span>` is INVISIBLE to it — and that is not
 * hypothetical, it is the exact shape of what the slim header carried (a plain deck title
 * `<span>` plus its slide-count meta). `readPill`'s unconditional `not.toBeNull()` covers
 * that specific element; the CLASS is not covered. Widen the selector before trusting this
 * to catch a text-only difference.
 */
type RowCell = { key: string; x: number; w: number };

async function readRow(page: import('@playwright/test').Page): Promise<RowCell[]> {
	return page.evaluate(() => {
		const h = document.querySelector('[data-studio-root] header');
		if (!h) throw new Error('no [data-studio-root] header — the selector or the route moved');
		// Same rewind as `readHeader`, for the same reason: every x here is a function of
		// `scrollLeft`, and focus can scroll the row.
		h.scrollLeft = 0;
		const cells: RowCell[] = [];
		let rule = 0;
		for (const el of h.querySelectorAll('button, a[href], [data-slot="separator"]')) {
			const r = el.getBoundingClientRect();
			if (r.width < 1 || r.height < 1) continue;
			// `data-slot === 'separator'` EXACTLY, never `hasAttribute('data-slot')`: every shadcn
			// primitive carries the attribute, so the loose test keyed each Button `rule N` and
			// the census then compared six rules and a search pill instead of the row.
			const key = el.getAttribute('data-slot') === 'separator'
				? `rule ${++rule}`
				: el.getAttribute('aria-label') ||
					el.getAttribute('data-demo') ||
					(el.textContent || '').trim().slice(0, 24) ||
					'<unnamed>';
			cells.push({ key, x: Math.round(r.x), w: Math.round(r.width) });
		}
		return cells;
	});
}

type PillShape = { width: number; floor: number; needs: number; spill: number; title: number };

/**
 * The deck pill, measured against ITSELF (#1417).
 *
 * Everything else in this file is downstream of `header.scrollWidth`, and the deck pill is
 * the single element that can never be caught that way: it is the row's designated shock
 * absorber (`min-w-0` + a truncating title, every sibling `shrink-0`), so its whole job is
 * to keep `header.scrollWidth` quiet while it takes the pressure. Left unfloored it shrank
 * BELOW the intrinsic width of its own `shrink-0` children, which then painted outside its
 * border box — a visibly sliced chevron, 20.5px out at 700px in the fallback-font state,
 * with `header.scrollWidth - clientWidth === 0` the whole time.
 *
 * `pill.scrollWidth` does not catch it either, which is why this is a geometric read: an
 * `overflow: visible` box omits its end padding from `scrollWidth`, so 11px of real spill
 * reported as 1px — inside this file's own 2px tolerance. Measured, not assumed.
 *
 * Returns, all in px:
 *   `needs`  the width the pill's non-shrinking content genuinely occupies (paddings +
 *            gaps + every `shrink-0` child), derived LIVE from the rendered box — so it
 *            re-derives itself when the padding, the gap, or the child set changes;
 *   `floor`  the `min-width` the component declares. Asserting `floor >= needs` is what
 *            stops that declared number from rotting the moment someone re-tunes the
 *            padding — the alternative is a magic constant nothing checks;
 *   `spill`  how far the outermost child reaches past the pill's PADDING box. The padding
 *            box, not the border box, so this trips while there is still padding to lose
 *            rather than only once ink is already outside the control;
 *   `title`  the rendered width of the truncating deck title. Not asserted as a floor —
 *            at the 700px tablet stop the row genuinely cannot afford many characters —
 *            but reported, because "the title rendered at 0px" is what this defect looked
 *            like to a human long before anything was measurably outside the box.
 *
 * Returns `null` when the pill is not in the header at all. That used to be a REAL state —
 * desktop Read drew a plain title instead of the switcher — and is now a failure at every
 * width and stop; the caller asserts `not.toBeNull()` unconditionally, so an
 * accidentally-vanished pill fails rather than passing as "nothing to measure".
 */
async function readPill(page: import('@playwright/test').Page): Promise<PillShape | null> {
	return page.evaluate(() => {
		const h = document.querySelector('[data-studio-root] header');
		if (!h) throw new Error('no [data-studio-root] header — the selector or the route moved');
		h.scrollLeft = 0;
		const pill = h.querySelector('[data-demo="deck-switcher"]');
		if (!pill) return null;
		const cs = getComputedStyle(pill);
		const r = pill.getBoundingClientRect();
		const px = (v: string) => Number.parseFloat(v) || 0;
		// `display: none` children are not flex items — no box, no gap, nothing to spill.
		const kids = [...pill.children].filter((el) => getComputedStyle(el).display !== 'none');
		const gap = px(cs.columnGap === 'normal' ? '0' : cs.columnGap);
		const rigid = kids.filter((el) => getComputedStyle(el).flexShrink === '0');
		const needs =
			px(cs.paddingLeft) +
			px(cs.paddingRight) +
			gap * Math.max(0, kids.length - 1) +
			rigid.reduce((a, el) => a + el.getBoundingClientRect().width, 0);
		const padLeft = r.left + px(cs.borderLeftWidth) + px(cs.paddingLeft);
		const padRight = r.right - px(cs.borderRightWidth) - px(cs.paddingRight);
		const spill = Math.max(0, ...kids.map((el) => Math.max(padLeft - el.getBoundingClientRect().left, el.getBoundingClientRect().right - padRight)));
		const titleEl = pill.querySelector('.truncate');
		return {
			// clientWidth = the padding box, which is exactly what `needs` is expressed in.
			width: pill.clientWidth,
			floor: px(cs.minWidth),
			needs: Math.round(needs * 10) / 10,
			spill: Math.round(spill * 10) / 10,
			title: titleEl ? Math.round(titleEl.getBoundingClientRect().width) : -1,
		};
	});
}

/** `readHeader`, read once the row has stopped moving — see the note above SETTLE. */
async function readHeaderSettled(page: import('@playwright/test').Page, tail: string[], menuName: string): Promise<HeaderShape> {
	await motionSettled(page, 'header');
	return readHeader(page, tail, menuName);
}

/**
 * How much MORE could this row carry before it clips? Binary-searches the width of a
 * rigid probe appended to the header, then removes it.
 *
 * The probe must carry INK. An empty `<div>` of any width does not grow a flex row's
 * `scrollWidth` in Chrome, so an empty probe reports infinite headroom — measured, and
 * it is exactly the kind of silently-passing measurement this file exists to prevent.
 *
 * THE DECK PILL IS PINNED WHILE MEASURING, and that is the difference between a number
 * and a number that means something (#2072). The pill renders ~230px wide at 700 and
 * floors at `min-w-[42px]`, so an unpinned search spends that 188px of shrink range
 * before `scrollWidth` moves at all — and it can only spend it by truncating the deck
 * title, which #1417 established is precisely NOT headroom:
 *
 *   > the pill is the element engineered to keep the header's `scrollWidth` quiet while
 *   > it absorbs the pressure, so it is the one element that can break silently.
 *
 * Measured at 700/Craft on a built site, four consecutive runs: **56px pinned**, **246px
 * unpinned**. The unpinned figure reproduces #2072's to the pixel.
 *
 * Pass `{ pinPill: false }` to measure the old way. Nothing asserts on that number; it
 * exists so the two bases can be printed side by side the next time this one is
 * questioned, which on this file's history it will be.
 */
async function spareAt(
	page: import('@playwright/test').Page,
	tolerance: number,
	{ pinPill = true }: { pinPill?: boolean } = {},
): Promise<number> {
	return page.evaluate(([tol, pin]) => {
		const h = document.querySelector('[data-studio-root] header');
		if (!h) throw new Error('no [data-studio-root] header');
		// Freeze the absorber at the width it actually rendered, so the search measures what
		// the ROW has spare rather than what the TITLE can be made to give up.
		const pill = h.querySelector('[data-demo="deck-switcher"]') as HTMLElement | null;
		let unpin: (() => void) | null = null;
		if (pin) {
			// A missing pill is not a reason to fall back to the old basis quietly: the number
			// would silently change meaning, which is exactly the failure #2072 was.
			if (!pill) {
				throw new Error('no [data-demo="deck-switcher"] to pin — the pill moved or was renamed, '
					+ 'and an unpinned measurement is not the same number (see the note above)');
			}
			const w = pill.getBoundingClientRect().width;
			const was = { flex: pill.style.flex, width: pill.style.width, minWidth: pill.style.minWidth, maxWidth: pill.style.maxWidth };
			pill.style.flex = '0 0 auto';
			pill.style.width = `${w}px`;
			pill.style.minWidth = `${w}px`;
			pill.style.maxWidth = `${w}px`;
			unpin = () => {
				pill.style.flex = was.flex;
				pill.style.width = was.width;
				pill.style.minWidth = was.minWidth;
				pill.style.maxWidth = was.maxWidth;
			};
		}
		const probe = document.createElement('span');
		probe.textContent = '·';
		probe.style.cssText = 'flex:0 0 auto;display:inline-block;overflow:hidden;visibility:hidden';
		h.appendChild(probe);
		const fits = (px: number) => {
			probe.style.width = `${px}px`;
			void (h as HTMLElement).offsetWidth; // force layout
			return h.scrollWidth - h.clientWidth <= tol;
		};
		try {
			if (!fits(0)) return -1;
			let lo = 0;
			let hi = 400;
			while (lo < hi) {
				const mid = Math.ceil((lo + hi) / 2);
				if (fits(mid)) lo = mid;
				else hi = mid - 1;
			}
			return lo;
		} finally {
			probe.remove(); // never leave the probe behind — later widths measure the real row
			unpin?.(); // and never leave the pill pinned — every later width would measure a frozen row
		}
	}, [tolerance, pinPill] as [number, boolean]);
}

test('@smoke the Studio header fits — and keeps its words — at every supported width', async ({ page }) => {
	test.slow(); // 8 widths x 3 dial stops in one page: headroom, not an expectation
	await openWithReferenceTitle(page);
	// Measure in ONE font state. `docs/src/styles/fonts.css` ships `font-display: optional`,
	// so a load has exactly one font state rather than two — the browser applies Outfit only
	// if it lands inside its ~100ms block period, and otherwise keeps the metric-adjusted
	// fallback for the whole document without ever swapping. Under the old `swap` the page
	// rendered in system-ui first and reflowed when Outfit landed (the raw system fallback was
	// 21px wider on the dial alone, and Outfit landed 7ms after `gotoStudio`'s readiness gate
	// on this machine, so a cold cache or a busy runner put the measurement on the other side
	// of it and every number became a coin-flip between two layouts). `optional` removes that
	// race; the wait stays because the two states still differ across LOADS, and this spec
	// compares numbers within one.
	await page.evaluate(() => document.fonts.ready);
	// EVERY query below is scoped to the Studio header, never to the page. A local
	// `astro dev` run injects its own dev-toolbar buttons — including one named
	// "Menu" — into the accessibility tree, which turns a page-wide role query into
	// a strict-mode failure or, worse, a count assertion that reads 2 and blames the
	// app (responsive.spec.ts carries the same warning for its "Settings" button).
	// Scoping is also just more honest: the claim is about THIS row, not the page.
	const header = page.locator('[data-studio-root] header');

	for (const width of WIDTHS) {
		await page.setViewportSize({ width, height: 900 });
		const compact = width < DESKTOP;
		// Wait on an OBSERVABLE consequence of the re-layout rather than on a sleep, so the
		// measurement can never race it.
		//
		// It used to wait on "the ⋯ Menu exists below 1100 and not at/above it" — a signal
		// that only worked because the row was built in TIERS, which is exactly what the
		// 2026-08-18 pass removed. The overflow menu is now permanent from 700 up: it is the
		// row's right edge at every width, and what sits inside it is decided by width alone.
		// So the settle signal is the SEARCH pill, which is present at every width and whose
		// LABEL appears at `xl` — a width-driven change that still proves the re-render ran.
		await expect(header.getByRole('button', { name: CHROME.searchOverflow, exact: true })).toHaveCount(1);
		await expect(header.getByRole('button', { name: /Search or run/ })).toHaveCount(1);

		const perStop: Record<string, HeaderShape> = {};
		const perRow: Record<string, RowCell[]> = {};
		for (const stop of STOPS) {
			const button = header.getByRole('button', { name: stop.name }).first();
			await button.click();
			// The step really happened — see the note on STOPS above.
			await expect(button, `${stop.word} @ ${width}px should be the lit stop`).toHaveAttribute('aria-pressed', 'true');
			// …and the dial SHOWS the word (#1401). "Shows" is the hard part: every cheap
			// proxy leaks, and enumerating CSS shapes is a losing game — the previous version
			// of this block listed eight of them and still let `clip-path: inset(50%)` through,
			// because that idiom hides a word without touching its box. So the check is mostly
			// GENERAL rather than a list: does the browser actually paint this span, here?
			//   `toHaveText`            reads textContent; blind to all CSS.
			//   `toBeVisible`           catches display/visibility/zero-box only.
			//   box >= 8x6              catches `sr-only` and every 1x1 collapse.
			//   opacity + ink alpha     catches `opacity: 0` and `color: transparent` — parsed
			//                           from ANY color syntax, since this app's tokens resolve
			//                           to `oklch(… / a)` and `color(… / a)`, not just `rgba()`.
			//   `clipPath === 'none'`   catches the modern visually-hidden idiom.
			//   hit test at its center  catches what no property check can: painted off-screen,
			//                           clipped by an ancestor, or covered. If the browser does
			//                           not return this node (or its own subtree/ancestry) at the
			//                           middle of its own box, a human is not reading it there.
			await expect(button, `${stop.word} @ ${width}px should render its word`).toHaveText(new RegExp(stop.word));
			const word = button.getByText(stop.word, { exact: true });
			await expect(word, `${stop.word} @ ${width}px should be VISIBLE, not just present`).toBeVisible();
			const legible = await word.evaluate((el) => {
				const r = el.getBoundingClientRect();
				const cs = getComputedStyle(el);
				// Alpha out of any CSS color: modern syntaxes put it after a slash
				// (`oklch(.5 0 0 / 0)`, `color(srgb 0 0 0 / 0)`), legacy `rgba()` puts it
				// fourth. Percentages count too.
				const alphaOf = (color: string) => {
					const slash = color.match(/\/\s*([0-9.]+%?)\s*\)/);
					if (slash) return slash[1].endsWith('%') ? Number.parseFloat(slash[1]) / 100 : Number(slash[1]);
					const legacy = color.match(/rgba?\(([^)]+)\)/);
					if (legacy) {
						const parts = legacy[1].split(',');
						return parts.length > 3 ? Number(parts[3].trim()) : 1;
					}
					return color === 'transparent' ? 0 : 1;
				};
				// `hit === el` or one of ITS OWN descendants — deliberately not "an ancestor
				// was hit". An ancestor showing through at the label's center is the signature
				// of the label being clipped away, so accepting it would have passed exactly the
				// case this is here to catch (measured: a zero-width `overflow: hidden` wrapper).
				const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
				return {
					width: Math.round(r.width),
					height: Math.round(r.height),
					opacity: Number(cs.opacity),
					inkAlpha: alphaOf(cs.color),
					clipPath: cs.clipPath,
					paintedHere: !!hit && (hit === el || el.contains(hit)),
				};
			});
			expect(legible.width, `${stop.word} @ ${width}px is collapsed or clipped (sr-only and friends land here)`).toBeGreaterThanOrEqual(8);
			expect(legible.height, `${stop.word} @ ${width}px has no height`).toBeGreaterThanOrEqual(6);
			expect(legible.opacity, `${stop.word} @ ${width}px is transparent`).toBeGreaterThan(0.1);
			expect(legible.inkAlpha, `${stop.word} @ ${width}px is painted in a transparent color`).toBeGreaterThan(0.1);
			expect(legible.clipPath, `${stop.word} @ ${width}px is clipped away (the modern visually-hidden idiom)`).toBe('none');
			expect(legible.paintedHere, `${stop.word} @ ${width}px is not painted where its box says it is (off-screen, ancestor-clipped, or covered)`).toBe(true);

			const shape = await readHeaderSettled(page, TAIL, CHROME.searchOverflow);
			expect(shape.over, `header self-overflow at ${width}px on ${stop.word}`).toBeLessThanOrEqual(TOLERANCE);
			expect(
				shape.tall,
				`a header control is taller than the header at ${width}px on ${stop.word} — it wrapped instead of fitting, so it is clipped (${shape.tall.map((c) => `${c.name} ${c.h}px`).join(', ')})`,
			).toEqual([]);

			// #1417 — the pill vs. itself. Read AFTER the row has settled, for the same
			// reason every other geometry read here is: the pill is what reflows on a
			// dial step, so a read taken as React commits is a read of a box mid-flight.
			//
			// THE PILL IS IN THE HEADER AT EVERY WIDTH AND EVERY STOP, Read included. Desktop
			// Read used to draw a plain title instead — deck navigation was a Write-and-up
			// concern there — and this branch carried the `expect(pill).toBeNull()` arm that
			// pinned it. A reader whose saved posture is Read then had no route to their other
			// decks anywhere in the app (owner, 2026-09-05).
			const pill = await readPill(page);
			expect(pill, `the deck switcher should be in the header at ${width}px on ${stop.word}`).not.toBeNull();
			{
				const p = pill as PillShape;
				expect(p.spill, `the deck pill paints ${p.spill}px of its own content outside its padding box at ${width}px on ${stop.word} (title rendered ${p.title}px)`).toBeLessThanOrEqual(TOLERANCE);
				expect(p.width, `the deck pill is ${p.width}px but its own non-shrinking content needs ${p.needs}px at ${width}px on ${stop.word}`).toBeGreaterThanOrEqual(p.needs - TOLERANCE);
				// The declared floor must still cover what the pill actually carries. This is the
				// assertion that catches a padding/gap/child-set change made without re-deriving
				// `min-w-*` in StudioShell — i.e. it keeps the constant from rotting silently.
				//
				// Below `xl` only. At ≥1280 the pill grows a fourth child — the slide-count meta,
				// which the design shows precisely BECAUSE the bar has room (the pill sits ~230px
				// wide against ~300px of spare there), so its floor is structurally unreachable
				// and pinning a `min-width` to it would encode a number that moves with the deck's
				// slide count. What the floor is FOR is the widths where the row is genuinely
				// tight, and those are the ones checked here.
				if (width < XL) {
					expect(p.floor, `the deck pill's declared min-width (${p.floor}px) no longer covers its non-shrinking content (${p.needs}px) at ${width}px — re-derive it in StudioShell's deckSwitcher`).toBeGreaterThanOrEqual(p.needs - TOLERANCE);
				}
			}
			if (compact) {
				expect(shape.menu, `the ⋯ Menu should exist at ${width}px`).not.toBeNull();
				expect(shape.menu?.right ?? Number.POSITIVE_INFINITY, `⋯ Menu right edge at ${width}px on ${stop.word}`).toBeLessThanOrEqual(width);
				expect(shape.menu?.x ?? -1, `⋯ Menu left edge at ${width}px on ${stop.word}`).toBeGreaterThanOrEqual(0);
			}
			perStop[stop.word] = shape;
			perRow[stop.word] = await readRow(page);
		}

		// ZERO SHIFT ACROSS THE DIAL — the whole row, not just its tail (2026-09-05).
		//
		// This used to compare the four TAIL controls only, and the reason was structural:
		// at desktop, Read and Write rendered a SLIM header and Craft a FULL one, so the
		// two rows genuinely carried different control sets and the trailing run was the
		// only thing they had in common. #1371 pinned that run; #1414 logged what it could
		// not pin — the row left of it, which appeared, vanished and slid on every step.
		//
		// One header at every stop makes the strong assertion available, so it is made:
		// same controls, same order, same boxes, rules included. `toEqual` on the whole
		// array rather than a per-name loop, because ORDER is part of the contract and a
		// name-keyed comparison cannot see a reordering.
		//
		// Read from SETTLED geometry (above), so this compares finished layouts rather
		// than boxes mid-reflow.
		// A census that finds nothing agrees with itself trivially. Pin it by NAME rather than
		// by a count: the four controls below are the row's persist list — they are in it at
		// every width this spec samples and at every stop — so a drifted selector or an empty
		// read fails here instead of passing as agreement. A count would have to be re-derived
		// every time the width ladder moves a control into the menu.
		const keys = perRow[STOPS[0].word].map((c) => c.key);
		for (const need of [CHROME.brandHome, CHROME.workspaceLauncher, 'deck-switcher', CHROME.searchOverflow]) {
			expect(keys, `readRow found no ${need} at ${width}px — the selector has drifted and this census is comparing two rows it cannot see`).toContain(need);
		}
		for (const s of STOPS.slice(1)) {
			expect(
				perRow[s.word],
				`the header is not the same row at ${s.word} as at ${STOPS[0].word} (${width}px) — the stops share one <header>, so a control, a rule or a box that differs here is a visible shift on the dial step`,
			).toEqual(perRow[STOPS[0].word]);
		}

		// #1371's original assertion, kept as the narrow one it was: the tail specifically.
		// It is now implied by the whole-row check above, and that is fine — it costs one
		// comparison and it is the one that names the four controls a reviewer cares most
		// about, with the x values in the failure message.
		const shared = TAIL.filter((n) => STOPS.every((s) => perStop[s.word].x[n] !== undefined));
		for (const name of shared) {
			const xs = STOPS.map((s) => perStop[s.word].x[name]);
			const drift = Math.max(...xs) - Math.min(...xs);
			expect(drift, `${name} moved across the dial at ${width}px (x = ${xs.join(' / ')})`).toBeLessThanOrEqual(X_DRIFT);
		}

		// Headroom, at the floor only — see MIN_SPARE_AT_FLOOR above.
		if (width === WIDTHS[0]) {
			const spare = await spareAt(page, TOLERANCE);
			expect(spare, `spare capacity at the ${width}px floor (deck pill pinned — see MIN_SPARE_AT_FLOOR)`)
				.toBeGreaterThanOrEqual(MIN_SPARE_AT_FLOOR);
		}
	}
});

/**
 * THE OPEN STATE OF THE INLINE SEARCH (#1707).
 *
 * Everything above measures the header IDLE, and that blind spot is how the inline search
 * first shipped a burst row: with the field open at 1100 and 1160 in Craft, its min-width
 * floor made the row need 1200px, so `scrollWidth` exceeded `clientWidth` by 100px and
 * 40px. Same shape of blind spot #1687 closed when a width-only oracle missed a VERTICAL
 * burst, same remedy: when a guard misses a state, teach it the state.
 *
 * Why an overflowing row matters MORE in this state: the header's `overflow-x-auto` scroll
 * valve (#1381) is deliberately LIFTED while the field is open, because `overflow-x: auto`
 * computes `overflow-y: auto` and would clip the dropdown into the 54px band. So an
 * overflow here cannot be scrolled back into reach.
 *
 * THE ROW NOW YIELDS ITS WHOLE RIGHT-HAND SIDE while the field is open (owner's call,
 * 2026-08-17), so the tail is not merely on-screen — it is ABSENT, and that is asserted
 * below rather than left implicit. Before the yield, opening the field cost the LEFT: the
 * deck title paid for it, and at tablet (spacer = 0px from 700 through 834) the field could
 * not grow at all.
 *
 * EVERY TIER THAT GETS THE FIELD IS COVERED — desktop AND tablet, down to the 700px floor,
 * because tablet now opens the same inline field. Only the LAUNCHER differs by tier: at
 * desktop the pill is the trigger, at tablet there is no room for one, so ⌘K is the way in.
 * That difference is asserted explicitly, both ways, so a tier silently losing (or gaining)
 * its pill fails here instead of hollowing the test into a no-op.
 */
/**
 * `spareAt`, read once the row has stopped moving — the same settle `readHeaderSettled` uses, and for the same reason. Measured: the row can still be
 * mid-reflow when the Search pill's locator resolves, and a `spareAt` taken there returned
 * **-1** (already over) on a run whose three neighbors all returned 56. A guard that
 * reports "this row does not fit" because it measured too early is worse than no guard.
 */
async function spareAtSettled(page: import('@playwright/test').Page, tolerance: number): Promise<number> {
	await motionSettled(page, 'header');
	return spareAt(page, tolerance);
}

/**
 * THE FLOOR CAN STILL FIRE (#2072).
 *
 * `MIN_SPARE_AT_FLOOR` spent its whole life inert, and the reason was the BASIS rather
 * than the number. Measured against the unpinned `spareAt`, adding a whole new `icon-sm`
 * control at the 700px floor leaves **202px** of reported "spare" — so a 16px floor could
 * not have moved for it, and this file's own ratchet rule ("if a change frees width, raise
 * it to match") never once fired in its lifetime.
 *
 * A guard nobody has watched fail is indistinguishable from a decoration, and the only
 * thing that separates them is making it fail. So this arm ADDS A CONTROL and asserts the
 * floor catches it. Measured with the pill pinned: **56px before, 12px after**, against a
 * 48px floor. One `icon-sm` button plus its gap is 38px, which is the smallest thing
 * anyone actually adds to this row, so it is the right size for the probe.
 *
 * WHY THE PROBE IS INJECTED rather than committed to `StudioShell.tsx`: a permanently
 * shipped extra control would be a permanently burst row, and the point is to prove the
 * guard fires, not to break the app. The injected node carries the same box a real
 * `icon-sm` control carries — `shrink-0`, 30px wide, in an 8px-gap flex row — so the row
 * cannot absorb it by shrinking something else, which is the pressure a real control
 * applies. (Committing one was tried first and broke the Studio shell outright, which is
 * its own argument.)
 *
 * WHAT THIS ARM DOES NOT PROVE, stated because the obvious reading is wrong: it does not
 * pin 48. Mutation-tested — drop the floor back to 16 and this arm still PASSES, because
 * once the basis is pinned a whole control takes the row to 12px and 16 catches that too.
 * What the arm defends is that the guard can fire at all; the VALUE is justified by the
 * paragraph above it (fire while margin remains), and nothing here ratchets it. The two
 * mutations that do kill this arm are the ones worth knowing: measuring the probe with
 * `{ pinPill: false }` (the old basis — 202px of phantom spare, nothing caught), and
 * shrinking PROBE_CONTROL_PX to 8 (not a real control, so the floor rightly ignores it).
 *
 * Deliberately NOT `@smoke`: it drives the same fixture as the arm above and earns its
 * cost nightly, not on every push.
 */
const PROBE_CONTROL_PX = 38; // one icon-sm (30px) + one 8px flex gap

test('the header fit floor still fires — one more control at 700px trips it', async ({ page }) => {
	await openWithReferenceTitle(page);
	await page.evaluate(() => document.fonts.ready);
	await page.setViewportSize({ width: WIDTHS[0], height: 900 });
	await expect(page.locator('[data-studio-root] header').getByRole('button', { name: /Search or run/ })).toHaveCount(1);

	const before = await spareAtSettled(page, TOLERANCE);
	// The guard must be PASSING before the probe, or "it failed after" proves nothing — a row
	// that was already over would fail the assertion below for entirely the wrong reason.
	expect(before, 'the row must clear its own floor before the probe is added').toBeGreaterThanOrEqual(MIN_SPARE_AT_FLOOR);

	const added = await page.evaluate((px) => {
		const h = document.querySelector('[data-studio-root] header');
		if (!h) throw new Error('no [data-studio-root] header');
		const probe = document.createElement('button');
		probe.type = 'button';
		probe.setAttribute('data-fit-probe', '');
		probe.setAttribute('aria-hidden', 'true');
		probe.tabIndex = -1;
		// INK, not an empty box: an empty element does not grow a flex row's scrollWidth in
		// Chrome, which is the silently-passing measurement the spareAt docblock warns about.
		probe.textContent = '\u00b7';
		probe.style.cssText = `flex:0 0 auto;width:${px - 8}px;margin-left:8px;overflow:hidden`;
		h.appendChild(probe);
		void (h as HTMLElement).offsetWidth;
		return probe.getBoundingClientRect().width;
	}, PROBE_CONTROL_PX);
	expect(added, 'the probe must actually occupy its width').toBeGreaterThan(0);

	const after = await spareAtSettled(page, TOLERANCE);
	expect(
		after,
		`adding one ${PROBE_CONTROL_PX}px control at ${WIDTHS[0]}px left ${after}px spare, which the `
			+ `${MIN_SPARE_AT_FLOOR}px floor did NOT catch — the guard is inert again (spare was ${before}px before). `
			+ 'Raising the floor is not the fix; find what the row is absorbing it with.',
	).toBeLessThan(MIN_SPARE_AT_FLOOR);
});

const OPEN_SEARCH_WIDTHS = [700, 768, 834, 1024, 1099, 1100, 1160, 1200, 1280, 1440, 1920];

test('the inline search does not burst the row when it opens, at every tier that has it', async ({ page }) => {
	test.slow(); // 11 widths x up to 3 stops, each with an open/close cycle
	await gotoStudio(page);
	await page.evaluate(() => document.fonts.ready);
	const header = page.locator('[data-studio-root] header');

	for (const width of OPEN_SEARCH_WIDTHS) {
		await page.setViewportSize({ width, height: 900 });
		// Wait on the observable breakpoint consequence, never a sleep.
		await expect(header.getByRole('button', { name: CHROME.searchOverflow, exact: true })).toHaveCount(1);

		for (const stop of STOPS) {
			const button = header.getByRole('button', { name: stop.name }).first();
			await button.click();
			await expect(button, `${stop.word} @ ${width}px should be the lit stop`).toHaveAttribute('aria-pressed', 'true');

			// THE LAUNCHER IS THE PILL AT EVERY WIDTH, and this assertion is the one that
			// would have caught the bug it used to encode. It read: "desktop draws the pill;
			// tablet draws NONE, because its row measures 0px of spare and a 34px pill would
			// come out of the deck title" — and it passed, while a tablet user had no visible
			// way to search at all. Owner, 2026-08-18: *"portrait on tablet hides the search
			// button? your approach is whack."*
			//
			// The premise was the mistake, not the measurement: the row genuinely had no spare
			// width, but the answer is to demote what matters less, not to delete the control
			// that reaches everything. Under the width ladder the pill persists and Coach,
			// Chat, Settings, feedback, theme and tours overflow into the menu instead.
			// Below `xl` it is an icon-only button; from `xl` it grows its label and ⌘K hint.
			const pill = header.getByRole('button', { name: 'Search or run ⌘K, command palette' });
			await expect(
				pill,
				`at ${width}px on ${stop.word} the search pill must be in the row — it persists at EVERY width; things that matter less overflow into the menu instead`,
			).toHaveCount(1);

			await pill.first().click();
			// Wait on the OBSERVABLE consequence of opening, never a sleep.
			await expect(header.getByPlaceholder('Search or run a command…')).toBeVisible();
			await expect(pill).toHaveCount(0);

			const open = await readHeaderSettled(page, TAIL, CHROME.searchOverflow);
			expect(
				open.over,
				`the open search bursts the row at ${width}px on ${stop.word} by ${open.over}px — the scroll valve is lifted while the field is open, so this overflow CANNOT be scrolled and whatever spills is unreachable. Fix the field's sizing in CommandPalette.tsx; do not raise this tolerance.`,
			).toBeLessThanOrEqual(TOLERANCE);

			// THE TAIL YIELDS — but into the overflow menu, not into nothing. This is the
			// contract that lets the field grow without the deck title paying, so it is
			// asserted rather than assumed, and asserting ABSENCE also catches the opposite
			// regression: a tail that renders but off-viewport, which an earlier version of
			// this check allowed.
			//
			// `searchOverflow` is exempt and that exemption is the point. The row used to go
			// completely empty on the right, which the owner reported from a real iPad —
			// *"it looks really odd that it takes up all the space"* — so the hamburger stays
			// as the row's right edge and carries everything that just left. If it ever
			// vanished with the rest, the bar would read as amputated again.
			for (const name of TAIL.filter((n) => n !== CHROME.searchOverflow)) {
				expect(
					open.x[name],
					`${name} is still in the header with the search open at ${width}px on ${stop.word} — the row is supposed to yield its whole right-hand side, and if it no longer does, the width has to come from somewhere else (it used to come out of the deck title)`,
				).toBeUndefined();
			}
			expect(
				open.tall,
				`a header control is taller than the header with the search open at ${width}px on ${stop.word} (${open.tall.map((c) => `${c.name} ${c.h}px`).join(', ')})`,
			).toEqual([]);

			// Close it, so the next stop/width starts from the idle row rather than inheriting
			// an open field — the state leak that would make later widths lie. The tail coming
			// back is the observable consequence of closing at every tier, pill or not.
			await page.keyboard.press('Escape');
			// The pill comes back at EVERY width — `compact ? 0 : 1` was the old tier rule,
			// and it is the same wrong premise as the launcher assertion above.
			await expect(pill).toHaveCount(1);
			await expect(header.getByRole('button', { name: CHROME.searchOverflow, exact: true })).toHaveCount(1);
		}
	}
});

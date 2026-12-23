import type { Page } from '@playwright/test';
import { expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// The Studio's PREVIEW FIDELITY overlay, on the real running surface.
//
// WHY THIS FILE EXISTS. The overlay shipped with zero e2e coverage, and the defect that found
// was an INTERACTION one no unit tier could have caught: pressing the diff button and then
// typing left the panel reading "comparing…" with its only control disabled — permanently,
// recoverable only by toggling the overlay off and on. `run()` guarded both the result and the
// `busy` reset on the same generation token, so a superseded compare never released the flag and
// nothing else did. It survived a full checker pass on the diff, `npm test`, and CI, because
// none of those drive a keystroke into a compare window (HARD RULE #23 — a synthetic harness
// confirms only what it exercises).
//
// The chassis itself — drag, persist, clamp, close — is covered once for all six overlays in
// diagnostics-overlay.spec.ts. This file covers only what is specific to THIS readout: that it
// reports the route truthfully, that it names what differs, and that it cannot get stuck.
//
// SCOPE. Desktop headless Chromium, the shipped bundle. Two things are deliberately NOT here:
//   - Real touch (tap-to-pin a row) — needs a real device; UNVERIFIED from this sandbox.
//   - The stuck-button invariant itself. I tried three ways to force that race from e2e (type
//     mid-compare; the same under CPU throttling; navigate mid-compare on a 180-slide deck) and
//     each one PASSED against the reintroduced bug — instrumenting the button showed it never even
//     reaches "comparing…", because the compare resolves inside a single frame. A guard that cannot
//     fail is worse than none, so it lives where the race is controllable instead:
//     PreviewFidelityOverlay.test.tsx drives the React component with a compare promise it resolves by
//     hand, and IS mutation-checked.

const PANEL = '[data-testid="preview-fidelity-overlay"]';

// A deck whose FIRST slide sets a running `backgroundColor:` the second inherits — the smallest real
// case where the fast route would lose something, so the registry diverts to the whole-deck render and
// the diff has a genuine, nameable difference to report. (It was a running `header:` until the owner
// ruled that `header` and `footer` set their own slide only, audit §11r: a header no longer
// carries, so there is nothing for a lone slide to lose.)
const RUNNING_HEADER_DECK = `---
pagination: true
---

<!-- @meta{background-color=ivory, carry} -->

# Opening

Running background set here.

---

# Second slide

This slide inherits the background from slide one.
`;

// A deck with nothing deck-derived on it — the cheap route, where a position is supplied.
const PLAIN_DECK = `# One

First slide.

---

# Two

Second slide.

---

# Three

Third slide.
`;

/** The panel's diff control, whatever state it is in ("render both ways and diff" / "diff again"). */
function diffButton(page: Page) {
	return page.locator(PANEL).getByRole('button', { name: /render both ways and diff|diff again|comparing/i });
}

/**
 * One readout row, located by its label column. Rows are real buttons (tap to expand).
 *
 * NO `\b` AFTER THE LABEL: `hasText` matches the button's concatenated `textContent`, and the
 * label and value sit in adjacent spans with no whitespace between them — so the row reads
 * `▶becauserunning-global directive`, and a word boundary after `because` never matches.
 */
function row(page: Page, label: string) {
	return page.locator(PANEL).getByRole('button').filter({ hasText: new RegExp(`^\\s*▶?\\s*${label}`) });
}

/**
 * What the panel reads once it describes one deck, and no deck before it: its route, and one row only that deck's report
 * reads. The route alone is not enough. The welcome deck the Studio opens on takes the fast route ("this slide alone"),
 * and the empty document between the select-all's Delete and the insert takes the whole-deck route with no fact.
 */
type Describes = { slide: number; route: string; label: string; value: RegExp };
const RUNNING_HEADER_READS: Describes = { slide: 2, route: 'the whole deck', label: 'because', value: /running-global directive/ };
const PLAIN_READS: Describes = { slide: 3, route: 'this slide alone', label: 'position', value: /\d of 3(?!\d)/ };

async function openWithDeck(page: Page, deck: string, reads: Describes): Promise<void> {
	// Seed the shared pref BEFORE hydration rather than navigating with `?fidelity`: the param
	// path would need its own `page.goto`, and this suite's Studio setup (the Craft posture, which
	// is what puts the editor on screen at all) lives in `gotoStudio`. One init script composes
	// with the fixture's instead of forking it.
	await page.addInitScript(() => {
		try {
			localStorage.setItem('lattice-fidelity-overlay', 'on');
		} catch {
			/* storage unavailable — the overlay stays off and the spec fails loudly below */
		}
	});
	await gotoStudio(page);
	await expect(page.locator(PANEL)).toBeVisible();
	await setEditorContent(page, deck);
	// The readout is published per render, and the render runs after the editor holds the deck. So wait for the report
	// of THIS deck, by what only it reads. Matching either route here passed on the welcome deck's report: under load
	// the test pressed diff against the welcome deck, the typed deck's report then landed, and the panel rightly threw
	// that compare away (a new report starts a new generation), so the diff row it waited for never came (2026-11-30).
	// The caret ends on the deck's last slide, and the report names its slide, so a report for another slide of the
	// same deck does not pass either.
	await expect(page.locator(PANEL)).toContainText(`slide ${reads.slide}`, { ignoreCase: true, timeout: 15_000 });
	await expect(row(page, 'route')).toContainText(reads.route);
	await expect(row(page, reads.label)).toContainText(reads.value);
}

test('preview fidelity: names the slow route and the registry fact that forced it', async ({ page }) => {
	await openWithDeck(page, RUNNING_HEADER_DECK, RUNNING_HEADER_READS);

	// A running-global directive is a deck-derived fact, so the preview must render the WHOLE deck —
	// and the panel must say so, and say why. "the preview got slow" needs an answer an author can act on.
	await expect(page.locator(PANEL)).toContainText('the whole deck');
	await expect(row(page, 'because')).toContainText('running-global directive');

	// Tapping a row reveals its plain-language meaning — the house readout contract.
	await row(page, 'route').click();
	await expect(page.locator(PANEL)).toContainText(/cannot know anything its neighbors decide/i);
});

test('preview fidelity: the diff names WHAT differs instead of quoting markup', async ({ page }) => {
	await openWithDeck(page, RUNNING_HEADER_DECK, RUNNING_HEADER_READS);

	await diffButton(page).click();

	// The inherited running background is exactly what a lone slide loses, so the readout must carry a
	// row named for it — labeled without the engine's `data-` (`background-color`, not `data-background-color`).
	const header = row(page, 'background-color');
	await expect(header).toBeVisible({ timeout: 20_000 });
	await expect(header).toContainText('missing');

	// The verdict is read against the ROUTE: on the whole-deck route the preview is already correct,
	// so a difference means the gate is earning its cost — never "your preview is wrong".
	await expect(page.locator(PANEL)).toContainText('earning its cost');
	await expect(page.locator(PANEL)).not.toContainText('this preview is wrong');
});

test('preview fidelity: the fast route reports the deck position it was handed', async ({ page }) => {
	await openWithDeck(page, PLAIN_DECK, PLAIN_READS);

	// Nothing here depends on other slides, so the cheap render runs — and the caller hands the
	// engine the position, which is what lets a lone slide still print a true page number. The
	// alternative the panel is built to expose is `withheld`, i.e. an honest "1 of 1".
	await expect(page.locator(PANEL)).toContainText('this slide alone');
	await expect(row(page, 'position')).toContainText(/\d+ of 3/);
});

test('preview fidelity: a row opened by hover stays under the pointer', async ({ page }) => {
	await openWithDeck(page, PLAIN_DECK, PLAIN_READS);
	const route = row(page, 'route');
	await expect(route).toHaveAttribute('aria-expanded', 'false');

	// Record, on every frame, where the row is and whether it is open, from before the pointer arrives. The panel
	// rested on the bottom edge and grew UPWARD when a row opened, so the hovered row jumped 201 px, the pointer was
	// left over the row's own explanation, the row closed and dropped back, and a press made while it moved lost its
	// click (flaky shape F10; the "names the slow route" test lost that click 1 in 56 in the two-spec repro under six CPU burners, and 1 in 24 run alone under them, 2026-11-30).
	await route.evaluate((el) => {
		const w = window as unknown as { __rowFrames: { y: number; open: string | null }[] };
		w.__rowFrames = [];
		const tick = () => {
			w.__rowFrames.push({ y: Math.round(el.getBoundingClientRect().y), open: el.getAttribute('aria-expanded') });
			requestAnimationFrame(tick);
		};
		requestAnimationFrame(tick);
	});
	const box = await route.boundingBox();
	if (!box) throw new Error('the route row has no box');
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
	await expect(route).toHaveAttribute('aria-expanded', 'true');
	// Twenty more frames with the pointer at rest: long enough for a close and a reopen to show.
	const at = await page.evaluate(() => (window as unknown as { __rowFrames: unknown[] }).__rowFrames.length);
	await expect.poll(() => page.evaluate(() => (window as unknown as { __rowFrames: unknown[] }).__rowFrames.length)).toBeGreaterThan(at + 20);

	const frames = await page.evaluate(() => (window as unknown as { __rowFrames: { y: number; open: string | null }[] }).__rowFrames);
	expect(new Set(frames.map((f) => f.y)), 'the hovered row moved').toEqual(new Set([frames[0].y]));
	const opens = frames.map((f) => f.open).filter((o, i, a) => i === 0 || o !== a[i - 1]);
	expect(opens, 'the row should open once and stay open under a resting pointer').toEqual(['false', 'true']);

	// And a press on the open row pins it, as the readout contract says.
	await route.click();
	await page.mouse.move(0, 0);
	await expect(route).toHaveAttribute('aria-expanded', 'true');
});

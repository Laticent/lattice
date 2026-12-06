import path from 'node:path';
import { expect, gotoStudio, SHARE_EXPORTS, setEditorContent, test } from './studio-fixture';

/**
 * THE TWO ARTIFACTS A FAILED DIAGRAM USED TO RUIN, ON THE REAL BUTTONS (#2092).
 *
 * `wrapFences` tags every ```mermaid fence `pending` at boot — before it can know whether
 * Mermaid will arrive — and `mermaid.css` hides a tagged fence in every state but `error`.
 * When Mermaid never arrived, nothing un-tagged it, so the author got an EMPTY SLOT where
 * their diagram belonged: in a file they had downloaded, permanently
 * (engineering/decisions/2026-09-05-diagram-fence-flash.md §7).
 *
 * WHY HERE AND NOT IN THE UNIT OR INTEGRATION TIER. The integration tier
 * (test/integration/mermaid/mermaid-unavailable.test.js) drives the runtime and the
 * shipped stylesheet against a document shaped like `buildSrcdoc`'s. It cannot see either
 * artifact this file is about, and both have their own machinery between the runtime and
 * what the author ends up holding:
 *   · the WEBPAGE export bakes the deck through an offscreen capture frame, waits on the
 *     runtime's own state machine, serializes the settled DOM, and then PRUNES the
 *     stylesheet to the selectors the baked markup uses — so a visibility rule that is
 *     correct in the engine can still be pruned out of the downloaded file;
 *   · the desktop PRINT document waits `load` + 450ms and nothing else. No diagram wait at
 *     all. A give-up that fired on the ten-second deadline would be far too late here, and
 *     no amount of unit coverage would say so.
 *
 * Mermaid is 404'd by aborting the request, which is the honest shape of the failure: the
 * document still carries its `<script src>`, the tag still fails, and the runtime learns
 * about it exactly the way it would on a CSP block or an offline machine.
 */

/**
 * TWO OF THE FIVE ARMS ARE `@smoke`, AND THE SPLIT IS DELIBERATE.
 *
 * `ci.yml`'s `studio-smoke` job runs `test:e2e:smoke` on every PR that touches `docs`,
 * `lib`, `themes` or `exemplars`; everything else here runs in the 04:41 nightly, AFTER
 * merge. The two tagged arms are the ones carrying the claim #2147 actually makes — the
 * export's give-up releasing an un-settled fence as source, and a diagram landing between
 * the two waits still baking as a drawing. Neither was re-derivable from a PR before this.
 *
 * The other three stay nightly because they do not exercise what #2147 changed: the 404
 * arms reach `unavailable` through the OLDER `releaseUnrenderableFences` path (no
 * `data-lattice-final`, which is the discriminator), and the fourth is the Mermaid-loads
 * control.
 *
 * MEASURED COST, not estimated — 4-core sandbox, 2 workers, whole `@smoke` tier:
 *
 *   55 tests  278s   baseline
 *   57 tests  291s   with these two        +13s
 *   60 tests  297s   with all five         +19s
 *
 * Those absolute counts are of a tree that no longer exists — #2176 has since added two
 * more `@smoke` arms, so the tier is 57 without these two and 59 with them. The DELTA is
 * what the A/B measures and it is unaffected; the totals are not a number to quote.
 *
 * Far below the 43.7s these two take in isolation, because with two workers they fill
 * idle worker time instead of extending the critical path.
 *
 * ON THE RUNNER, THE OBSERVED SPREAD SWAMPS THE DELTA. Four runs, not a distribution,
 * so this is a spread rather than a measured noise floor — but it is the right shape. The PR-gate run that first carried these tags did 59
 * tests in a 330s test step / 438s job. Two runs WITHOUT them, the same day:
 *
 *   step 241s / job 334s   d05807e3, merge_group, 57 tests
 *   step 299s / job 397s   7eebca0e, a PR, 24 minutes earlier
 *
 * Those two untagged runs differ from each other by 58s on the step alone — more than
 * the whole effect being measured. And the cleanest datum is the same tier twice: the
 * next push ran the IDENTICAL 59-test tier at 264s against the first run's 330s, a 66s
 * swing with the test set held fixed — which rules out a count difference, though not a
 * scheduling artifact, and a scheduling artifact IS the noise. So a single CI run neither confirms nor refutes the
 * +13s above; the controlled sandbox A/B (one machine, one session, three arms
 * back to back) is the measurement that can resolve it, and the CI run's job is to show
 * the arms run and pass on the gate. DO NOT read one green run as a cost measurement.
 *
 * What the CI run does settle: 438s against a 15-minute cap. `studio-smoke` is the
 * thinnest-margin job in `ci.yml` (cap/max 1.1x), so if it ever does need the cap
 * raised, raise it and state the new measured duration — do not delete it.
 *
 * AND WATCH THE TAIL, NOT p90. Both arms below carry `test.setTimeout(240_000)`, on two
 * workers with `--retries=0`. One hung export adds up to ~240s, and `ci.yml`'s recorded
 * worst `studio-smoke` is 829s — 829 + 240 is past the 900s cap, where the job is KILLED
 * and the WHOLE smoke report is lost rather than two arms going red. Advisory, so nothing
 * is blocked; but that is the failure mode to expect, and it does not look like a test
 * failure.
 *
 * It is ADVISORY either way: `studio-smoke` is deliberately absent from the required `ci`
 * gate's `needs`, so a red arm here reports on the PR and does not block the merge.
 * Promotion to blocking is #800.
 */

const SENTINEL = 'UNRENDERABLEFENCESENTINEL';
const F = String.fromCharCode(96, 96, 96);

const DECK = [
	'---', 'theme: indaco', '---', '',
	'# Cover', '',
	'---', '', '<!-- @meta{layout=diagram} -->', '', '## The diagram', '',
	`${F}mermaid`, 'flowchart LR', `  A["${SENTINEL}"] --> B["Second"]`, F, '',
].join('\n');

/**
 * Walk the exported player to the diagram slide, and wait until it is really the live one.
 *
 * The player packs each slide in an `.lp-frame` and lays out only the active one, so a
 * `getBoundingClientRect()` taken on slide 1 reports 0x0 for a fence on slide 2 — a fence
 * that is present, correctly styled and simply not on screen. Measured that way once; it
 * looks exactly like the bug this file is about, which is the reason for the wait rather
 * than a press-and-hope.
 */
async function showDiagramSlide(viewer: import('@playwright/test').Page): Promise<void> {
	await viewer.keyboard.press('ArrowRight');
	await viewer.waitForFunction(() => {
		// The source <pre> while a fence is undrawn, or the baked figure the Webpage export ships
		// once it drew (`div.mermaid-svg`, the CLI's `figure-baked` shape — deck-export.js
		// `bakedPluginFigures`).
		const fig = document.querySelector('pre[data-lattice-hydrate="mermaid"][data-lattice-settle], marp-pre[data-lattice-hydrate="mermaid"][data-lattice-settle], .mermaid-svg[data-lattice-figure="mermaid"]');
		const frame = fig ? fig.closest('.lp-frame') : null;
		// No frames at all (a flat document) is not a failure — nothing is paging anything.
		return frame ? frame.classList.contains('lp-active') : !!fig;
	}, { timeout: 30_000 });
}

/**
 * Cut Mermaid off at the network, for every frame this page opens.
 *
 * The LIBRARY only — the Mermaid plugin's payload, `mermaid.min.js`, which the runtime's plugin
 * host loads from beside `lattice-runtime.js` (lib/plugins/host-browser.mjs). A bare
 * `*mermaid*` also aborted the Studio's own `mermaid-check.ts` (now plugin-checks.ts), which the dev server served
 * as its own request, so on `npm run dev` the Studio never booted and the arm failed before
 * it tested anything.
 */
async function breakMermaid(page: import('@playwright/test').Page): Promise<void> {
	await page.route(/\/mermaid\.min\.js(?:[?#]|$)/, (route) => route.abort());
}


/**
 * Let Mermaid ARRIVE and let the runtime TAG the fence — then make the drawing itself too slow.
 *
 * A different failure from the 404 above, and it took a wrong turn to find. Stalling the mermaid
 * SCRIPT does not reach it: the runtime never loads, so it never tags the fence, and an untagged
 * fence is not hidden by `mermaid.css` at all — it paints its own source already and there is
 * nothing to fix. The defect needs the runtime present and working: it tags the fence on its way
 * to drawing, `mermaid.css` therefore hides the source, and the export's bounded wait expires
 * before the drawing lands. The capture then took a hidden fence and an empty box, and the
 * author downloaded a BLANK REGION where the diagram belonged.
 *
 * So the delay goes on `mermaid.render` itself, installed through the same
 * `Object.defineProperty` hook the runtime's own load path trips. It NEVER RESOLVES, and that
 * is deliberate rather than lazy: the bake's two waits are SEQUENTIAL on one document (4000 in
 * the capture frame, which no longer releases, then 12000 in the bake), so the give-up is at
 * 16000 and any finite stall has to thread a 16000-20000 window against the runtime's own 20s
 * per-render cap. A held promise leaves the fence `rendering` when the export gives up — which
 * is exactly the state this fix has to handle — with no margin to lose on a slow CI box. The
 * export finishes at its own budget and the held promise simply dies with the page.
 */
async function stallMermaidRender(page: import('@playwright/test').Page, mode: 'forever' | 'held' = 'forever'): Promise<void> {
	await page.addInitScript((held) => {
		// One ledger for every frame, kept on the top window (the export's capture frame is a same-origin srcdoc): how
		// many renders were asked for, and the renders waiting for the test to let them through.
		const top = window.top as unknown as { __mmd?: { calls: number; waiting: Array<() => void>; open: boolean } };
		top.__mmd ??= { calls: 0, waiting: [], open: false };
		const ledger = top.__mmd;
		let mod: Record<string, unknown> | undefined;
		Object.defineProperty(window, 'mermaid', {
			configurable: true,
			get: () => mod,
			set: (v: Record<string, unknown> & { __stalled?: boolean }) => {
				mod = v;
				if (!v || v.__stalled || typeof v.render !== 'function') return;
				const orig = v.render as (...a: unknown[]) => unknown;
				v.render = async function (this: unknown, ...args: unknown[]) {
					ledger.calls++;
					// `forever`: never resolves. `held`: resolves when the test opens the ledger.
					await new Promise<void>((r) => {
						if (held && ledger.open) r();
						else if (held) ledger.waiting.push(r);
					});
					return orig.apply(this, args);
				};
				v.__stalled = true;
			},
		});
	}, mode === 'held');
}

/** How many Mermaid renders have been asked for, in every frame of the page (see `stallMermaidRender`). */
const renderCalls = (page: import('@playwright/test').Page) => page.evaluate(() => (window as unknown as { __mmd?: { calls: number } }).__mmd?.calls ?? 0);

/** Let every held render through, and every later one at once. */
const openRenders = (page: import('@playwright/test').Page) =>
	page.evaluate(() => {
		const ledger = (window as unknown as { __mmd: { waiting: Array<() => void>; open: boolean } }).__mmd;
		ledger.open = true;
		for (const r of ledger.waiting.splice(0)) r();
	});

/** What the fence looks like to someone opening the artifact. Read from a REAL layout. */
function fenceReadback() {
	const pre = document.querySelector('pre[data-lattice-hydrate="mermaid"][data-lattice-settle], marp-pre[data-lattice-hydrate="mermaid"][data-lattice-settle]');
	const code = pre ? pre.querySelector('code') : null;
	const box = pre ? pre.getBoundingClientRect() : null;
	const sib = pre?.nextElementSibling?.classList.contains('mermaid') ? pre.nextElementSibling : null;
	return {
		state: pre ? pre.getAttribute('data-lattice-settle') : null,
		display: pre ? getComputedStyle(pre).display : null,
		// The CODE's visibility, because the anti-flash rule withholds ink on the <code>
		// rather than collapsing the <pre>. A box measurement alone would pass on a fence
		// that is present, correctly sized, and painting absolutely nothing.
		codeVisibility: code ? getComputedStyle(code).visibility : null,
		width: box ? Math.round(box.width) : 0,
		height: box ? Math.round(box.height) : 0,
		text: (pre?.textContent || '').trim(),
		siblingDisplay: sib ? getComputedStyle(sib).display : null,
		svgTexts: [...document.querySelectorAll('svg text, svg foreignObject')].map((n) => n.textContent || '').join(' '),
		stamped: document.documentElement.hasAttribute('data-lattice-diagrams'),
	};
}

test('the Studio webpage export ships the author’s source when Mermaid never loads', async ({ page, context }, testInfo) => {
	test.setTimeout(180_000);
	await breakMermaid(page);
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: SHARE_EXPORTS.webpage.row }).click();
	const downloadPromise = page.waitForEvent('download', { timeout: 150_000 });
	await dialog.getByRole('button', { name: SHARE_EXPORTS.webpage.confirm }).click();
	const file = path.join(testInfo.outputDir, 'mermaid-404.html');
	await (await downloadPromise).saveAs(file);

	// Open the artifact the way its recipient would, and let its own CSS lay it out.
	const viewer = await context.newPage();
	await viewer.goto(`file://${file}`, { waitUntil: 'networkidle' });
	await expect(viewer.locator('html')).toHaveClass(/\blp-js\b/);
	await showDiagramSlide(viewer);
	const r = await viewer.evaluate(fenceReadback);

	// ANCHOR FIRST: with no `<pre>` found every assertion below is vacuous, and a renamed
	// state value or a bake that dropped the fence outright would read as a pass.
	expect(r.state, 'the exported file carries the fence the runtime gave up on').toBe('unavailable');
	expect(r.text, 'and it carries the author’s own Mermaid source').toContain(SENTINEL);
	expect(r.display, 'the source is shown, not hidden by the pending rule').not.toBe('none');
	expect(r.codeVisibility, 'and it PAINTS — the prune kept the rule that shows it').toBe('visible');
	expect(r.width, 'with a real box').toBeGreaterThan(0);
	expect(r.height, 'with a real box').toBeGreaterThan(0);
	expect(r.siblingDisplay, 'the empty diagram slot collapses so the source has the full stage').toBe('none');
	expect(r.svgTexts, 'no diagram was drawn — that is the premise').not.toContain(SENTINEL);
	await viewer.close();
});

test('@smoke the Studio webpage export ships the author’s source when a diagram is too SLOW to draw', async ({ page, context }, testInfo) => {
	// THE REGRESSION THIS PINS, on the real surface. The wait guarding the capture is bounded —
	// it has to be, or a stalled diagram hangs the export for ever — and when it expired it used
	// to leave the fence tagged and hidden. `mermaid.css` hides a fence's source for every state
	// but `error` and `unavailable`, so the downloaded file carried an empty region, permanently,
	// in something the author may already have sent.
	//
	// The wait now releases anything still un-settled to `unavailable` on its way out — the same
	// state the 404 case above reaches by a different road — so the author gets their markdown
	// either way. Asserted on the DOWNLOADED artifact, laid out by its own CSS, because that is
	// the surface the defect lives on.
	test.setTimeout(240_000);
	await stallMermaidRender(page);
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: SHARE_EXPORTS.webpage.row }).click();
	const downloadPromise = page.waitForEvent('download', { timeout: 200_000 });
	await dialog.getByRole('button', { name: SHARE_EXPORTS.webpage.confirm }).click();
	const file = path.join(testInfo.outputDir, 'mermaid-slow.html');
	await (await downloadPromise).saveAs(file);

	const viewer = await context.newPage();
	await viewer.goto(`file://${file}`, { waitUntil: 'networkidle' });
	await showDiagramSlide(viewer);
	const seen = await viewer.evaluate(fenceReadback);
	await viewer.close();

	// The author's own source, visible and taking real room — not a blank.
	expect(seen.text).toContain(SENTINEL);
	expect(seen.display).not.toBe('none');
	expect(seen.codeVisibility).not.toBe('hidden');
	expect(seen.height).toBeGreaterThan(0);
	// And the empty drawing slot is collapsed rather than holding the space open.
	if (seen.siblingDisplay !== null) expect(seen.siblingDisplay).toBe('none');
});

test('@smoke a diagram that draws INSIDE the bake window still exports as a drawing', async ({ page, context }, testInfo) => {
	// THE REGRESSION ARM. The bake's two waits are sequential on one document — 4000 in the
	// capture frame, then 12000 in the bake — so a diagram has 16000 before the give-up. When
	// the frame's wait also RELEASED, that sum collapsed to the frame's 4000: the release is
	// terminal, so the bake saw a settled fence and returned at once, and a diagram landing
	// anywhere past 4s shipped as source text instead of the drawing it was about to become.
	//
	// The drawing has to land inside the restored window and outside the frame's own budget, which
	// is exactly the band that regressed. That used to be an 8 s real-time stall on the render, a
	// bet that a loaded runner would land it between 4 s and 16 s (HARD RULE #32). Now the page
	// runs on Playwright's clock (both waits are `Date.now` and `setTimeout` on the Studio page),
	// the export's render is HELD until it has been asked for, the clock jumps 5 s (past the
	// frame's 4000; the jump fires the frame wait's due ticks, so it has expired when the jump
	// returns), and only then does the drawing go through: 5 s in, 11 s still left in the bake.
	// Asserted on the DOWNLOADED artifact: the drawing is there and the source is hidden — the
	// opposite of the give-up arm above, from the same code path.
	test.setTimeout(240_000);
	await page.clock.install();
	await stallMermaidRender(page, 'held');
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: SHARE_EXPORTS.webpage.row }).click();
	const downloadPromise = page.waitForEvent('download', { timeout: 200_000 });
	// The live preview has asked for its own render by now; the export's comes after the click.
	const before = await renderCalls(page);
	await dialog.getByRole('button', { name: SHARE_EXPORTS.webpage.confirm }).click();
	await expect.poll(() => renderCalls(page), { timeout: 60_000, message: 'the export never asked Mermaid to render' }).toBeGreaterThan(before);
	await page.clock.fastForward(5_000);
	await openRenders(page);
	const file = path.join(testInfo.outputDir, 'mermaid-late-but-drawn.html');
	await (await downloadPromise).saveAs(file);

	const viewer = await context.newPage();
	await viewer.goto(`file://${file}`, { waitUntil: 'networkidle' });
	await showDiagramSlide(viewer);
	const drawn = await viewer.evaluate(() => {
		const fig = document.querySelector('.mermaid-svg[data-lattice-figure="mermaid"]');
		return {
			svg: !!fig?.querySelector(':scope > svg'),
			source: !!document.querySelector('pre[data-lattice-hydrate="mermaid"], marp-pre[data-lattice-hydrate="mermaid"]'),
		};
	});
	await viewer.close();

	// It drew, and it ships as the drawing: the baked figure is there and the source is not. A
	// release would have left the source <pre> and no figure (the give-up arms above).
	expect(drawn.svg).toBe(true);
	expect(drawn.source).toBe(false);
});

test('the same export is unchanged when Mermaid loads', async ({ page, context }, testInfo) => {
	test.setTimeout(180_000);
	// The control arm, and the reason it is here rather than assumed: everything above is
	// satisfied by an export that has simply stopped baking diagrams. One variable — the
	// route — separates "the failure path is honest" from "the happy path broke".
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: SHARE_EXPORTS.webpage.row }).click();
	const downloadPromise = page.waitForEvent('download', { timeout: 150_000 });
	await dialog.getByRole('button', { name: SHARE_EXPORTS.webpage.confirm }).click();
	const file = path.join(testInfo.outputDir, 'mermaid-ok.html');
	await (await downloadPromise).saveAs(file);

	const viewer = await context.newPage();
	await viewer.goto(`file://${file}`, { waitUntil: 'networkidle' });
	await expect(viewer.locator('html')).toHaveClass(/\blp-js\b/);
	await showDiagramSlide(viewer);
	const r = await viewer.evaluate(fenceReadback);
	expect(r.svgTexts, 'the diagram baked, labels and all').toContain(SENTINEL);
	// A drawn fence ships as the baked figure alone, as from the CLI: no source <pre> rides along.
	expect(r.state, 'no source left behind').toBe(null);
	expect(await viewer.locator('.mermaid-svg[data-lattice-figure="mermaid"] > svg').count(), 'the baked figure').toBe(1);
	await viewer.close();
});

test('the Studio desktop print document shows the source when Mermaid never loads', async ({ page }) => {
	test.setTimeout(180_000);
	// `print()` blocks on a modal dialog Playwright cannot dismiss, so stub it in EVERY
	// frame — including the offscreen srcdoc the panel is about to mount. Everything up to
	// that call is the real path: the real panel, the real `buildSrcdoc`, the real 450ms
	// beat. What we read afterwards is the exact document the dialog would have captured.
	await page.addInitScript(() => { window.print = () => {}; });
	await breakMermaid(page);
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const dialog = page.getByRole('dialog');
	await dialog.getByRole('button', { name: SHARE_EXPORTS.print.row }).click();
	await dialog.getByRole('button', { name: 'Print', exact: true }).click();

	// The offscreen print frame, identified by the off-screen offset AND width the panel gives
	// it (PrintOptionsPanel.tsx) — the print PREVIEW cells are ordinary on-screen frames and must
	// not be read instead, and the draw host's frame (code-packages/draw-host.ts) sits at the same
	// offset at 1200px, so the offset alone matched two frames (a strict-mode violation).
	const handle = page.locator('iframe[style*="-10000px"][style*="width: 1024px"]');
	await expect(handle).toBeAttached({ timeout: 60_000 });
	// READ AFTER THE FIT AGENT REVEALS. `buildSrcdoc` holds the whole deck
	// `visibility:hidden` until then, so a measurement taken earlier reports `hidden` for a
	// document where nothing is wrong — a first attempt at exactly this measurement did.
	await expect(handle.contentFrame().locator('.lattice')).toBeVisible({ timeout: 60_000 });
	const el = await handle.elementHandle();
	const doc = el ? await el.contentFrame() : null;
	expect(doc, 'the offscreen print document is reachable').not.toBeNull();
	const r = await doc!.evaluate(fenceReadback);

	expect(r.state, 'the print document gave up on the fence rather than leaving it pending').toBe('unavailable');
	expect(r.display, 'so the page carries the source instead of an empty slot').not.toBe('none');
	expect(r.codeVisibility, 'and the source paints').toBe('visible');
	expect(r.width, 'with a real box').toBeGreaterThan(0);
	expect(r.text, 'the author’s own Mermaid source is what gets printed').toContain(SENTINEL);
	// This path already passed `diagrams: false`, so the stamp was never here to drop.
	expect(r.stamped, 'the print document never claims diagrams').toBe(false);
});

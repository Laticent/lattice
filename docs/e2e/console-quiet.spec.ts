import type { ConsoleMessage, Page } from '@playwright/test';
import { pastWindow } from './barriers';
import { expect, gotoStudio, livePreview, setEditorContent, test } from './studio-fixture';

// A NORMAL STUDIO SESSION LEAVES THE CONSOLE CLEAN (owner report, 2026-12-14: "looks scary and looks like we spam
// the console"). Every message in the console of a session that edits a deck with no diagram fails this test,
// whoever wrote it: our runtime, our page, or the browser itself (Gecko reports its own CSP, layout and WebGL
// warnings through the same channel, so the `@gecko` run catches those as well). A message may stay only when it
// tells someone about a real problem, and a prose deck has none.
//
// What it caught when written, on the build from main (the failing arm, re-run by serving that build):
//   desktop  [feybon-runtime] bootstrap … host: about:srcdoc                    (every preview render)
//            [feybon-runtime] real mermaid never loaded; giving up … 0 fence(s)  (ten seconds after each render)
//   gecko    the two above, plus "Content-Security-Policy: Ignoring … within script-src: 'strict-dynamic' specified"
//            (from the preview frame)
//
//   gecko    "Layout was forced before the page was fully loaded" from the preview frame, on every write: the frame's
//            <head> held the engine sheet and the font gate's script, so it sat render-blocked while the Studio's
//            ResizeObservers flushed the whole frame tree (single-slide-render.ts `srcdoc` has the measurements).
//
// Three Gecko lines are let through, each by its exact text:
//   · no GPU driver (the CI runners, a headless sandbox): "Failed to create WebGL context". The browser reporting a
//     real condition of the machine; the device-tier probe that asked is how the Studio learns to run light. It
//     cannot happen on a machine with WebGL, and the probe makes no other sound (device-profile.ts `readWebglRenderer`).
//   · "downloadable font: font-display timeout, webfont not used": the site's faces are `font-display: optional`
//     (styles/fonts.css), and on a slow first load Gecko keeps the fallback and says so. That is the policy working,
//     and whether it fires depends on the machine's load, so the test cannot pin it either way (#32). Firefox files it
//     under CSS, which its console hides by default.
//   · "Layout was forced before the page was fully loaded" from a preview frame, ON FIREFOX 161 AND EARLIER ONLY.
//     A Gecko bug: with a ResizeObserver on the parent, Firefox 159-161 force-start layout in a frame still parsing its
//     <head>. Firefox 162 fixed it (Bug 2087325; engineering/decisions/2026-12-14-gecko-forced-layout-in-preview-frame.md),
//     and on 162 neither production nor this build logs it (#4194, #4201). Moving the sheet and the font gate out of
//     <head> narrowed the window on 159-161 but cannot close it; that structure is pinned in
//     single-slide-render.shared-sheet.test.ts ("leaves nothing in <head> the parser would wait on"). On Firefox 162 or
//     later the line fails this test like any other, so the entry retires itself when Playwright's Firefox moves.

// NO TRACE IN THIS FILE. Playwright's trace recorder puts its own script into every frame, and the first slide the build
// draws ahead (#4601) sits in a frame that allows no scripts, so Chromium logs "Blocked script execution in
// 'about:srcdoc'": the recorder's line, never the Studio's (10 of 10 red with the trace on, 10 of 10 green with it off).
// The check stays as strict: the second test below puts a script of ours in that frame, and its line must still be caught.
// A trace is a setting of the whole file, not of one test (Playwright refuses it inside a `describe`).
test.use({ trace: 'off' });

/** The mermaid hydrator's wall-clock deadline (lib/plugins/mermaid/mermaid.hydrate.js `MERMAID_WAIT_MS`). */
const MERMAID_WAIT_MS = 10_000;

const PROSE_DECK = `---
palette: cuoio
---

# A deck with no diagram

Plain prose, so nothing on this slide needs a renderer.

---

## A second slide

- One point
- Another point
`;

const LET_THROUGH = [
	// The suite's own harness, not the Studio: the config blocks service workers, and Playwright says so on registration.
	/^Service Worker registration blocked by Playwright$/,
	/^\[JavaScript Warning: "Failed to create WebGL context: WebGL creation failed:/,
	/^\[JavaScript Error: "downloadable font: font-display timeout, webfont not used/,
];

/** The Gecko forced-layout line, let through only where Gecko Bug 2087325 is unfixed (Firefox 161 and earlier). */
const FORCED_LAYOUT = /^\[JavaScript Warning: "Layout was forced before the page was fully loaded\. .*\{file: "about:srcdoc"/;
/** The last Firefox major without the fix: `FIREFOX_161_0_RELEASE` has the unguarded walk, `FIREFOX_162_0_RELEASE` the guard. */
const LAST_UNFIXED_FIREFOX = 161;

/** Does this browser carry Gecko Bug 2087325, so the forced-layout line is the browser's and not ours? */
function geckoForcesSubframeLayout(browserName: string, version: string): boolean {
	return browserName === 'firefox' && Number.parseInt(version, 10) <= LAST_UNFIXED_FIREFOX;
}

function record(page: Page, browserName: string): string[] {
	const seen: string[] = [];
	const allow = geckoForcesSubframeLayout(browserName, page.context().browser()?.version() ?? '') ? [...LET_THROUGH, FORCED_LAYOUT] : LET_THROUGH;
	const keep = (where: string, text: string) => {
		if (allow.some((re) => re.test(text))) return;
		seen.push(`${where} ${text.slice(0, 400)}`);
	};
	page.on('console', (m: ConsoleMessage) => keep(`[${m.type()} ${m.location().url || '?'}]`, m.text()));
	page.on('pageerror', (e) => keep('[pageerror]', String(e)));
	return seen;
}

test('a prose deck in the Studio writes nothing to the console @gecko', async ({ page, browserName }) => {
	const seen = record(page, browserName);
	await gotoStudio(page);
	await setEditorContent(page, PROSE_DECK);
	await expect(livePreview(page).getByRole('heading', { name: 'A second slide' })).toBeVisible();
	// The mermaid give-up was a deadline, so the passing of time is the state: step past it on the page's own clock,
	// measured from after the render it would follow (barriers.ts `pastWindow`).
	await pastWindow(page, MERMAID_WAIT_MS + 1_000);
	expect(seen, 'the console of a normal session').toEqual([]);
});

test('with no trace, a script in the first slide the build draws ahead is still caught', async ({ page, browserName }) => {
	const seen = record(page, browserName);
	await page.route('**/studio-newcomer/*.slide.json', async (route) => {
		const res = await route.fetch();
		const slide = await res.json();
		await route.fulfill({ response: res, json: { ...slide, html: slide.html.replace('</body>', '<script>1</script></body>') } });
	});
	await gotoStudio(page);
	await expect.poll(() => seen).toEqual([expect.stringContaining("Blocked script execution in 'about:srcdoc'")]);
});

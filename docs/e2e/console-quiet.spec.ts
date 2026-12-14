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
//   desktop  [lattice-runtime] bootstrap … host: about:srcdoc                    (every preview render)
//            [lattice-runtime] real mermaid never loaded; giving up … 0 fence(s)  (ten seconds after each render)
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
//   · "Layout was forced before the page was fully loaded" from a preview frame. Firefox 159-161 flush a frame still
//     parsing its <head> whenever the parent has a ResizeObserver; Firefox 162 skips such a frame, and on 162 neither
//     production nor this build logs it (Marionette capture, #4194). Moving the sheet and the font gate out of <head>
//     narrowed the window on 159-161 but cannot close it, and this suite drives Playwright's Firefox 159, so the
//     line still lands there on some runs. The structure that narrows it is pinned in
//     single-slide-render.shared-sheet.test.ts ("leaves nothing in <head> the parser would wait on").

/** The mermaid hydrator's wall-clock deadline (lib/plugins/mermaid/mermaid.hydrate.js `MERMAID_WAIT_MS`). */
const MERMAID_WAIT_MS = 10_000;

const PROSE_DECK = `---
theme: cuoio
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
	/^\[JavaScript Warning: "Layout was forced before the page was fully loaded\. .*\{file: "about:srcdoc"/,
];

function record(page: Page): string[] {
	const seen: string[] = [];
	const keep = (where: string, text: string) => {
		if (LET_THROUGH.some((re) => re.test(text))) return;
		seen.push(`${where} ${text.slice(0, 400)}`);
	};
	page.on('console', (m: ConsoleMessage) => keep(`[${m.type()} ${m.location().url || '?'}]`, m.text()));
	page.on('pageerror', (e) => keep('[pageerror]', String(e)));
	return seen;
}

test('a prose deck in the Studio writes nothing to the console @gecko', async ({ page }) => {
	const seen = record(page);
	await gotoStudio(page);
	await setEditorContent(page, PROSE_DECK);
	await expect(livePreview(page).getByRole('heading', { name: 'A second slide' })).toBeVisible();
	// The mermaid give-up was a deadline, so the passing of time is the state: step past it on the page's own clock,
	// measured from after the render it would follow (barriers.ts `pastWindow`).
	await pastWindow(page, MERMAID_WAIT_MS + 1_000);
	expect(seen, 'the console of a normal session').toEqual([]);
});

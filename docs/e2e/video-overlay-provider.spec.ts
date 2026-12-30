import { pastWindow } from './barriers';
import { stubMermaidRuntime } from './mermaid-stub';
import { expect, gotoStudio, livePreview, setEditorContent, test } from './studio-fixture';

// ── The video provider registry, on the REAL Playground ─────────────────────────────
//
// `lib/core/video-providers.mjs` is read by TWO consumers: the static transform that
// builds the poster, badge and QR, and the parent-hosted playback lightbox
// (`docs/src/playground/video-overlay.js`). Before the registry existed those were two
// tables with their own regexes, and the second one drifting was invisible — a missed
// provider degraded playback to "opens a tab" with nothing going red.
//
// Every other test of this is a unit test of pure functions. Per HARD RULE #23 that
// left the load-bearing claim — "the lightbox consumer works at runtime" — resting on a
// proxy, and `studio-smoke` carried no video-overlay spec at all, so the surface had
// never been driven. This spec drives it.
//
// Three things it can see that a unit test cannot:
//
//  1. THE BRIDGE IS WIRED END TO END. The poster lives inside a same-origin `srcdoc`
//     iframe; the player must NOT (an iframe in slide HTML is stripped by
//     `sanitizeSlideHtml`, HARD RULE #22). So a tap has to cross the in-frame link
//     guard (`deck-preview.js`) into `window.__videoPlay` and mount in the PARENT.
//     Four separate modules have to agree for that to happen.
//  2. THE PLAYER SRC IS REBUILT FROM THE PARSED ID. The registry's `embed` template is
//     the only thing that may produce a player src — never the author's href. That is
//     the property that stops a hostile URL becoming an iframe src, and it is only
//     really proved where a real browser parses a real URL.
//  3. A FOREIGN ORIGIN WEARS NO PROVIDER BADGE. Both former tables matched a provider
//     name anywhere in the URL, so `https://evil.example/#instagram.com/reel/X`
//     rendered a slide with a "Watch on Instagram" badge and a QR encoding the
//     attacker's origin. The fix matches the PARSED host; this asserts the outcome on
//     the rendered surface rather than on the parser in isolation.

// BOTH ARMS WERE MUTATION-PROVED before landing, because a green e2e spec that cannot
// fail is worse than no spec — it converts an unverified claim into a certified one:
//
//   - break the registry's `embed` template  -> arm 1 fails on the iframe src;
//   - restore the old substring host match   -> arm 2 fails: the hostile deck renders a
//                                               `figure.video-embed` again.
//
// That second mutation also found something about THIS FILE worth knowing: the two arms
// are served by DIFFERENT bundles. The overlay is astro/vite-bundled from `docs/src`, so
// `npm run build:e2e` refreshes it; the static video transform rides
// `docs/public/playground/esm/` (the engine), which the ROOT `npm run build`
// produces and `sync:playground` only copies. A kernel change verified with an astro
// rebuild alone tests arm 1 and silently skips arm 2.

const SOURCE_KEY = 'feybon-docs-pg-source';
const ID = 'aqz-KE-bpKQ';
const WATCH = `https://www.youtube.com/watch?v=${ID}`;
const EMBED = `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&rel=0`;

const deck = (url: string) => `---
marp: true
---

<!-- @meta{class=video qr} -->

## Watch the tour.

\`@video{"${url}", title="Scan to watch"}\`
`;

// The engine paint is not the subject here; stub the heavy externals the way
// playground-state.spec.ts does so nothing is network-gated. The provider embed is
// stubbed too: the assertion is the iframe's SRC, and a real cross-origin load would
// make this spec depend on youtube-nocookie.com being reachable from the runner.
// What the stub player says to its parent. TikTok and Instagram post a message as soon as they load; a blocked frame
// posts nothing, which is what the lightbox's "didn't load" notice listens for.
let stubSignals = false;
const SIGNAL_SCRIPT: Record<string, string> = {
	'www.tiktok.com': "parent.postMessage({type:'onPlayerReady','x-tiktok-player':true},'*')",
	'www.instagram.com': "parent.postMessage(JSON.stringify({type:'LOADING',details:{}}),'*')",
};

test.beforeEach(async ({ context }) => {
	stubSignals = false;
	await stubMermaidRuntime(context);
	await context.route(/katex.*\.css($|\?)/, (route) => route.fulfill({ contentType: 'text/css', body: '' }));
	await context.route(/fonts\.googleapis|fonts\.gstatic/, (route) => route.fulfill({ contentType: 'text/css', body: '' }));
	await context.route(/youtube-nocookie\.com|player\.vimeo\.com|(?:www\.)?tiktok\.com|(?:www\.)?instagram\.com/, (route) => {
		const say = stubSignals ? (SIGNAL_SCRIPT[new URL(route.request().url()).hostname] ?? '') : '';
		return route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>stub player</title><script>${say}</script>` });
	});
});

async function openDeck(page: import('@playwright/test').Page, source: string) {
	await page.addInitScript(
		([k, s]) => {
			try {
				localStorage.setItem(k as string, s as string);
			} catch {
				/* a blocked store just means the draft does not seed */
			}
		},
		[SOURCE_KEY, source],
	);
	await page.goto('/playground/?view=edit', { waitUntil: 'domcontentloaded' });
	const preview = page.frameLocator('#preview');
	await expect(preview.locator('.feybon')).toBeVisible({ timeout: 40_000 });
	return preview;
}

test('@smoke the registry drives the poster AND the parent-hosted player', async ({ page }) => {
	const preview = await openDeck(page, deck(WATCH));

	// ANTI-VACUITY: the video transform must have RUN. Without this, "no foreign origin
	// leaked" below would be trivially true because nothing rendered at all.
	const poster = preview.locator('a.video-poster');
	await expect(poster).toHaveCount(1, { timeout: 30_000 });
	await expect(preview.locator('figure.video-embed[data-provider="youtube"]')).toHaveCount(1);
	await expect(preview.locator('.video-provider')).toHaveText(/Watch on YouTube/);
	// The QR is generated from the SAME registry row — `qrTile` encodes `provider.url`,
	// so a QR proves the watch target travelled all the way to the scannable artifact.
	// Target the video figure's own tile: a bare `svg` selector picks up the engine's
	// hidden marker berth instead.
	await expect(preview.locator('.video-qr .qr-tile svg')).toHaveCount(1);
	await expect(preview.locator('.video-qr .qr-tile svg')).toBeVisible();

	// The poster link is the registry's canonical watch URL — not whatever was authored.
	await expect(poster).toHaveAttribute('href', WATCH);

	// The bridge is installed on the FRAME's window by the parent (installVideoBridge).
	// Wait for it rather than racing hydration: the preview painting does not imply the
	// effect that installs the hook has run.
	await expect
		.poll(
			async () =>
				await page.evaluate(() => {
					const fr = document.querySelector('#preview') as HTMLIFrameElement | null;
					return typeof (fr?.contentWindow as unknown as { __videoPlay?: unknown })?.__videoPlay;
				}),
			{ timeout: 30_000 },
		)
		.toBe('function');

	// A tap must NOT open a tab — the guard suppresses navigation when the parent
	// mounts a player. `target="_blank"` means a regression here is a popup.
	let popped = false;
	page.on('popup', () => {
		popped = true;
	});

	await poster.click();

	const modal = page.locator('.pg-video-modal[role="dialog"]');
	await expect(modal).toBeVisible({ timeout: 15_000 });

	// THE CLAIM: the src is the registry row's template + the PARSED id, never the href.
	await expect(modal.locator('iframe')).toHaveAttribute('src', EMBED);

	expect(popped, 'a tap opened a tab instead of the in-page player').toBe(false);
	expect(page.url()).toContain('/playground/');
});

// EVERY provider the registry names, on the same surface: the poster, the badge, the QR and the parent-hosted player. The first arm
// above drives YouTube only; a row whose `embed` template or `id` extractor drifted would still pass it.
const PROVIDER_CASES = [
	{ key: 'vimeo', label: 'Vimeo', url: 'https://vimeo.com/1084537', watch: 'https://vimeo.com/1084537', embed: 'https://player.vimeo.com/video/1084537?autoplay=1' },
	{ key: 'tiktok', label: 'TikTok', url: 'https://www.tiktok.com/@scout2015/video/6718335390845095173', watch: 'https://www.tiktok.com/@scout2015/video/6718335390845095173', embed: 'https://www.tiktok.com/player/v1/6718335390845095173?autoplay=1' },
	{ key: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/p/DWm0UOZgVVf/', watch: 'https://www.instagram.com/p/DWm0UOZgVVf/', embed: 'https://www.instagram.com/p/DWm0UOZgVVf/embed/' },
] as const;
for (const c of PROVIDER_CASES) {
	test(`the ${c.key} row drives the poster, the badge, the QR and the player`, async ({ page }) => {
		const preview = await openDeck(page, deck(c.url));
		await expect(preview.locator(`figure.video-embed[data-provider="${c.key}"]`)).toHaveCount(1, { timeout: 30_000 });
		await expect(preview.locator('.video-provider')).toHaveText(`Watch on ${c.label}`);
		await expect(preview.locator('.video-qr .qr-tile svg')).toBeVisible();
		await expect(preview.locator('a.video-poster')).toHaveAttribute('href', c.watch);
		await expect.poll(async () => page.evaluate(() => typeof ((document.querySelector('#preview') as HTMLIFrameElement | null)?.contentWindow as unknown as { __videoPlay?: unknown })?.__videoPlay), { timeout: 30_000 }).toBe('function');
		await preview.locator('a.video-poster').click();
		await expect(page.locator('.pg-video-modal[role="dialog"] iframe')).toHaveAttribute('src', c.embed, { timeout: 15_000 });
		// A tracker-blocking browser can blank the frame unseen, so the way out is always on screen.
		await expect(page.locator('.pg-video-modal a[target="_blank"]')).toHaveText(`Not playing? Open on ${c.label} ↗`);
		await expect(page.locator('.pg-video-modal a[target="_blank"]')).toHaveAttribute('href', c.watch);
	});
}

test('@smoke a provider name in a URL fragment wears no provider badge', async ({ page }) => {
	// The exact string both former tables resolved as Instagram. `instagram.com` is in
	// the FRAGMENT, so the parsed host is evil.example and no provider owns it.
	const preview = await openDeck(page, deck('https://evil.example/#instagram.com/reel/DaStLQkuN3Q'));

	// ANTI-VACUITY: the deck rendered and the slide is the `video` layout — so a zero
	// count below means the transform DECLINED, not that the page failed to paint.
	await expect(preview.locator('section.video')).toHaveCount(1, { timeout: 30_000 });

	await expect(preview.locator('figure.video-embed')).toHaveCount(0);
	await expect(preview.locator('a.video-poster')).toHaveCount(0);
	await expect(preview.locator('.video-provider')).toHaveCount(0);
	// And nothing anywhere on the slide claims a provider.
	await expect(preview.locator('section.video')).not.toContainText(/Watch on/);
});

// THE STUDIO, where the tap never reached the frame. Its live preview sits in a
// `pointer-events-none` box (the holder owns swipe, wheel and pinch), so the in-frame
// guard above never ran and a poster tap did nothing, on desktop and on iOS (followup
// 2358-p2). The holder now hit-tests the tap into the SCALED frame (`tapVideoAt`), so
// this arm clicks at the poster's SCREEN position, never on the in-frame element — a
// frame-locator click would dispatch inside the frame and prove nothing about the box.
// The same screen-position tap, driven against a build without the holder listener, opened
// no modal at 1440 or 390 (PR evidence), which is the failure this arm pins.
test('@smoke the Studio preview plays a poster tapped at its screen position', async ({ page }) => {
	await gotoStudio(page);
	await setEditorContent(page, deck(WATCH));
	await expect(livePreview(page).locator('a.video-poster')).toHaveCount(1, { timeout: 30_000 });
	await expect
		.poll(async () => page.evaluate(() => typeof (document.querySelector('iframe.live') as HTMLIFrameElement | null)?.contentWindow?.['__videoPlay' as keyof Window]), { timeout: 30_000 })
		.toBe('function');
	const at = await page.evaluate(() => {
		const fr = document.querySelector('iframe.live') as HTMLIFrameElement;
		const r = (fr.contentDocument?.querySelector('a.video-poster') as HTMLElement).getBoundingClientRect();
		const box = fr.getBoundingClientRect();
		const S = box.width / fr.offsetWidth;
		return { x: box.left + (r.left + r.width / 2) * S, y: box.top + (r.top + r.height / 2) * S };
	});
	let popped = false;
	page.on('popup', () => {
		popped = true;
	});
	await page.mouse.click(at.x, at.y);
	const modal = page.locator('.pg-video-modal[role="dialog"]');
	await expect(modal).toBeVisible({ timeout: 15_000 });
	await expect(modal.locator('iframe')).toHaveAttribute('src', EMBED);
	expect(popped, 'a tap opened a tab instead of the in-page player').toBe(false);
});

// A browser's tracking protection can blank TikTok's or Instagram's frame with no error the page can read. Both players
// post a message to their parent when they load, so silence for 8 seconds is the signal. The pair below is the control:
// the same click, with and without the stub saying it loaded, so the notice cannot pass by being always on or always off.
for (const c of PROVIDER_CASES.filter((p) => p.key === 'tiktok' || p.key === 'instagram')) {
	for (const signals of [false, true]) {
		test(`the ${c.key} player ${signals ? 'that loads shows no notice' : 'that never loads gets the "didn\'t load" notice'}`, async ({ page }) => {
			stubSignals = signals;
			await page.clock.install(); // before the page loads (engineering/testing.md, "a first clock call after load")
			const preview = await openDeck(page, deck(c.url));
			await expect(preview.locator('a.video-poster')).toHaveAttribute('href', c.watch, { timeout: 30_000 });
			await expect.poll(async () => page.evaluate(() => typeof ((document.querySelector('#preview') as HTMLIFrameElement | null)?.contentWindow as unknown as { __videoPlay?: unknown })?.__videoPlay), { timeout: 30_000 }).toBe('function');
			await page.evaluate(() => {
				(window as unknown as { __heard: boolean }).__heard = false;
				window.addEventListener('message', () => { (window as unknown as { __heard: boolean }).__heard = true; });
			});
			await preview.locator('a.video-poster').click();
			const modal = page.locator('.pg-video-modal[role="dialog"]');
			await expect(modal.locator('iframe')).toHaveAttribute('src', c.embed, { timeout: 15_000 });
			const notice = modal.locator('[role="status"]');
			await expect(notice).toBeHidden();
			// Wait for the stub frame to finish loading, and for its message when it sends one, before the clock moves.
			await (await modal.locator('iframe').elementHandle())!.contentFrame().then((f) => f!.waitForLoadState('load'));
			if (signals) await page.waitForFunction(() => (window as unknown as { __heard: boolean }).__heard);
			await page.clock.fastForward(9_000);
			if (signals) await expect(notice).toBeHidden();
			else await expect(notice).toContainText(`${c.label} didn't load`);
			// The close button sits on the backdrop, clear of the player's own corner controls.
			const close = await modal.getByRole('button', { name: 'Close video' }).boundingBox();
			const frame = await modal.locator('iframe').boundingBox();
			expect(close && frame && (close.y + close.height <= frame.y || close.x >= frame.x + frame.width || close.x + close.width <= frame.x), 'the close button overlaps the player').toBe(true);
		});
	}
}

// The lightbox closes on a tap of the dark area around the player, as it did before the footer was added. The first 400ms
// of a lightbox ignore backdrop taps (iOS sends a ghost click after the tap that opened it), so the tap retries until that
// window has passed instead of sleeping for it.
test('a tap on the backdrop closes the player, and a tap on the player does not', async ({ page }) => {
	const preview = await openDeck(page, deck(PROVIDER_CASES[0].url));
	await expect(preview.locator('a.video-poster')).toHaveAttribute('href', PROVIDER_CASES[0].watch, { timeout: 30_000 });
	await expect.poll(async () => page.evaluate(() => typeof ((document.querySelector('#preview') as HTMLIFrameElement | null)?.contentWindow as unknown as { __videoPlay?: unknown })?.__videoPlay), { timeout: 30_000 }).toBe('function');
	await preview.locator('a.video-poster').click();
	const modal = page.locator('.pg-video-modal[role="dialog"]');
	await expect(modal.locator('iframe')).toBeVisible();
	await modal.locator('iframe').click({ position: { x: 20, y: 20 } });
	await expect(modal).toBeVisible();
	// The modal ignores a backdrop close for 400 ms after it opens (the opening gesture's ghost click,
	// docs/src/playground/video-overlay.js). Past that window, ONE click closes it.
	await pastWindow(page, 400);
	await modal.click({ position: { x: 4, y: 200 } });
	await expect(modal).toBeHidden();
});

// On a short screen (a phone turned sideways) the notice and the link used to run over the bottom of the player.
test('the "didn\'t load" notice stays clear of the player on a short screen', async ({ page }) => {
	const c = PROVIDER_CASES.find((p) => p.key === 'tiktok')!;
	await page.clock.install(); // before the page loads (engineering/testing.md, "a first clock call after load")
	const preview = await openDeck(page, deck(c.url));
	await expect(preview.locator('a.video-poster')).toHaveAttribute('href', c.watch, { timeout: 30_000 });
	await expect.poll(async () => page.evaluate(() => typeof ((document.querySelector('#preview') as HTMLIFrameElement | null)?.contentWindow as unknown as { __videoPlay?: unknown })?.__videoPlay), { timeout: 30_000 }).toBe('function');
	await preview.locator('a.video-poster').click();
	const modal = page.locator('.pg-video-modal[role="dialog"]');
	await expect(modal.locator('iframe')).toBeVisible();
	await page.setViewportSize({ width: 844, height: 390 });
	await page.clock.fastForward(9_000);
	const notice = modal.locator('[role="status"]');
	await expect(notice).toContainText("didn't load");
	const link = modal.locator('a[target="_blank"]');
	const frame = (await modal.locator('iframe').boundingBox())!;
	for (const el of [notice, link]) {
		const box = (await el.boundingBox())!;
		expect(box.y, `${await el.innerText()} runs over the player`).toBeGreaterThanOrEqual(frame.y + frame.height - 0.5);
	}
});

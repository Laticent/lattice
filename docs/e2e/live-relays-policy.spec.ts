// @critical: security and privacy
// Live's relays get past the Studio's Content-Security-Policy (#22; engineering/decisions/2026-12-11-studio-csp.md §8).
//
// The Studio's policy shipped on 2026-12-12 and refused every relay Live finds peers through: the host went live, the
// guest never reached the lobby, on feybon.com. No test saw it, because every Live test answers the page's sockets
// with Playwright's `routeWebSocket`, which swaps the page's WebSocket for a stand-in INSIDE the page: no real socket is
// constructed, so the policy is never consulted. This test constructs the real ones. It starts a session on the built
// site and records every `wss://` socket the page opens and every policy refusal, then holds both:
//   - the page opens exactly the relays in live-relays.js (so the Studio really joins through the pinned list, and
//     Trystero did not fall back to relays of its own choosing, which the policy cannot name);
//   - the policy refuses none of them.
// Red before the fix: 5 of 5 refused, and the 5 were Trystero's own picks. Tagged @smoke, so it runs on every pull request:
// the outage it guards against shipped because no per-PR check could see it.
//
// The context's proxy is a closed port, so a socket the policy allows still reaches no relay: CI never talks to the
// public relays (engineering/decisions/2026-10-06-studio-live-collaboration.md §8). The policy decides inside the
// browser before any connection, so the refusal, or its absence, does not depend on the network.
import { LIVE_RELAYS } from '../src/components/studio/live/live-relays.js';
import { expect, gotoStudio, test } from './studio-fixture';

type Seen = { sockets: string[]; refused: string[]; settled: number };

/** Runs in the page before its own code: records each WebSocket it constructs and each policy refusal of one. */
function watchSockets(): void {
	const seen: Seen = { sockets: [], refused: [], settled: 0 };
	(window as unknown as { __sockets: Seen }).__sockets = seen;
	const Native = window.WebSocket;
	window.WebSocket = new Proxy(Native, {
		construct(target, args: [string | URL, (string | string[])?]) {
			seen.sockets.push(String(args[0]));
			const ws = Reflect.construct(target, args) as WebSocket;
			ws.addEventListener('close', () => seen.settled++, { once: true });
			return ws;
		},
	});
	document.addEventListener('securitypolicyviolation', (e) => {
		if (e.blockedURI.startsWith('wss:')) seen.refused.push(`${e.blockedURI} (${e.effectiveDirective})`);
	});
}

const origin = (url: string) => new URL(url).origin;

test("@smoke a Live session's relays get past the Studio's policy, and they are the pinned ones", async ({ browser }, info) => {
	test.skip(info.project.name !== 'desktop', "One engine is enough: the policy is the page's own <meta> tag, and the relays are the Studio's own list. The desktop project runs Chromium, whose context proxy also covers WebSockets.");
	const ctx = await browser.newContext({ baseURL: info.project.use.baseURL, viewport: { width: 1440, height: 900 }, proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1,localhost' } });
	try {
		await ctx.addInitScript(watchSockets);
		const page = await ctx.newPage();
		await gotoStudio(page);
		const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
		expect(policy, 'witness: the built Studio carries its policy, so this test exercises it').toContain('connect-src');

		await page.locator('nav[aria-label="Studio panels"] button[aria-label="Toggle Live"]').last().click();
		await page.locator('#live-start-name').fill('Host');
		await page.getByRole('button', { name: 'Start live session' }).click();
		await expect(page.getByText('In this session (1/4)')).toBeVisible({ timeout: 30_000 });

		const seen = () => page.evaluate(() => (window as unknown as { __sockets: Seen }).__sockets);
		// Trystero opens one socket per relay as the room is joined; wait until each pinned relay has one.
		await expect.poll(async () => [...new Set((await seen()).sockets.map(origin))].sort(), { message: 'the session opened exactly the pinned relays' }).toEqual([...LIVE_RELAYS].sort());
		// A refusal is reported as an event after the constructor returns, so give each one time to land: every socket must
		// have failed or closed (the proxy is a closed port) before the empty list counts.
		await expect.poll(async () => (await page.evaluate(() => (window as unknown as { __sockets: Seen }).__sockets.settled)) >= LIVE_RELAYS.length, { message: 'every relay socket settled' }).toBe(true);
		expect((await seen()).refused, "the Studio's policy refused a relay").toEqual([]);
	} finally {
		await ctx.close();
	}
});

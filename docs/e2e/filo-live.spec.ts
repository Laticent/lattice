// Undo in a live session, two browsers, on the real Studio (HARD RULE #23): the Filo note's §6.2
// (engineering/decisions/2026-10-27-filo-undo-history.md). While a deck is shared, every undo goes
// to the session's Y.UndoManager, which holds only this browser's own changes. The Studio's own
// writes (a settings write, a Compose edit) reach the shared text with the null origin, which that
// manager tracks, so they are undoable too, by the person who made them and by nobody else.
//
// The session is real end to end except the relays: the real Tavola + Trystero transport, real
// WebRTC between two browser contexts, and an in-test Nostr relay (`live-relay.ts`) in place of
// the public ones, so it runs in CI without the network. tools/live-session-check.mjs drives the
// same flows over the public relays, on demand. Runs in all three engines.
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, BrowserContext, Page, TestInfo } from '@playwright/test';
import { fakeKey } from '../src/test/fake-key';
import { paste, savedDeck } from './compose-insert';
import { localRelay } from './live-relay';
import { appendToEditor, CHROME, deckEditorText, deckSwitcher, editorFocusSettled, expect, expectNotice, gotoStudio, isPhone, openInspector, openSection, openShowMe, openSlideSettings, pressNotice, pressSettled, setEditorContent, studioUndo, test, toSourceIfCompose } from './studio-fixture';
import { storedDecks } from './vault-profile';

const DECK = ['<!-- @meta{layout=content} -->\n\n# Live deck\n\nBody one.', '<!-- @meta{layout=content} -->\n\n# Two\n\nBody two.', '<!-- @meta{layout=content} -->\n\n# Three\n\nBody three.\n'].join('\n\n---\n\n');

/** The deck source this page holds: what the Studio last saved. */
const sourceOf = (page: Page) => savedDeck(page);

/** The undo chord as the page's platform binds it (studio-filo.ts `undoChord`). */
async function undoChord(page: Page): Promise<void> {
	const mac = await page.evaluate(() => /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent));
	await page.keyboard.press(mac ? 'Meta+z' : 'Control+z');
}

type Pair = { host: Page; guest: Page; relayed: () => number; third: () => Promise<Page> };

// Each test's two contexts, closed after it: a live Studio left running would keep its peer
// connection and its relay routes alive and load every later test in the worker.
const open: BrowserContext[] = [];
const launched: Browser[] = [];
test.afterEach(async () => {
	await Promise.all(open.splice(0).map((c) => c.close()));
	await Promise.all(launched.splice(0).map((b) => b.close()));
});

/**
 * The browser the session runs in. On a GitHub runner two Firefox contexts never connected (the
 * probe of this spec failed in Gecko only, at the guest's lobby: "Nobody answered", and "WebRTC:
 * ICE failed" in the trace, 2026-10-29), while Chromium and WebKit did. Firefox hides local
 * addresses behind mDNS names and leaves loopback candidates out by default; its own browser with
 * both off gets candidates that always pair on one machine. The WebRTC path stays real; only which
 * candidates Firefox offers changes.
 */
const mozLogDir = mkdtempSync(join(tmpdir(), 'filo-moz-'));

/** The ICE errors and warnings in Firefox's log (every process writes its own file), newest last. */
function mozLogTail(): string {
	try {
		const lines = readdirSync(mozLogDir)
			.flatMap((f) => readFileSync(join(mozLogDir, f), 'utf8').split('\n'))
			.filter((l) => /\b[EW]\/|error|fail|couldn't|cannot|refus/i.test(l));
		return lines.length ? lines.slice(-40).join('\n    ') : 'no errors logged';
	} catch (e) {
		return `unreadable (${(e as Error).message})`;
	}
}

async function sessionBrowser(browser: Browser): Promise<Browser> {
	const type = browser.browserType();
	if (type.name() !== 'firefox') return browser;
	const b = await type.launch({
		firefoxUserPrefs: {
			'media.peerconnection.ice.obfuscate_host_addresses': false,
			// Both peers are on this machine, so the loopback pair always works. Firefox leaves loopback
			// (and link-local) candidates out by default, and on a runner whose other interface it will
			// not use, that left no pair at all: "WebRTC: ICE failed" in the probe's trace, 2026-10-29.
			'media.peerconnection.ice.loopback': true,
			'media.peerconnection.ice.link_local': true,
			// The fourth probe's ICE log: on the runner, Firefox gathered no local candidate at all, on
			// every one of 15 connections, while it gathers host candidates at once locally. Firefox
			// gathers them in its sandboxed socket process; run that transport in the parent instead.
			'media.peerconnection.mtransport_process': false,
			'network.process.enabled': false,
			// The sixth probe's Firefox log named it: "failed to find default addresses", after a UDP socket
			// error. A page that captures no camera or microphone gets only its default-route address,
			// which Firefox finds through a UDP socket the runner refuses. A page that captures gets its
			// host candidates, so the pages hold a fake microphone (`captureFakeMic`), allowed silently.
			'media.navigator.streams.fake': true,
			'media.navigator.permission.disabled': true,
			// The eighth probe: the fake microphone was held ("mic: held audio:live,video:live") and ICE
			// still looked only for its default address. Firefox drops that mode for a page that is
			// capturing OR whose origin has a persistent camera or microphone permission
			// (PeerConnectionImpl::GetPrefDefaultAddressOnly, MediaManager::
			// IsActivelyCapturingOrHasAPermission); a fake device may not count as capturing, so grant
			// the permission itself, by default, for every origin of this throwaway profile.
			'permissions.default.microphone': 1,
			'permissions.default.camera': 1,
		},
		// Firefox's own ICE log, so a failure on a runner says what nICEr refused (`mozLogTail`).
		env: { ...process.env, MOZ_DISABLE_SOCKET_PROCESS_SANDBOX: '1', MOZ_LOG: 'nicer:4,mtransport:4,jsep:4', MOZ_LOG_FILE: join(mozLogDir, 'moz') },
	});
	launched.push(b);
	return b;
}

/** An init script for Firefox and WebKit: hold a (fake) microphone capture, so ICE offers host candidates. */
function captureFakeMic() {
	const log = () => ((window as unknown as { __ice?: string[] }).__ice ??= []);
	if (!navigator.mediaDevices) {
		log().push('mic: no mediaDevices');
		return;
	}
	navigator.mediaDevices
		.getUserMedia({ audio: true, video: true })
		// A browser with a microphone but no camera refuses the pair; the microphone alone is enough.
		.catch(() => navigator.mediaDevices.getUserMedia({ audio: true }))
		.then((s) => {
			(window as unknown as { __mic: MediaStream }).__mic = s;
			log().push(`mic: held ${s.getTracks().map((t) => `${t.kind}:${t.readyState}`).join(',')}`);
		})
		.catch((e) => log().push(`mic: refused ${(e as Error).name} ${(e as Error).message}`));
}

/** An init script: log what every RTCPeerConnection the page makes does with ICE, as plain strings
 *  on `window.__ice`, written as it happens. A connection that failed is often closed (and replaced)
 *  by the time a test looks, and a closed one answers nothing (the third probe, 2026-10-29). */
function keepPeerConnections() {
	const Native = window.RTCPeerConnection;
	if (!Native) return;
	const log: string[] = [];
	(window as unknown as { __ice: string[] }).__ice = log;
	let n = 0;
	const kind = (c: string) => {
		const f = c.split(' ');
		const addr = f[4] ?? '';
		return `${f[7] ?? '?'}/${(f[2] ?? '?').toLowerCase()}/${addr.includes(':') ? 'v6' : addr.endsWith('.local') ? 'mdns' : /^127\./.test(addr) ? 'lo' : addr ? 'v4' : '?'}`;
	};
	// biome-ignore lint/complexity/useArrowFunction: it is called with `new`, which an arrow cannot be.
	const Spy = function (...a: ConstructorParameters<typeof RTCPeerConnection>) {
		const pc = new Native(...a);
		const id = ++n;
		log.push(`pc${id} new`);
		pc.addEventListener('icecandidate', (e) => log.push(`pc${id} local ${e.candidate?.candidate ? kind(e.candidate.candidate) : 'end'}`));
		pc.addEventListener('iceconnectionstatechange', () => log.push(`pc${id} ice ${pc.iceConnectionState}`));
		pc.addEventListener('icegatheringstatechange', () => log.push(`pc${id} gathering ${pc.iceGatheringState}`));
		const add = pc.addIceCandidate.bind(pc);
		pc.addIceCandidate = ((c?: RTCIceCandidateInit) => {
			log.push(`pc${id} remote ${c?.candidate ? kind(c.candidate) : 'end'}`);
			return add(c as RTCIceCandidateInit);
		}) as typeof pc.addIceCandidate;
		const setRemote = pc.setRemoteDescription.bind(pc);
		pc.setRemoteDescription = ((d: RTCSessionDescriptionInit) => {
			const cands = (d?.sdp ?? '').split(/\r?\n/).filter((l) => l.startsWith('a=candidate:')).map((l) => kind(l.slice(2)));
			log.push(`pc${id} remote ${d?.type} sdp [${cands.join(',') || 'no candidates'}]`);
			return setRemote(d);
		}) as typeof pc.setRemoteDescription;
		return pc;
	} as unknown as typeof RTCPeerConnection;
	Spy.prototype = Native.prototype;
	window.RTCPeerConnection = Spy;
}

/** What the page's peer connections did with ICE, from `keepPeerConnections`'s log. */
function iceReport(page: Page): Promise<string> {
	return page
		.evaluate(() => {
			const log = (window as unknown as { __ice?: string[] }).__ice ?? [];
			// The tail is what failed; a long run of retries would bury it.
			const mic = log.filter((l) => l.startsWith('mic:')).join('; ');
			const tail = log.length > 60 ? `${log.length} lines, last 60: ${log.slice(-60).join('; ')}` : log.join('; ') || 'no peer connections';
			return mic && log.length > 60 ? `${mic}; ${tail}` : tail;
		})
		.catch((e) => `unreadable (${(e as Error).message})`);
}

/** An init script: the page's first `n` offers fail to be set, as a loaded machine can make them (nightly 47274639830,
 *  where the guest's offer failed twice and the session never connected). `window.__offersFailed` counts them. */
function failFirstOffers(n: number) {
	const proto = window.RTCPeerConnection?.prototype;
	if (!proto) return;
	const set = proto.setLocalDescription as (this: RTCPeerConnection, d?: RTCLocalSessionDescriptionInit) => Promise<void>;
	const w = window as unknown as { __offersFailed: number };
	w.__offersFailed = 0;
	proto.setLocalDescription = function (this: RTCPeerConnection, d?: RTCLocalSessionDescriptionInit) {
		// An implicit description in the stable state is an offer; an answer is set from have-remote-offer.
		if (w.__offersFailed < n && this.signalingState === 'stable' && (!d || d.type === 'offer')) {
			w.__offersFailed++;
			return Promise.reject(new DOMException('the offer could not be set (injected)', 'OperationError'));
		}
		return set.call(this, d);
	} as typeof proto.setLocalDescription;
}

const rail = (page: Page, n: number) => page.locator('nav[aria-label="Slide navigator"] button[data-unit]').nth(n);
const press = (item: ReturnType<Page['locator']>) => item.evaluate((el: HTMLElement) => el.click());
const openNotesOfTwo = async (page: Page) => {
	await rail(page, 1).click();
	await openSlideSettings(page);
	await openSection(page, CHROME.slideTab.notes);
};

/** Two browsers in one live session: the host starts it with DECK (or `fault.deck`), the guest knocks, the host admits.
 *  `offerFailures` makes each page's first offers fail (`failFirstOffers`): which side offers depends on the two
 *  peers' random ids, so both sides carry it. */
async function liveSession(
	browser: Browser,
	info: TestInfo,
	fault: { offerFailures?: number; deck?: string; viewer?: boolean } = {},
	setup?: (ctx: BrowserContext, role: 'host' | 'guest') => Promise<void>,
): Promise<Pair> {
	const relay = localRelay();
	// The project's own box: WebKit runs at the tablet box its project exists for.
	// WebKit, like Firefox, hides a page's addresses behind mDNS names unless it is capturing, and from Playwright 1.65.1
	// (WebKit build 2388) the two contexts here never resolve each other's names: the guest's lobby never came, 3 of 3
	// (build 2215 passed). A page that holds a microphone gets its real host candidates, so grant it and hold one.
	const webkit = browser.browserType().name() === 'webkit';
	const opts = {
		baseURL: info.project.use.baseURL,
		viewport: info.project.use.viewport ?? { width: 1440, height: 900 },
		...(webkit ? { permissions: ['microphone', 'camera'] } : {}),
	};
	const hctx = await browser.newContext(opts);
	const gctx = await browser.newContext(opts);
	open.push(hctx, gctx);
	await relay.attach(hctx);
	await relay.attach(gctx);
	// Keep every peer connection the pages make, so a failed connection can say why (below).
	for (const c of [hctx, gctx]) await c.addInitScript(keepPeerConnections);
	if (fault.offerFailures) for (const c of [hctx, gctx]) await c.addInitScript(failFirstOffers, fault.offerFailures);
	if (webkit || browser.browserType().name() === 'firefox') for (const c of [hctx, gctx]) await c.addInitScript(captureFakeMic);
	if (setup) {
		await setup(hctx, 'host');
		await setup(gctx, 'guest');
	}
	const host = await hctx.newPage();
	const guest = await gctx.newPage();

	await gotoStudio(host);
	const deck = fault.deck ?? DECK;
	await setEditorContent(host, deck);
	await expect.poll(() => sourceOf(host)).toBe(deck);
	await host.locator('nav[aria-label="Studio panels"] button[aria-label="Toggle Live"]').last().click();
	await host.locator('#live-start-name').fill('Host');
	await host.getByRole('button', { name: 'Start live session' }).click();
	await expect(host.getByText('In this session (1/4)')).toBeVisible({ timeout: 30_000 });
	if (fault.viewer) {
		await host.getByRole('button', { name: 'Link permission' }).click();
		await host.getByRole('menuitem', { name: 'Can view' }).click();
	}
	const link = await host.locator('input[aria-label="Invite link"]').inputValue();
	expect(link, 'witness: the panel shows an invite link').toContain('#live=');

	// The guest boots the Studio once for its seeded settings, then opens the link.
	await gotoStudio(guest);
	await guest.goto('about:blank');
	await guest.goto(link);
	await guest
		.locator('#live-lobby-name')
		.fill('Guest', { timeout: 60_000 })
		.catch(async (e) => {
			// The guest never reached the host. Name what each side's ICE did, so a red run on a CI
			// runner explains itself instead of needing another round to find out.
			throw new Error(`${(e as Error).message}\n  host ICE: ${await iceReport(host)}\n  guest ICE: ${await iceReport(guest)}${launched.length ? `\n  Firefox log:\n    ${mozLogTail()}` : ''}`);
		});
	await guest.getByRole('button', { name: 'Ask to join' }).click();
	await host.locator('button[aria-label="Admit Guest"]').click({ timeout: 30_000 });
	await guest.locator('[data-live-pill]').waitFor({ timeout: 30_000 });
	// A session ends the deck's last line, so that a word typed there and a slide put in after it are two places.
	await expect.poll(() => sourceOf(guest), { message: 'the guest never received the deck', timeout: 30_000 }).toBe(deck.replace(/\n*$/, (end) => end || '\n'));
	/** One more person, let in the same way. */
	const third = async () => {
		const c = await browser.newContext(opts);
		open.push(c);
		await relay.attach(c);
		if (webkit || browser.browserType().name() === 'firefox') await c.addInitScript(captureFakeMic);
		if (setup) await setup(c, 'guest');
		const page = await c.newPage();
		await gotoStudio(page);
		await page.goto('about:blank');
		await page.goto(link);
		await page.locator('#live-lobby-name').fill('Third', { timeout: 60_000 });
		await page.getByRole('button', { name: 'Ask to join' }).click();
		await host.locator('button[aria-label="Admit Third"]').click({ timeout: 30_000 });
		await page.locator('[data-live-pill]').waitFor({ timeout: 30_000 });
		await expect.poll(() => sourceOf(page), { message: 'the third person never received the deck', timeout: 30_000 }).toBe(await sourceOf(host));
		return page;
	};
	return { host, guest, relayed: () => relay.events, third };
}

/**
 * Put the caret at the end of slide `i`'s body in Compose, the way an author clicks there. The click focuses the editor,
 * and ProseMirror's focus handler then writes its own selection back over a native one it has not read yet: under load
 * that 20 ms timer ran 52 ms late, after End and Shift+Home, so "Gone" went in at the end of the paragraph instead of
 * replacing it (nightly run 43712760849). `editorFocusSettled` waits out that timer and ProseMirror's 200 ms
 * focus-reset check, `pressSettled` for each key's `selectionchange` (studio-fixture.ts;
 * engineering/gotchas/studio-playground.md, the Compose e2e entry).
 */
async function caretInCompose(page: Page, i: number): Promise<void> {
	await page.locator('.cs-host .cs-slide').nth(i).locator('p').last().click();
	await editorFocusSettled(page);
	await pressSettled(page, 'End');
}

async function openCompose(page: Page): Promise<void> {
	await page.getByRole('button', { name: 'Compose — rich editor', exact: true }).first().click();
	await page.locator('.cs-host .ProseMirror').waitFor();
	await page.locator('.cs-host .cs-slide').nth(2).waitFor();
}

/** The deck as Source shows it. `sourceOf` reads the first saved deck, which can be another one once there are two. */
const shown = (page: Page) =>
	page.locator('.cm-content').evaluate((el) => {
		const copy = el.cloneNode(true) as HTMLElement;
		for (const w of copy.querySelectorAll('[contenteditable="false"], .cm-ySelectionCaret')) w.remove();
		return [...copy.querySelectorAll('.cm-line')].map((l) => l.textContent).join('\n');
	});
async function bothShow({ host, guest }: Pair, want: (s: string) => boolean, message: string): Promise<void> {
	for (const [who, page] of [['host', host], ['guest', guest]] as const) await expect.poll(async () => want(await shown(page)), { message: `${who}: ${message}`, timeout: 20_000 }).toBe(true);
}

/** Source open, and the caret at the end of the line that reads `line`. The view can still scroll to the current slide as it
 *  opens, under a click already aimed: the click counts once the caret is on the line. */
async function caretInSource(page: Page, line: string): Promise<void> {
	await page.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
	await expect(async () => {
		await page.locator('.cm-line', { hasText: line }).click();
		await page.keyboard.press('End');
		await expect(page.locator('.cm-activeLine')).toHaveText(line, { timeout: 1000 });
	}).toPass({ timeout: 20_000 });
}

/** Decks in the deck list that a live session kept as a copy. */
const copiesIn = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('feybon-studio-deck-index') ?? '[]') as { title: string }[]).filter((d) => d.title.includes('(my copy)')).length);

/** A session with both people in Source, each at the end of a line of their own, and the letters each will type. */
async function twoInSource(browser: Browser, info: TestInfo) {
	const pair = await liveSession(await sessionBrowser(browser), info);
	await caretInSource(pair.host, 'Body two.');
	await caretInSource(pair.guest, 'Body three.');
	return { pair, ...pair, upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', lower: 'zyxwvutsrqponmlkjihgfedcba' };
}

/** Both pages hold `want` (the change crossed the session both ways). */
async function bothHold(pair: Pair, want: (s: string) => boolean, message: string): Promise<void> {
	await expect.poll(async () => want(await sourceOf(pair.host)), { message: `host: ${message}`, timeout: 20_000 }).toBe(true);
	await expect.poll(async () => want(await sourceOf(pair.guest)), { message: `guest: ${message}`, timeout: 20_000 }).toBe(true);
}

// A session whose first offers fail must still connect. Trystero 0.26.0 left a relay marked "offer pending" when the
// offer failed, so every later announcement from the host was ignored and the guest sat on "Nobody answered" for good
// (nightly 47274639830: two failed offers, then 58 s of nothing). docs/patches/@trystero-p2p+core+0.26.0.patch clears
// the mark, as 0.27.0 does; the other side's next announcement then brings a fresh offer from whichever side offers.
const OFFER_FAILURES = 10;
// One describe per tag, as below: desktop runs the @gecko one (its grepInvert drops a title that names @webkit).
for (const tag of ['@gecko', '@webkit-tablet']) test.describe(`joining a live session ${tag}`, () => {
	test.describe.configure({ timeout: 180_000 });
	// As the Filo describes below: Firefox on CI runs in the nightly's firefox-webrtc job.
	test.skip(({ browserName }) => browserName === 'firefox' && !!process.env.CI && !process.env.FILO_FIREFOX_WEBRTC, 'Firefox on CI runs in the firefox-webrtc job (followups.d/2959-p3-firefox-live-e2e-on-the-bare-runner.md)');
	test('a guest still joins when the first offers fail, on the next announcement', async ({ browser }, info) => {
		// Ten: each of Trystero's five relays (`defaultRedundancy`) meets a failed offer and its one retry, so on 0.26.0
		// unpatched every relay is left marked and nothing is left to recover through, as on the nightly (five errors).
		const pair = await liveSession(await sessionBrowser(browser), info, { offerFailures: OFFER_FAILURES });
		const failed = (p: Page) => p.evaluate(() => (window as unknown as { __offersFailed: number }).__offersFailed);
		expect(Math.max(await failed(pair.host), await failed(pair.guest)), 'witness: the offering side used up every failure, then connected').toBe(OFFER_FAILURES);
	});
});

for (const tag of ['@gecko', '@webkit-tablet']) test.describe(`Filo in a live session ${tag}`, () => {
	// Two Studios boot and a session connects before the first step: more than the 60 s default.
	test.describe.configure({ timeout: 180_000 });
	// Firefox on CI runs in the nightly's `firefox-webrtc` job, inside Playwright's container: on the
	// bare GitHub runner Firefox finds no network address for WebRTC (followups.d/2959-p3-firefox-live-e2e-on-the-bare-runner.md), so the
	// main suite's Firefox run hands this spec to that job instead of failing every night.
	test.skip(({ browserName }) => browserName === 'firefox' && !!process.env.CI && !process.env.FILO_FIREFOX_WEBRTC, 'Firefox on CI runs in the firefox-webrtc job (followups.d/2959-p3-firefox-live-e2e-on-the-bare-runner.md)');

	// With someone else there, Delete keeps the menu open and asks: the focus has to survive that step, then leave with the menu.
	test('Delete by keyboard asks first, and the focus ends on the current slide', async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host } = pair;
		const strip = host.locator('nav[aria-label="Slide navigator"]');
		await strip.locator('button[data-unit="2"]').focus();
		await host.keyboard.press('ArrowLeft');
		await expect(strip.locator('button[data-unit="1"]')).toBeFocused();
		await host.keyboard.press('Shift+F10');
		await expect(host.locator('[data-strip-menu-content] [data-strip-action="new-after"]')).toBeFocused();
		const del = host.locator('[data-strip-menu-content] [data-strip-action="delete"]');
		await del.focus();
		await host.keyboard.press('Enter');
		await expect(del).toContainText('Confirm Delete');
		await expect(del).toBeFocused();
		await host.keyboard.press('Enter');
		await expect(del).toBeHidden();
		await bothHold(pair, (s) => !s.includes('# Two') && s.includes('# Three'), 'the delete crossed');
		// Slide Three took the deleted slide's place, and the strip answers the next key.
		const current = strip.locator('button[aria-current="true"]');
		await expect(current).toHaveAttribute('data-unit', '1');
		await expect(current).toBeFocused();
		await host.keyboard.press('ArrowLeft');
		await expect(strip.locator('button[data-unit="0"]')).toBeFocused();
	});

	test('a settings write is undone by the person who made it, past a newer edit of the other person', async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		expect(pair.relayed(), 'witness: the session signaled through the local relay').toBeGreaterThan(0);

		// The host renames the deck: a settings write, through the settings funnel to the shared text.
		// Rename is an inline field in the header since #4263 (5eab79e), no longer a browser prompt: type the name, Enter keeps it.
		await host.locator('header').getByRole('button', { name: /^Live deck/ }).first().click();
		await host.getByRole('menuitem', { name: /^Rename/ }).click();
		await host.getByRole('textbox', { name: 'Deck name' }).fill('Renamed live');
		await host.getByRole('textbox', { name: 'Deck name' }).press('Enter');
		await bothHold(pair, (s) => s.includes('# Renamed live'), 'the rename crossed');

		// Then the guest edits, so the guest's change is the NEWEST in the deck: an undo that took
		// anyone's newest change would take this one. One insert, one transaction, so the undo
		// manager's 500 ms capture window cannot split it on a slow runner.
		// The Markdown editor's undo is what this case is about: in the `compose-default` project, open Source first.
		await toSourceIfCompose(guest);
		await guest.locator('.cm-content').first().click();
		await guest.keyboard.press('ControlOrMeta+End');
		await guest.keyboard.insertText('\nGuest line.');
		await bothHold(pair, (s) => s.includes('Guest line.') && s.includes('# Renamed live'), 'the guest edit crossed');

		// The chord with focus on the Studio chrome (the Deck scope launcher, outside every editor):
		// the session's undo takes back the host's rename, and the guest's newer edit stays.
		const launcher = host.locator('nav[aria-label="Studio panels"]').getByRole('button', { name: 'Deck scope' }).first();
		await launcher.focus();
		expect(await host.evaluate(() => !!document.activeElement?.closest('nav[aria-label="Studio panels"]') && !document.activeElement?.closest('[data-filo-owned]')), 'witness: focus is on the chrome, outside every editor').toBe(true);
		await undoChord(host);
		await bothHold(pair, (s) => s.includes('# Live deck') && !s.includes('Renamed live') && s.includes('Guest line.'), "the host's undo took the wrong change");

		// The guest's undo takes its own edit, and never the host's rename back.
		await guest.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
		await undoChord(guest);
		await bothHold(pair, (s) => s === DECK, "the guest's undo did not restore the deck");
	});

		// A co-editor's change reaches a Compose that has the caret at once: it used to be held until blur, and the author's
		// next keystroke superseded it, so both sides lost the other person's words (the trio's red team and inversion).
		test("a guest typing in Compose keeps the host's edit that arrived meanwhile", async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		await openCompose(host);
		await openCompose(guest);
		await caretInCompose(guest, 0);
		await caretInCompose(host, 2);
		await host.keyboard.insertText(' HOSTFIRST');
		await bothHold(pair, (s) => s.includes('Body three. HOSTFIRST'), 'the host edit crossed');
		await guest.keyboard.insertText(' GUESTNEXT');
		await bothHold(pair, (s) => s.includes('HOSTFIRST') && s.includes('GUESTNEXT'), "the guest's typing dropped the host's edit");
		await expect(guest.locator('.cs-host .cs-slide').nth(2), "the guest's Compose shows the host's edit").toContainText('HOSTFIRST');
	});

	// Both people typing at the same moment, letter by letter. A key goes into the shared text as it is typed, on a text the
	// other person may just have changed, so every letter must arrive once and each person's letters stay in their order.
	test('two people typing at once in Compose, in one paragraph and then in two slides, lose and double nothing', async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		await openCompose(host);
		await openCompose(guest);
		const [upper, lower] = ['ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'zyxwvutsrqponmlkjihgfedcba'];
		const typed = (s: string, slide: number, letters: string) => {
			const line = s.split('\n\n---\n\n')[slide]?.split('\n').at(-1) ?? '';
			const added = line.slice(line.indexOf('.') + 1);
			return [...added].filter((c) => letters.includes(c)).join('');
		};
		await caretInCompose(host, 0);
		await caretInCompose(guest, 0);
		await Promise.all([host.keyboard.type(upper, { delay: 25 }), guest.keyboard.type(lower, { delay: 25 })]);
		await bothHold(pair, (s) => typed(s, 0, upper) === upper && typed(s, 0, lower) === lower, 'one paragraph: a letter was lost, doubled or moved');

		await caretInCompose(host, 1);
		await caretInCompose(guest, 2);
		await Promise.all([host.keyboard.type(upper, { delay: 25 }), guest.keyboard.type(lower, { delay: 25 })]);
		await bothHold(pair, (s) => s.includes(`Body two.${upper}`) && s.includes(`Body three.${lower}`), 'two slides: a letter was lost, doubled or moved');

		// Each person's undo takes their own letters, from both places, and never the other's.
		// Slow typing splits into more undo steps, one a letter at most, and the letters of both people can stand mixed. So
		// press until none of the host's is left. Every press must take some away; the live text shows it, the saved one lags.
		const left = () => host.evaluate(() => (window as unknown as { __feybonFiloProbe: () => { source: string } }).__feybonFiloProbe().source).then((s) => typed(s, 0, upper).length + typed(s, 1, upper).length);
		for (let n = await left(); n > 0; n = await left()) {
			await undoChord(host);
			await expect.poll(left, { message: `an undo took none of the host's ${n} letters`, timeout: 20_000 }).toBeLessThan(n);
		}
		await bothHold(pair, (s) => typed(s, 0, upper) === '' && typed(s, 0, lower) === lower && s.includes(`Body three.${lower}`), "the host's undo took the wrong letters");
	});

	// One person deletes most of the paragraph's first word while the other types at its end: those letters go, every typed letter stays.
	// Then the guest types in Source, which writes the shared text itself, while the host types in Compose.
	test('deleting beside a co-editor who is typing, and Compose beside Source, lose and double nothing', async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info, { deck: DECK.replace('Body one.', 'Extraordinary start.') });
		const { host, guest } = pair;
		const [upper, lower] = ['ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'zyxwvutsrqponmlkjihgfedcba'];
		await openCompose(host);
		await openCompose(guest);
		await caretInCompose(guest, 0);
		await caretInCompose(host, 0);
		await pressSettled(host, 'Home');
		const erase = async () => {
			for (let i = 0; i < 'Extraordinar'.length; i++) await host.keyboard.press('Delete', { delay: 40 });
		};
		await Promise.all([erase(), guest.keyboard.type(lower, { delay: 25 })]);
		await bothHold(pair, (s) => s.includes(`# Live deck\n\ny start.${lower}\n\n---`), 'a deleted letter came back, or a typed one was lost');

		await guest.getByRole('button', { name: 'Markdown source', exact: true }).first().click();
		await guest.locator('.cm-line', { hasText: 'Body two.' }).click();
		await guest.keyboard.press('End');
		await caretInCompose(host, 1);
		await Promise.all([host.keyboard.type(upper, { delay: 25 }), guest.keyboard.type(lower, { delay: 25 })]);
		const kept = (s: string, letters: string) => {
			const line = s.split('\n').find((l) => l.startsWith('Body two.')) ?? '';
			return [...line.slice('Body two.'.length)].filter((c) => letters.includes(c)).join('');
		};
		await bothHold(pair, (s) => kept(s, upper) === upper && kept(s, lower) === lower, 'Compose beside Source: a letter was lost, doubled or moved');
	});

	// #4759: on a machine that can't keep up, React refuses a redraw ("Maximum update depth exceeded") inside the editor's own
	// update. CodeMirror then switched off the plugin that ties the editor to the session: that person typed alone, and
	// their old text deleted the other person's letters. The e2e build's hook makes one such redraw fail, on any machine.
	for (const at of ['typing', 'my presence']) test(`a redraw that fails while two people type in Source (${at}) loses and doubles nothing`, async ({ browser }, info) => {
		const { pair, host, guest, upper, lower } = await twoInSource(browser, info);
		await host.evaluate((x) => {
			(window as unknown as { __feybonFailDraw?: string }).__feybonFailDraw = x;
		}, at);
		await Promise.all([host.keyboard.type(upper, { delay: 40 }), guest.keyboard.type(lower, { delay: 40 })]);
		expect(await host.evaluate(() => (window as unknown as { __feybonFailDraw?: string }).__feybonFailDraw), 'the redraw never failed').toBeUndefined();
		await bothHold(pair, (s) => s.includes(`Body two.${upper}\n`) && s.includes(`Body three.${lower}`), 'a letter was lost or doubled');
		// The host's editor is still tied to the session both ways: a delete, a word typed over, and the guest's next letters.
		for (let i = 0; i < 3; i++) await host.keyboard.press('Backspace');
		await host.keyboard.type('!');
		await guest.keyboard.type('?');
		await bothHold(pair, (s) => s.includes(`Body two.${upper.slice(0, -3)}!\n`) && s.includes(`Body three.${lower}?`), 'the editor was cut off from the session');
		await expect(host.locator('.cm-line', { hasText: 'Body three.' })).toContainText(`${lower}?`);
	});

	// The same fault with nothing to catch it, so CodeMirror does switch the plugin off: the editor starts again from the
	// session by itself, the person goes on typing, and every letter is in the deck.
	test('a Source editor cut off from the session starts again, and nobody loses a letter', async ({ browser }, info) => {
		const { pair, host, guest, upper, lower } = await twoInSource(browser, info);
		await host.locator('.cm-editor').evaluate((el) => el.setAttribute('data-first', ''));
		await host.evaluate(() => {
			(window as unknown as { __feybonFailDraw?: string }).__feybonFailDraw = 'link';
		});
		await Promise.all([host.keyboard.type(upper, { delay: 40 }), guest.keyboard.type(lower, { delay: 40 })]);
		await expect(host.locator('.cm-editor[data-first]'), 'the editor was never built again').toHaveCount(0);
		await host.keyboard.type('!');
		await bothShow(pair, (s) => s.includes(`Body two.${upper}!\n`) && s.includes(`Body three.${lower}`), 'a letter was lost, doubled or moved');
		expect(await copiesIn(host), 'a copy was made').toBe(0);
	});

	// What is typed between the cut and the new editor: put in by hand here, in one task, so it is there on any machine. It
	// goes into the deck. When it can't (made to fail here), it is a deck of its own, or, when that fails too, behind a button.
	for (const how of ['goes into the deck', 'is a deck of its own when it cannot', 'waits behind a button when no copy can be saved']) test(`what is typed in a cut-off editor ${how}`, async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		const inDeck = how === 'goes into the deck';
		const full = how.startsWith('waits');
		await caretInSource(host, 'Body two.');
		await host.evaluate(async ([inDeck, full]) => {
			const w = window as unknown as { __feybonFailDraw?: string; __copied?: string };
			Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => void (w.__copied = t) } });
			// Each fails once, in this order: the link, putting the typing into the deck, saving a copy of it.
			const faults = ['link', ...(inDeck ? [] : ['cut']), ...(full ? ['copy'] : [])];
			Object.defineProperty(w, '__feybonFailDraw', { configurable: true, get: () => faults[0], set: () => void faults.shift() });
			for (const c of 'QRS') {
				document.execCommand('insertText', false, c);
				for (let i = 0; i < 5; i++) await Promise.resolve(); // the editor reads each letter; the new editor waits for a task of its own
			}
		}, [inDeck, full]);
		if (!inDeck && !full) await expectNotice(host, /It’s in a copy/);
		await caretInSource(guest, 'Body three.');
		await guest.keyboard.type('T');
		await host.keyboard.type('!'); // at the same place, with no click
		// Every letter once: what went into a copy, or behind the button, is not in the deck as well.
		const typed = (s: string) => (s.match(/[QRS]/g) ?? []).join('');
		await bothShow(pair, (s) => s.includes(inDeck ? 'Body two.QRS!\n' : 'Body two.Q!\n') && s.includes('Body three.T') && typed(s) === (inDeck ? 'QRS' : 'Q'), 'a letter was lost or doubled');
		if (full) {
			await pressNotice(host, /didn’t reach the session\. Copy it now/, 'Copy my text');
			await expect.poll(() => host.evaluate(() => (window as unknown as { __copied?: string }).__copied ?? '')).toContain('Body two.QRS');
		}
		expect(await copiesIn(host)).toBe(inDeck || full ? 0 : 1);
		if (inDeck || full) return;
		await host.reload();
		await deckSwitcher(host).click();
		await host.getByRole('menuitem').filter({ hasText: '(my copy)' }).first().click();
		await host.getByRole('button', { name: 'End session', exact: true }).click(); // the session went on after the reload
		await expect(host.locator('.cm-content'), 'the copy lacks what was typed').toContainText('Body two.QRS');
	});

	// The same, while the guest is mid-composition with an IME (Japanese, Chinese, Korean input): Compose cannot rebuild its
	// document then, so it holds the host's change, and the composed text used to replace it when the composition ended.
	// Chromium only: the composition is driven through CDP (`Input.imeSetComposition`), which WebKit and Gecko do not offer.
	test("a guest composing with an IME in Compose keeps the host's edit that arrived meanwhile", async ({ browser, browserName }, info) => {
		test.skip(browserName !== 'chromium', 'IME composition is driven through the Chrome DevTools Protocol');
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		await openCompose(host);
		await openCompose(guest);
		await caretInCompose(guest, 0);
		await caretInCompose(host, 2);
		const ime = await guest.context().newCDPSession(guest);
		await ime.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
		await expect(guest.locator('.cs-host .cs-slide').first(), 'the composition is on the page').toContainText('に');
		await host.keyboard.insertText(' HOSTMID');
		await expect.poll(() => host.evaluate(() => document.querySelector('.cs-host')?.textContent ?? ''), { message: 'the host edit landed' }).toContain('HOSTMID');
		// The guest's session copy has the host's words while the composition is still open; then it commits.
		await ime.send('Input.imeSetComposition', { text: 'にほ', selectionStart: 2, selectionEnd: 2 });
		await ime.send('Input.insertText', { text: 'にほん' });
		await bothHold(pair, (s) => s.includes('Body three. HOSTMID') && s.includes('にほん'), "the guest's composition dropped the host's edit");
		await expect(guest.locator('.cs-host .cs-slide').nth(2), "the guest's Compose shows the host's edit").toContainText('HOSTMID');
		await expect(guest.locator('.cs-host .cs-slide').first(), "the guest's Compose keeps the composed text").toContainText('にほん');
	});

	// When the two edits overlap, the merge cannot be placed, and Compose refuses the author's change the way the session
	// refuses one (live-controller.ts): the co-editor's change stays on both sides, and the author is told. Before, the
	// author's text won and the co-editor's change was erased without a word. Here the guest's composition reaches the
	// session, the host then replaces that whole paragraph, and the guest's IME turns its character into another: an edit
	// to text the host has already replaced.
	test('an IME edit Compose cannot place on a co-editor\'s change is refused with a notice, and theirs stays', async ({ browser, browserName }, info) => {
		test.skip(browserName !== 'chromium', 'IME composition is driven through the Chrome DevTools Protocol');
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		await openCompose(host);
		await openCompose(guest);
		await caretInCompose(guest, 0);
		const ime = await guest.context().newCDPSession(guest);
		await ime.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
		await bothHold(pair, (s) => s.includes('Body one.に'), "the guest's composing character crossed");
		await caretInCompose(host, 0);
		await pressSettled(host, 'Shift+Home');
		await host.keyboard.insertText('Gone');
		await bothHold(pair, (s) => s.includes('# Live deck\n\nGone') && !s.includes('Body one'), 'the host replaced the paragraph');
		await ime.send('Input.imeSetComposition', { text: 'ニ', selectionStart: 1, selectionEnd: 1 });
		await ime.send('Input.insertText', { text: 'ニ' });
		await expectNotice(guest, 'Your change clashed with another edit', { timeout: 20_000 });
		await bothHold(pair, (s) => s.includes('# Live deck\n\nGone') && !s.includes('ニ') && !s.includes('Body one'), "the host's change did not survive the refused edit");
		await expect(guest.locator('.cs-host .cs-slide').first(), "the guest's Compose shows the host's change").toContainText('Gone');
	});

	// THE EMPTY STATE THROUGH A REFUSED MERGE (engineering/decisions/2026-11-17-compose-empty-deck.md §4). Compose's empty
	// flag follows the text its editor shows, not the deck it is handed: while the guest's composition is held, the host
	// empties the deck, and the guest's editor still shows text, so its start grid must stay hidden; when the refused edit
	// settles and the host's empty deck lands, the grid must appear. A flag that followed the deck put the grid over the
	// guest's composing text.
	test('a refused edit while the co-editor empties the deck: the start grid follows what the editor shows', async ({ browser, browserName }, info) => {
		test.skip(browserName !== 'chromium', 'IME composition is driven through the Chrome DevTools Protocol');
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		await openCompose(guest);
		await caretInCompose(guest, 0);
		const grid = guest.locator('[data-start-grid]');
		const ime = await guest.context().newCDPSession(guest);
		await ime.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
		await bothHold(pair, (s) => s.includes('Body one.に'), "the guest's composing character crossed");
		// The host empties the whole deck in Source while the guest is still composing.
		await setEditorContent(host, '');
		// On BOTH sides before the guest's next keystroke, as the test above waits. With only the host's side checked, a
		// keystroke that beats the empty deck to the guest is an ordinary edit, not a refused one, and no notice comes: the
		// likely cause of the 1 failure in 10 repeats on PR 3288, whose error that run did not keep.
		await bothHold(pair, (s) => s === '', 'the host emptied the deck');
		// Held for the composition: the guest's deck is empty, but its editor still shows its text, so no start grid over it.
		await expect(guest.locator('.cs-host .cs-slide').first(), 'the guest still sees its composing text').toContainText('に');
		await expect(grid, 'the start grid appeared over the guest\'s composing text').toBeHidden();
		// The guest's IME turns its character into another: an edit to text the host has removed, refused.
		await ime.send('Input.imeSetComposition', { text: 'ニ', selectionStart: 1, selectionEnd: 1 });
		await ime.send('Input.insertText', { text: 'ニ' });
		await expectNotice(guest, 'Your change clashed with another edit', { timeout: 20_000 });
		// Settled: the guest's editor now shows the host's empty deck, so the start grid is up and the slide bar is not.
		// (The guest's saved deck was already empty above, so it proves nothing here.)
		await expect(guest.getByRole('region', { name: 'Start your deck' }), 'the start grid did not come back with the empty deck').toBeVisible({ timeout: 20_000 });
		await expect(guest.locator('.cs-slide-bar').first()).toBeHidden();
	});

		test("Compose's pill undoes each person's own edit, and only theirs", async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		await openCompose(host);
		await openCompose(guest);

		await caretInCompose(host, 2);
		await host.keyboard.insertText(' HOSTPILL');
		await bothHold(pair, (s) => s.includes('Body three. HOSTPILL'), 'the host edit crossed');
		await caretInCompose(guest, 0);
		await guest.keyboard.insertText(' GUESTPILL');
		await bothHold(pair, (s) => s.includes('Body one. GUESTPILL') && s.includes('HOSTPILL'), 'the guest edit crossed');

		// The host's pill: its own edit goes on both sides, the guest's stays.
		await caretInCompose(host, 2);
		const hostUndo = studioUndo(host);
		await expect(hostUndo, 'the pill offers Undo in a session').toBeEnabled();
		await hostUndo.click();
		await bothHold(pair, (s) => !s.includes('HOSTPILL') && s.includes('GUESTPILL'), "the host's pill undid the wrong edit");
		await expect(host.locator('.cs-host .cs-slide').nth(2), 'Compose shows the undo at once').not.toContainText('HOSTPILL');

		// The host edits again, so the HOST's change is now the newest. The guest's pill takes the
		// guest's own edit, past it.
		await caretInCompose(host, 2);
		await host.keyboard.insertText(' HOSTAGAIN');
		await bothHold(pair, (s) => s.includes('HOSTAGAIN') && s.includes('GUESTPILL'), 'the second host edit crossed');
		await caretInCompose(guest, 0);
		await studioUndo(guest).click();
		await bothHold(pair, (s) => !s.includes('GUESTPILL') && s.includes('HOSTAGAIN'), "the guest's pill undid the wrong edit");
		await expect(guest.locator('.cs-host .cs-slide').first()).not.toContainText('GUESTPILL');

		// The host's pill once more, and the deck is back where the session started.
		await caretInCompose(host, 2);
		await studioUndo(host).click();
		await bothHold(pair, (s) => s === DECK, "the host's second undo did not restore the deck");
	});
});

// A MEMBER FOLLOWING THE PRESENTER'S VOICE (§6 rule 7 of the live note): their Present reads in the presenter's voice
// (the room voice), never their own. On the first read, the read chooses its voice only after OpenRouter's speech
// catalog answers (`normalizeVoiceSelection`), while the pill's "selected voice" already reads the member's OWN voice,
// ready. In that window the pill named the member's voice ("Bella · OpenRouter") for a read that was going to speak in
// the presenter's (#3823). Holding the member's speech catalog holds the window open, so the order is forced.
const OR_KEY = fakeKey('sk-or-v1-', 'e2e-live-room-voice-0a0a');
const OR_VOICE = JSON.stringify({ v: 1, last: {}, source: 'cloud', provider: 'openrouter', model: 'hexgrad/kokoro-82m', voice: 'af_bella' });
const TTS_MODELS = { data: [{ id: 'hexgrad/kokoro-82m', name: 'Kokoro', pricing: { prompt: '0.0000006', completion: '0' }, architecture: { input_modalities: ['text'], output_modalities: ['speech'] }, supported_voices: ['af_heart', 'af_bella'] }] };

test.describe('Present in a live session', () => {
	test.describe.configure({ timeout: 180_000 });
	test("a following member's first read says Presenter, not the member's own voice, before it has chosen", async ({ browser }, info) => {
		let releaseCatalog = () => {};
		const held = new Promise<void>((r) => {
			releaseCatalog = r;
		});
		const pair = await liveSession(browser, info, {}, async (ctx, role) => {
			// Both have an OpenRouter key (mocked, HARD RULE #24) and its voice selected: the host's makes the room's clips,
			// and the guest's is the own voice the pill must not name.
			await ctx.addInitScript(
				([k, sel]) => {
					if (sessionStorage.getItem('room-voice-seeded')) return;
					localStorage.setItem('feybon-db-or-key', k);
					localStorage.setItem('feybon-studio-voice-selection', sel);
					sessionStorage.setItem('room-voice-seeded', '1');
				},
				[OR_KEY, OR_VOICE] as const,
			);
			await ctx.route('https://openrouter.ai/**', async (route) => {
				const url = route.request().url();
				if (role === 'guest' && /output_modalities=speech/.test(url)) await held;
				if (url.includes('/audio/speech')) return route.fulfill({ status: 500, body: 'mock: no audio' });
				if (/\/api\/v1\/(auth\/)?key(\?|$)/.test(url)) return route.fulfill({ status: 200, contentType: 'application/json', body: '{"data":{"usage":0,"limit":null}}' });
				return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(url.includes('/models') ? TTS_MODELS : { data: [] }) });
			});
		});
		const { host, guest } = pair;
		// The guest's page clock is ours (installed running), and it is paused before Play below: a read waits at most
		// PREPARE_WAIT_MS (2.5 s, read-aloud.ts) for its voice, and that give-up must not end the held window early.
		await guest.clock.install();

		// The host presents to everyone (from the Live panel; that opens the host's Present) and turns its voice on: the
		// guest's Present opens on the room.
		await host.getByRole('button', { name: 'Session options' }).click();
		await host.locator('[data-live-present-all]').click();
		const hostVoice = host.getByRole('dialog', { name: 'Present' }).getByRole('button', { name: /^Narration (on|off)/ });
		if ((await hostVoice.getAttribute('aria-pressed')) !== 'true') await hostVoice.click();
		await expect(hostVoice).toHaveAttribute('aria-pressed', 'true');

		const dialog = guest.getByRole('dialog', { name: 'Present' });
		const voice = dialog.getByRole('button', { name: /^Narration (on|off)/ });
		// Every label the pill shows, in order, from before the guest turns the voice on.
		await guest.evaluate(() => {
			const w = window as unknown as { __pill: string[] };
			w.__pill = [];
			const note = () => {
				const pill = [...document.querySelectorAll('button')].find((b) => /^Narration (on|off)/.test(b.getAttribute('aria-label') ?? ''));
				// The button's NAME is fixed ("Narration"); the voice it speaks in rides in `data-voice-status`.
				const label = pill?.getAttribute('data-voice-status') ?? '';
				if (w.__pill[w.__pill.length - 1] !== label) w.__pill.push(label);
			};
			note();
			new MutationObserver(note).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
		});
		const labels = () => guest.evaluate(() => (window as unknown as { __pill: string[] }).__pill.join(' | '));
		// The room voice reaches the guest (the Voice button is enabled only then). Turning it on starts the member's first
		// read (the presentation is already playing), with the page clock paused.
		await expect(voice, 'the room voice reached the guest').toBeEnabled({ timeout: 30_000 });
		await guest.clock.pauseAt(await guest.evaluate(() => Date.now() + 1000));
		if ((await voice.getAttribute('aria-pressed')) !== 'true') await voice.click();
		await expect(voice).toHaveAttribute('aria-pressed', 'true');
		// The read waits on the held catalog and has not chosen: the pill names the presenter's voice.
		await expect.poll(labels, { timeout: 30_000, message: "the pill named the presenter while the member's first read had not chosen" }).toMatch(/Presenter$/);
		releaseCatalog();
		await expect.poll(labels, { timeout: 30_000 }).toMatch(/Presenter$/);
		expect(await labels(), "the pill never named the member's own voice").not.toMatch(/Bella/);
	});
});

// A render the Studio committed before a guest's bind, whose effect reaches the live controller only after it: a loaded
// machine gives that race now and then (the pill flake: 7 of 64 at 4 workers with 4 CPU burners), and these tests force
// it. The e2e build's feed hold (use-live-session.ts, `holdFeed`; absent from production builds) keeps each render's feed
// to the controller pending until the next render's, as React keeps a commit's effects until its next commit, so the feed
// pending when the bind lands always reaches the controller after it.
const holdFeed = () => {
	(window as unknown as { __feybonLiveFeedHold?: boolean }).__feybonLiveFeedHold = true;
};
const heldRenders = (page: Page) => page.evaluate(() => (window as unknown as { __feybonLiveFeedHeld?: number }).__feybonLiveFeedHeld ?? 0);
const releaseFeed = (page: Page) => page.evaluate(() => (window as unknown as { __feybonLiveFeedRelease: () => void }).__feybonLiveFeedRelease());

for (const tag of ['@gecko', '@webkit-tablet']) test.describe(`a render from before a guest's bind, reaching the session after it ${tag}`, () => {
	test.describe.configure({ timeout: 180_000 });
	test.skip(({ browserName }) => browserName === 'firefox' && !!process.env.CI && !process.env.FILO_FIREFOX_WEBRTC, 'Firefox on CI runs in the firefox-webrtc job (followups.d/2959-p3-firefox-live-e2e-on-the-bare-runner.md)');
	test('does not take the guest out of the session it just joined', async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info, {}, async (ctx, role) => {
			if (role === 'guest') await ctx.addInitScript(holdFeed);
		});
		const { host, guest } = pair;
		expect(await heldRenders(guest), 'witness: renders from before the bind are held').toBeGreaterThan(0);
		await releaseFeed(guest);
		// Taken as a deck switch, the late render made the guest leave: the host's next edit would never reach it.
		await openCompose(host);
		await caretInCompose(host, 2);
		await host.keyboard.insertText(' AFTERBIND');
		await bothHold(pair, (s) => s.includes('Body three. AFTERBIND'), 'the host edit crossed after the late render');
		await expect(guest.locator('[data-live-pill]'), 'the guest is still in the session').toBeVisible();
		await expect(guest.getByText('You switched decks', { exact: false })).toHaveCount(0);
	});

	test("does not push a rejoining guest's older copy over the host's edit made while it was away", async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		const studio = new URL(guest.url());
		await guest.goto('about:blank');
		await openCompose(host);
		await caretInCompose(host, 2);
		await host.keyboard.insertText(' HOSTAWAY');
		await expect.poll(() => sourceOf(host)).toContain('HOSTAWAY');
		// The guest comes back to its linked deck, which still holds the copy from before it left.
		await guest.addInitScript(holdFeed);
		await guest.goto(`${studio.origin}${studio.pathname}`);
		await guest.locator('[data-live-pill]').waitFor({ timeout: 60_000 });
		await expect.poll(() => sourceOf(guest), { message: 'the guest bound the session text', timeout: 30_000 }).toContain('HOSTAWAY');
		expect(await heldRenders(guest), 'witness: renders from before the bind are held').toBeGreaterThan(0);
		// The late render carries the older copy, and the renders after it the shared deck. Pushed, the older copy deletes the
		// host's edit for everyone and the next render's text puts it back: a blip the end state hides. So watch the host's
		// editor for it.
		await host.evaluate(() => {
			const w = window as unknown as { __awayLost?: boolean };
			const el = document.querySelector('.cs-host');
			w.__awayLost = false;
			if (el) new MutationObserver(() => (w.__awayLost ||= !(el.textContent ?? '').includes('HOSTAWAY'))).observe(el, { subtree: true, childList: true, characterData: true });
		});
		await releaseFeed(guest);
		await bothHold(pair, (s) => s.includes('Body three. HOSTAWAY') && !s.includes('Body three. HOSTAWAY HOSTAWAY'), "the host's edit after the guest's late renders");
		expect(await host.evaluate(() => (window as unknown as { __awayLost?: boolean }).__awayLost), "the guest's older copy removed the host's edit, even for a moment").toBe(false);
	});
});

// A click made after a co-editor's change arrived and before the Studio drew it. The session once worked a click out from
// the last text drawn, so it typed the change again for everyone (#4630), and the Terms list wrote its rows over a term it
// did not show yet (#4654). That moment is a few milliseconds long, so the test holds it open: React asks for each render through a
// MessagePort, and a held port keeps the renders back until the click, whose own render brings everything.
const holdRenders = () => {
	const w = window as unknown as { __holdRenders?: boolean; __releaseRenders?: () => void };
	const post = MessagePort.prototype.postMessage;
	const held: (() => void)[] = [];
	MessagePort.prototype.postMessage = function (this: MessagePort, ...a: unknown[]) {
		if (w.__holdRenders && a[0] === null) held.push(() => Reflect.apply(post, this, a));
		else Reflect.apply(post, this, a);
	} as typeof post;
	w.__releaseRenders = () => {
		w.__holdRenders = false;
		for (const go of held.splice(0)) go();
	};
};
/** Add a term in the Terms list. Leaving the field saves it. */
async function fillNewTerm(page: Page): Promise<void> {
	await openInspector(page);
	await openSection(page, CHROME.deckTab.speech);
	await page.getByRole('button', { name: 'Add term' }).click();
	await page.getByLabel('Term', { exact: true }).last().fill('CRO');
	await page.getByLabel('Stands for').last().fill('chief revenue officer');
}
/** Run `edit` on the guest, and hold the host in the moment its change has arrived there and is not drawn. */
async function arriveUndrawn(host: Page, edit: () => Promise<unknown>, mark: string | ((s: string) => boolean)): Promise<void> {
	const has = (s: string) => (typeof mark === 'string' ? s.includes(mark) : mark(s));
	// The Studio's newest text, and the text of its last render (its undo history takes each render's).
	const texts = () => host.evaluate(() => (window as unknown as { __feybonFiloProbe: () => { source: string; filo: string } }).__feybonFiloProbe());
	await host.evaluate(() => {
		(window as unknown as { __holdRenders: boolean }).__holdRenders = true;
	});
	await edit();
	await expect.poll(async () => has((await texts()).source), { message: "witness: the guest's change reached the host" }).toBe(true);
	expect(has((await texts()).filo), 'witness: the host has drawn it already').toBe(false);
}
/** A live pair whose host can hold its renders (`arriveUndrawn`). */
const heldPair = async (browser: Browser, info: TestInfo, opts: Parameters<typeof liveSession>[2] = {}) =>
	liveSession(await sessionBrowser(browser), info, opts, async (ctx, role) => {
		if (role === 'host') await ctx.addInitScript(holdRenders);
	});
const releaseRenders = (page: Page) => page.evaluate(() => (window as unknown as { __releaseRenders: () => void }).__releaseRenders());

for (const tag of ['@gecko', '@webkit-tablet']) test.describe(`a click before a co-editor's change is drawn ${tag}`, () => {
	test.describe.configure({ timeout: 180_000 });
	test.skip(({ browserName }) => browserName === 'firefox' && !!process.env.CI && !process.env.FILO_FIREFOX_WEBRTC, 'Firefox on CI runs in the firefox-webrtc job (followups.d/2959-p3-firefox-live-e2e-on-the-bare-runner.md)');
	test('adds only itself to the shared deck', async ({ browser }, info) => {
		const pair = await heldPair(browser, info);
		const { host, guest } = pair;
		const openSlideMenu = () => host.locator('nav[aria-label="Slide navigator"] button[data-unit]').first().click({ button: 'right' });
		const duplicate = host.getByRole('menuitem', { name: /^Duplicate/ });
		// Once with everything drawn: the slide tools load on the first use, and the click below must not wait for them.
		await openSlideMenu();
		await duplicate.click();
		await bothHold(pair, (s) => s.split('# Live deck').length === 3, 'the first copy crossed');
		await openCompose(guest);
		await caretInCompose(guest, 3);
		await openSlideMenu();
		await duplicate.waitFor();
		await arriveUndrawn(host, () => guest.keyboard.insertText(' THEIRS'), 'THEIRS');
		await duplicate.evaluate((el: HTMLElement) => el.click());
		await releaseRenders(host);
		const found = async (page: Page) => {
			const s = await sourceOf(page);
			return { copies: s.split('# Live deck').length - 1, theirs: s.split('THEIRS').length - 1 };
		};
		for (const page of [host, guest]) await expect.poll(() => found(page), "the click was lost, or typed the guest's words again").toEqual({ copies: 3, theirs: 1 });
	});

	test('a term saved in the settings keeps the term a co-editor just added', async ({ browser }, info) => {
		const pair = await heldPair(browser, info, { deck: `---\ntitle: Live deck\nterms:\n  EBITDA: "ee bit dah"\n---\n\n${DECK}` });
		const { host, guest } = pair;
		await toSourceIfCompose(guest);
		await guest.locator('.cm-line', { hasText: 'EBITDA' }).first().click();
		await guest.keyboard.press('End');
		await fillNewTerm(host);
		await arriveUndrawn(host, () => guest.keyboard.insertText('\n  NPS: "en pee ess"'), 'NPS');
		// Leaving the field saves the row.
		await host.evaluate(() => (document.activeElement as HTMLElement).blur());
		await releaseRenders(host);
		await bothHold(pair, (s) => ['EBITDA:', 'NPS:', 'CRO:'].every((t) => s.split(t).length === 2), "a term was lost: the co-editor's, or the one saved here");
	});

	test('hides no other slide when a co-editor deleted that one', async ({ browser }, info) => {
		const pair = await heldPair(browser, info);
		const { host, guest } = pair;
		const openSlideMenu = (page: Page, n: number) => page.locator('nav[aria-label="Slide navigator"] button[data-unit]').nth(n).click({ button: 'right' });
		const press = (item: ReturnType<Page['locator']>) => item.evaluate((el: HTMLElement) => el.click());
		// Once with everything drawn: the slide tools load on the first use.
		await openSlideMenu(host, 0);
		await host.getByRole('menuitem', { name: /^Duplicate/ }).click();
		await bothHold(pair, (s) => s.split('# Live deck').length === 3, 'the first copy crossed');
		// Deleting asks once more while others are in the session, so the guest is one press away.
		await openSlideMenu(guest, 2);
		const remove = guest.getByRole('menuitem', { name: /delete/i }).last();
		await press(remove);
		await openSlideMenu(host, 2);
		const hide = host.getByRole('menuitem', { name: /^Hide/ });
		await hide.waitFor();
		await arriveUndrawn(host, () => press(remove), (s) => !s.includes('# Two'));
		await press(hide);
		await releaseRenders(host);
		await expectNotice(host, 'Your change clashed with another edit');
		await bothHold(pair, (s) => s.includes('# Three') && !s.includes('# Two') && !s.includes('hide'), 'the click changed another slide');
	});

	test('an open slide menu and an open panel field keep to their slide when a co-editor adds one above', async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		// The slide with `mark` on it, by its heading, on a page that has drawn everything.
		const holds = (mark: string) => (s: string) => s.split(mark).length === 2 && !!s.split('\n---\n').find((x) => x.includes(mark))?.includes('# Two');
		const guestAdds = async (slides: number) => {
			await rail(guest, 0).click({ button: 'right' });
			await press(guest.getByRole('menuitem', { name: /^Duplicate/ }));
			await expect(host.locator('nav[aria-label="Slide navigator"] button[data-unit]')).toHaveCount(slides);
		};
		await rail(host, 1).click({ button: 'right' });
		const hide = host.getByRole('menuitem', { name: /^Hide/ });
		await hide.waitFor();
		await guestAdds(4);
		await press(hide);
		await bothHold(pair, holds('@meta{hide}'), 'the menu hid another slide');
		await rail(host, 2).click();
		await openSlideSettings(host);
		await openSection(host, CHROME.slideTab.notes);
		const say = host.getByLabel(/^Say \(voice/);
		await say.click();
		await host.keyboard.insertText('about two');
		await guestAdds(5);
		await say.click(); // the author clicks in the field again, on the slide they were on
		await say.evaluate((el: HTMLElement) => el.blur());
		await bothHold(pair, holds('@say{about two}'), 'the words went to another slide');
		await rail(host, 3).click({ button: 'right' });
		await press(host.getByRole('menuitem', { name: /^Delete/ }));
		const confirm = host.getByRole('menuitem', { name: /^Confirm Delete/ });
		await confirm.waitFor();
		await guestAdds(6);
		await press(confirm);
		await bothHold(pair, (s) => !s.includes('# Two') && s.split('\n---\n').length === 5, 'the second click did not delete the slide the menu named');
	});

	/** What a drop leaves behind, apart: each page's messages wait from `hold` to `letGo`, as on a slow or dropped connection. */
	type Held = { __hold: boolean | 'what I have'; __letGo: () => void };
	const holdable = () => {
		const w = window as unknown as Held;
		const held: (() => void)[] = [];
		const send = RTCDataChannel.prototype.send as (this: RTCDataChannel, data: string) => void;
		RTCDataChannel.prototype.send = function (this: RTCDataChannel, data: string) {
			// `seen`, in the presence: how much of the others' typing this browser has.
			const says = () => (typeof data === 'string' ? data : new TextDecoder().decode(data as unknown as ArrayBuffer)).includes('"seen"');
			if (w.__hold === true || (w.__hold && says())) held.push(() => send.call(this, data));
			else send.call(this, data);
		} as RTCDataChannel['send'];
		w.__letGo = () => {
			w.__hold = false;
			// A channel whose other end left meanwhile is closed: what waited on it is lost, as in a real drop.
			for (const f of held.splice(0)) try { f(); } catch { /* closed */ }
		};
	};
	const hold = (...pages: Page[]) => Promise.all(pages.map((page) => page.evaluate(() => { (window as unknown as Held).__hold = true; })));
	const holdWhatIHave = (page: Page) => page.evaluate(() => { (window as unknown as Held).__hold = 'what I have'; });
	const letGo = (...pages: Page[]) => Promise.all(pages.map((page) => page.evaluate(() => (window as unknown as Held).__letGo())));
	const slideMenu = async (page: Page, n: number, ...picks: RegExp[]) => {
		await page.locator('nav[aria-label="Slide navigator"] button[data-unit]').nth(n).click({ button: 'right' });
		for (const name of picks) await page.getByRole('menuitem', { name }).click();
	};

	for (const what of ['a panel field', 'the slide itself'] as const) test(`words saved in ${what} as a co-editor deletes the slide wait for their author, once`, async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info, {}, async (c) => { await c.addInitScript(holdable); });
		const { host, guest } = pair;
		const rail = (page: Page, n: number) => page.locator('nav[aria-label="Slide navigator"] button[data-unit]').nth(n);
		// The guest writes, and the host, whose browser typed the whole deck, deletes.
		await rail(guest, 1).click();
		await openSlideSettings(guest);
		await openSection(guest, CHROME.slideTab.notes);
		if (what === 'a panel field') {
			await guest.getByLabel(/^Say \(voice.* for this slide$/).click();
			await guest.keyboard.insertText('about two');
		} else await toSourceIfCompose(guest);
		await hold(host, guest);
		if (what === 'a panel field') await guest.evaluate(() => (document.activeElement as HTMLElement).blur());
		else {
			await guest.locator('.cm-line', { hasText: 'Body two' }).first().click();
			await guest.keyboard.press('End');
			await guest.keyboard.insertText(' about two');
		}
		await expect.poll(() => sourceOf(guest)).toContain('about two');
		await slideMenu(host, 1, /^Delete/, /^Confirm Delete/);
		await expect.poll(() => sourceOf(host)).not.toContain('# Two');
		await letGo(host, guest);
		await bothHold(pair, (x) => !x.includes('# Two') && !x.includes('about two'), 'the words are on another slide');
		await expect(guest.locator('[data-waiting-words]')).toHaveCount(1);
		await expect(host.locator('[data-waiting-words]')).toHaveCount(0);

		// The host takes the delete back. The words still wait, for that slide, and go on it once.
		await studioUndo(host).click();
		await bothHold(pair, (x) => x.includes('# Two') && !x.includes('about two'), 'Undo did not bring the slide back alone');
		await guest.getByRole('button', { name: 'Put on slide 2' }).click();
		await bothHold(pair, (x) => /# Two[^#]*about two/.test(x) && x.split('about two').length === 2, 'the words are not on their slide once');
	});

	test('words that wait go on a slide that has them only inside a longer word', async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info, {}, async (c) => { await c.addInitScript(holdable); });
		const { host, guest } = pair;
		await caretInSource(guest, 'Body three.');
		await guest.keyboard.insertText(' It costs more.');
		await bothHold(pair, (x) => x.includes('costs'), 'the longer word did not arrive');
		await caretInSource(guest, 'Body two.');
		await hold(host, guest);
		await guest.keyboard.press('Enter');
		await guest.keyboard.insertText('cost');
		await expect.poll(() => sourceOf(guest)).toMatch(/^cost$/m);
		await slideMenu(host, 1, /^Delete/, /^Confirm Delete/);
		await expect.poll(() => sourceOf(host)).not.toContain('# Two');
		await letGo(host, guest);
		await bothHold(pair, (x) => !x.includes('# Two') && !/^cost$/m.test(x), 'the words are on another slide');
		await guest.locator('nav[aria-label="Slide navigator"] button[data-unit]').nth(1).click();
		await openSlideSettings(guest);
		await guest.getByRole('button', { name: 'Put on this slide' }).click();
		await bothHold(pair, (x) => /# Three[^#]*It costs more\.[^#]*^cost$/m.test(x), 'the words are not on the slide');
		await expect(guest.locator('[data-waiting-words]')).toHaveCount(0);
	});

	test('words typed in Compose stay on their slide when a co-editor moves it at that moment', async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info, {}, async (c) => { await c.addInitScript(holdable); });
		const { host, guest } = pair;
		await openCompose(guest);
		await caretInCompose(guest, 1);
		await hold(host, guest);
		await guest.keyboard.insertText(' MINE');
		await expect.poll(() => sourceOf(guest)).toContain('MINE');
		await slideMenu(host, 1, /^Move After/);
		await expect.poll(async () => (await sourceOf(host)).indexOf('# Two') > (await sourceOf(host)).indexOf('# Three')).toBe(true);
		await letGo(host, guest);
		await bothHold(pair, (x) => x.indexOf('# Two') > x.indexOf('# Three'), 'the slide did not move');
		await openSlideSettings(guest);
		// On its slide, or waiting for its author: never on another slide, never both.
		await expect.poll(async () => (await sourceOf(guest)) === (await sourceOf(host)) && (await sourceOf(host)).split('\n---\n').filter((x) => x.includes('MINE')).length + (await guest.locator('[data-waiting-words]').count())).toBe(1);
		expect((await sourceOf(host)).split('\n---\n').filter((x) => x.includes('MINE') && !x.includes('# Two'))).toEqual([]);
	});

	const onlyHostWaits = async ({ host, guest }: Pair) => {
		await openSlideSettings(host);
		await expect(host.locator('[data-waiting-words]')).toHaveCount(1);
		await expect(guest.locator('[data-waiting-words]')).toHaveCount(0);
	};
	/** The host typed " MINE" on slide 2 as the guest deleted it, and neither has heard. */
	const crossed = async (browser: Browser, info: TestInfo): Promise<Pair> => {
		const pair = await liveSession(await sessionBrowser(browser), info, {}, async (c) => { await c.addInitScript(holdable); });
		const { host, guest } = pair;
		await caretInSource(host, 'Body two.');
		await hold(host, guest);
		await host.keyboard.insertText(' MINE');
		await expect.poll(() => sourceOf(host)).toContain('MINE');
		await slideMenu(guest, 1, /^Delete/, /^Confirm Delete/);
		await expect.poll(() => sourceOf(guest)).not.toContain('# Two');
		return pair;
	};

	test('words typed by a host who reloads before the co-editor\'s delete arrives wait for them, once', async ({ browser }, info) => {
		const pair = await crossed(browser, info);
		const { host, guest } = pair;
		await host.reload();
		await letGo(guest);
		await expect(host.locator('[data-live-pill]')).toBeVisible({ timeout: 40_000 });
		await bothHold(pair, (x) => !x.includes('# Two') && !x.includes('MINE'), 'the words are on another slide');
		await onlyHostWaits(pair);
	});

	test('words of a host who reloads, and types on before the co-editor said what they had, wait for them too', async ({ browser }, info) => {
		const pair = await crossed(browser, info);
		const { host, guest } = pair;
		await holdWhatIHave(guest);
		await host.reload();
		await expect(host.locator('[data-live-pill]')).toBeVisible({ timeout: 40_000 });
		// The delete is here. Whether the guest had the words is not, so nobody touches them.
		await bothHold(pair, (x) => !x.includes('# Two') && x.includes('MINE'), 'the words went before the guest said what they had');
		await caretInSource(host, 'Body three.');
		await host.keyboard.insertText(' More.');
		await bothHold(pair, (x) => x.includes('Body three. More.') && x.includes('MINE'), 'the typing did not arrive');
		await letGo(guest);
		await bothHold(pair, (x) => x.includes('Body three. More.') && !x.includes('MINE'), 'the words are on another slide');
		await onlyHostWaits(pair);
	});

	test('Undo of a heading made larger gives back exactly the line it was', async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		await caretInSource(guest, 'Body two.');
		await guest.keyboard.press('Enter');
		await guest.keyboard.insertText('## Part');
		await bothHold(pair, (x) => x.includes('\n## Part\n'), 'the heading did not arrive');
		// Their caret's name would stand in the line.
		await caretInSource(guest, 'Body one.');
		const was = await sourceOf(host);
		await caretInSource(host, '## Part');
		await host.keyboard.press('Home');
		await host.keyboard.press('Delete');
		await bothHold(pair, (x) => x.includes('\n# Part\n'), 'the heading did not change');
		await undoChord(host);
		await bothHold(pair, (x) => x === was, 'Undo gave back something else');
	});

	test('two people type on a slide that a third deletes at that moment: each gets their own words back', async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info, {}, async (c) => { await c.addInitScript(holdable); });
		const { host, guest } = pair;
		const third = await pair.third();
		await caretInSource(host, 'Body two.');
		await caretInSource(guest, '# Two');
		await hold(host, guest, third);
		await host.keyboard.insertText(' HOSTW');
		await guest.keyboard.insertText(' GUESTW');
		await slideMenu(third, 1, /^Delete/, /^Confirm Delete/);
		await expect.poll(() => sourceOf(third)).not.toContain('# Two');
		await letGo(third, guest, host);
		for (const page of [host, guest, third]) await expect.poll(() => sourceOf(page)).not.toMatch(/# Two|HOSTW|GUESTW/);
		for (const [page, mine, theirs] of [[host, 'HOSTW', 'GUESTW'], [guest, 'GUESTW', 'HOSTW']] as const) {
			await openSlideSettings(page);
			const waiting = page.getByLabel(/ for a moved or deleted slide$/);
			await expect(waiting).toHaveCount(1);
			await expect(waiting).toHaveValue(new RegExp(mine));
			await expect(waiting).not.toHaveValue(new RegExp(theirs));
		}
		await openSlideSettings(third);
		await expect(third.locator('[data-waiting-words]')).toHaveCount(0);
	});

	for (const saved of [false, true]) test(`a field saved while a co-editor types at the end of the slide leaves their words together, ${saved ? 'over an old note' : 'as its first note'}`, async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info, saved ? { deck: DECK.replace('Body two.', 'Body two.\n\n<!-- @say{old} -->') } : {});
		const { host, guest } = pair;
		await toSourceIfCompose(guest);
		await openNotesOfTwo(host);
		const say = host.getByLabel(/^Say \(voice.* for this slide$/);
		await say.click();
		await host.keyboard.press('ControlOrMeta+a');
		await host.keyboard.insertText('mine now');
		// They stop for a moment after a space.
		await guest.locator('.cm-line', { hasText: 'Body two.' }).first().click();
		await guest.keyboard.press('End');
		await guest.keyboard.type(' And ');
		await expect.poll(() => sourceOf(host)).toContain('Body two. And ');
		await host.evaluate(() => (document.activeElement as HTMLElement).blur());
		await expect.poll(() => sourceOf(guest)).toContain('@say{mine now}');
		await guest.keyboard.type('more');
		await bothHold(pair, (x) => x.includes('Body two. And more\n\n<!-- @say{mine now} -->\n'), 'the words are apart, or the note is not on its slide');
	});

	test('words typed in a panel field are saved on their slide after a co-editor moved it', async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		const rail = (page: Page, n: number) => page.locator('nav[aria-label="Slide navigator"] button[data-unit]').nth(n);
		await rail(host, 1).click();
		await openSlideSettings(host);
		await openSection(host, CHROME.slideTab.notes);
		const say = host.getByLabel(/^Say \(voice.* for this slide$/);
		await say.click();
		await host.keyboard.insertText('about two');
		await rail(guest, 1).click({ button: 'right' });
		await guest.getByRole('menuitem', { name: /^Move After/ }).click();
		await expect.poll(async () => (await sourceOf(host)).match(/^# .*/gm)).toEqual(['# Live deck', '# Three', '# Two']);
		await host.evaluate(() => (document.activeElement as HTMLElement).blur());
		await bothHold(pair, (x) => /# Two[^#]*@say\{about two\}/.test(x), 'the words are not on the slide that moved');
		await expect(host.getByLabel(/^Say \(voice.*, not saved$/)).toHaveCount(0);
	});

	test('a click in a panel field while a co-editor types does not cost the author their words', async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		await toSourceIfCompose(guest);
		await openNotesOfTwo(host);
		await guest.locator('.cm-line', { hasText: 'Body three' }).first().click();
		await guest.keyboard.press('End');
		/** The guest types a few times on the last slide, and the host has each before the next. */
		const guestTypes = async (words: string[]) => {
			for (const w of words) {
				await guest.keyboard.insertText(w);
				await expect.poll(async () => (await sourceOf(host)).includes(w)).toBe(true);
			}
		};
		const say = host.getByLabel(/^Say \(voice.* for this slide$/);
		await say.scrollIntoViewIfNeeded();
		const box = await say.boundingBox();
		if (!box) throw new Error('the Say field has no box');
		// The guest's words arrive between the press and the release, and again before a second click in the same field.
		await host.mouse.move(box.x + 40, box.y + 20);
		await host.mouse.down();
		await expect(say).toBeFocused();
		await guestTypes([' one1', ' two2', ' three3', ' four4']);
		await host.mouse.up();
		await host.keyboard.insertText('about two');
		await guestTypes([' five5', ' six6', ' seven7', ' eight8']);
		await say.click();
		await host.evaluate(() => (document.activeElement as HTMLElement).blur());
		await bothHold(pair, (x) => /# Two[^#]*@say\{about two\}/.test(x), 'leaving the field did not save the words on their slide');

		// The guest saves the same field while the host types in it: the host's words wait beside the guest's.
		await say.click();
		await host.keyboard.press('ControlOrMeta+End');
		await host.keyboard.insertText(' mine');
		await guest.locator('.cm-line', { hasText: '@say{about two}' }).first().click();
		await guest.keyboard.press('End');
		for (let i = 0; i < '} -->'.length; i++) await guest.keyboard.press('ArrowLeft');
		await guest.keyboard.insertText(' theirs');
		const waiting = host.getByLabel(/^Say \(voice.*, not saved$/);
		await expect(waiting).toBeFocused();
		await expect(waiting).toHaveValue('about two mine');
		await expect(say).toHaveValue('about two theirs');
		await host.getByRole('button', { name: 'Put on slide 2' }).click();
		await bothHold(pair, (x) => x.includes('@say{about two theirs\n\nabout two mine}'), "one side's words were lost");
	});

	test('words typed for a slide that a co-editor deletes wait for their author', async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		const leave = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement).blur());
		const deleteTwo = async (page: Page) => {
			await rail(page, 1).click({ button: 'right' });
			await press(page.getByRole('menuitem', { name: /^Delete/ }));
			await press(page.getByRole('menuitem', { name: /^Confirm Delete/ }));
		};
		const typeOnTwo = async (page: Page, field: RegExp, words: string) => {
			await rail(page, 1).click();
			await openSlideSettings(page);
			await openSection(page, CHROME.slideTab.notes);
			await page.getByLabel(field).click();
			await page.keyboard.insertText(words);
		};
		/** The slide `words` are saved on, by its heading. */
		const slideWith = async (page: Page, words: string) => /^# .*/m.exec((await sourceOf(page)).split('\n---\n').find((x) => x.includes(words)) ?? '')?.[0];

		// The host is still typing when the guest deletes the slide. The caret stays, and leaving the field saves nothing, twice.
		await typeOnTwo(host, /^Say \(voice/, 'about two');
		await deleteTwo(guest);
		const say = host.getByLabel(/^Say .* for a moved or deleted slide$/);
		await expect(say).toBeFocused();
		await host.keyboard.insertText(', and more');
		await expect(say).toHaveValue('about two, and more');
		await leave(host);
		await say.click();
		await leave(host);
		await rail(host, 0).click();
		await expect(say).toHaveValue('about two, and more');
		expect(await slideWith(host, 'about two'), 'nobody asked for the words on a slide').toBeUndefined();
		await host.getByRole('button', { name: 'Put on this slide' }).click();
		await bothHold(pair, (x) => x.includes('@say{about two, and more}'), 'the words did not reach the slide they were put on');
		expect(await slideWith(host, 'about two')).toBe('# Live deck');
		await expect(say).toHaveCount(0);

		// The guest's words outlive a reload, are found again from the notice, and go back to their slide when Undo brings it back.
		await studioUndo(guest).click();
		await bothHold(pair, (x) => x.includes('# Two'), 'the deleted slide did not come back');
		await typeOnTwo(guest, /^Handout for/, 'for the reader');
		await deleteTwo(host);
		await expect(guest.getByLabel('Handout for a moved or deleted slide')).toBeFocused();
		await guest.reload();
		await pressNotice(guest, 'Your words without a slide are kept', 'Show');
		await expect(guest.getByLabel('Handout for a moved or deleted slide')).toHaveValue('for the reader');
		await studioUndo(host).click();
		await guest.getByRole('button', { name: 'Put on slide 2' }).click();
		await bothHold(pair, (x) => x.includes('@handout{for the reader}'), 'the words did not go back to their slide');
		expect(await slideWith(host, 'for the reader')).toBe('# Two');
	});

	test('a setting and a first term saved here leave what a co-editor just saved', async ({ browser }, info) => {
		const pair = await heldPair(browser, info, { deck: `---\ntitle: Live deck\nfooter: old\n---\n\n${DECK}` });
		const { host, guest } = pair;
		await toSourceIfCompose(guest);
		const theirs = async (line: string, text: string, mark: string) => {
			// Going to Source puts the caret back where it was, which can land after a first click.
			await expect(async () => {
				await guest.locator('.cm-line', { hasText: line }).first().click();
				await expect(guest.locator('.cm-activeLine')).toHaveText(line, { timeout: 500 });
			}).toPass();
			await guest.keyboard.press('End');
			await arriveUndrawn(host, () => guest.keyboard.insertText(text), mark);
		};
		const save = async () => {
			await host.evaluate(() => (document.activeElement as HTMLElement).blur());
			await releaseRenders(host);
		};
		await fillNewTerm(host);
		await theirs('footer: old', '\nterms:\n  NPS: "en pee ess"', 'NPS');
		await save();
		await bothHold(pair, (s) => ['terms:', 'NPS:', 'CRO:'].every((t) => s.split(t).length === 2), 'one of the two first terms was lost, or the list is there twice');
		await openSection(host, CHROME.deckTab.chrome);
		await host.getByLabel('Footer', { exact: true }).fill('mine');
		await theirs('footer: old', ' THEIRS', 'old THEIRS');
		await save();
		await expectNotice(host, 'Your change clashed with another edit');
		await bothHold(pair, (s) => s.includes('footer: old THEIRS') && !s.includes('mine'), "the co-editor's footer was overwritten");
	});

	// #4735: the slide a menu is open on reads like another one. The Studio once took the other for it.
	const rail = (page: Page, n: number) => page.locator('nav[aria-label="Slide navigator"] button[data-unit]').nth(n);
	const duplicate = async (page: Page, n: number) => {
		await rail(page, n).click({ button: 'right' });
		await page.getByRole('menuitem', { name: /^Duplicate/ }).evaluate((el: HTMLElement) => el.click());
	};
	const typeAfter = async (page: Page, line: string, text: string) => {
		await expect(async () => {
			await page.locator('.cm-line', { hasText: line }).first().click();
			await expect(page.locator('.cm-activeLine')).toHaveText(line, { timeout: 500 });
		}).toPass();
		await page.keyboard.press('End');
		await page.keyboard.insertText(text);
	};
	/** Only the slide with `mark` on it has `change`. */
	const onlyOn = (mark: string, change: string) => (s: string) => {
		const changed = s.split('\n---\n').filter((x) => x.includes(change));
		return changed.length === 1 && changed[0].includes(mark);
	};
	const deckWith = (...slides: string[]) => ['# Live deck\n\nBody one.', ...slides, '# Last\n\nBody last.'].join('\n\n---\n\n');

	const PANES = '<!-- @meta{layout=columns} -->\n\n## Panes\n\n### Left\n\n- A point\n\n### Right\n\n- Another point';
	/** Two people, the host with the gallery open on the right pane of slide 2. `list`: the pick. */
	const withGallery = async (browser: Browser, info: TestInfo) => {
		const pair = await liveSession(await sessionBrowser(browser), info, { deck: deckWith(PANES) });
		const { host, guest } = pair;
		await openCompose(host);
		await host.getByRole('button', { name: /^Right pane holds content/ }).click();
		const list = host.getByRole('dialog', { name: 'Right pane: what it holds' }).getByRole('button', { name: /^Use list in the right pane/ });
		await list.waitFor();
		return { pair, host, guest, list };
	};

	test('a pick in an open pane gallery stays on its slide when a co-editor copies it and edits the original', async ({ browser }, info) => {
		const { pair, host, guest, list } = await withGallery(browser, info);
		await toSourceIfCompose(guest);
		await duplicate(guest, 1);
		await expect(rail(host, 3)).toBeVisible();
		await typeAfter(guest, '## Panes', ' THEIRS');
		await expect(host.locator('.cs-host .cs-slide').nth(1)).toContainText('Panes THEIRS');
		await list.click();
		await bothHold(pair, onlyOn('Panes THEIRS', '@meta{pane=list}'), 'the pick landed on the copy');
	});

	test('a pick in an open pane gallery stays on its slide when a co-editor pastes a copy above it and edits the copy', async ({ browser }, info) => {
		const { pair, host, guest, list } = await withGallery(browser, info);
		await openCompose(guest);
		await guest.locator('.cs-host .cs-slide').nth(1).locator('h2').first().click();
		await guest.keyboard.press('Home');
		await paste(guest, { 'text/plain': PANES });
		await expect(rail(host, 3)).toBeVisible();
		await guest.locator('.cs-host .cs-slide').nth(1).locator('h2').first().click();
		await editorFocusSettled(guest);
		await pressSettled(guest, 'End');
		await guest.keyboard.insertText(' COPY');
		await expect(host.locator('.cs-host .cs-slide').nth(1)).toContainText('Panes COPY');
		await list.click();
		await bothHold(pair, (s) => s.includes('Panes COPY') && onlyOn('## Panes\n', '@meta{pane=list}')(s), 'the pick landed on the copy');
	});

	test('an open layout menu stays on its slide when another reads the same and two changes are drawn at once', async ({ browser }, info) => {
		const CARDS = '<!-- @meta{layout=cards-grid} -->\n\n## Twin\n\n- Write\n  - Plain Markdown.\n- Compose\n  - Point and click.\n- Ask\n  - Describe it.';
		const pair = await heldPair(browser, info, { deck: deckWith(CARDS, CARDS) });
		const { host, guest } = pair;
		await toSourceIfCompose(guest);
		await openCompose(host);
		await host.locator('.cs-host .cs-slide').nth(1).locator('.cs-slide-title, h2').first().click();
		await host.locator('.cs-slide-active .cs-sb-pill .cs-sb-layout').click();
		const look = host.getByRole('dialog', { name: /^Layout of slide \d+$/ }).getByRole('button', { name: 'four', exact: true });
		await look.waitFor();
		await rail(guest, 3).waitFor();
		await arriveUndrawn(host, async () => {
			await typeAfter(guest, '## Twin', ' THEIRS');
			await duplicate(guest, 3);
		}, (s) => s.includes('Twin THEIRS') && s.split('# Last').length === 3);
		await releaseRenders(host);
		await expect(host.locator('.cs-host .cs-slide').nth(1)).toContainText('Twin THEIRS');
		await look.click();
		await bothHold(pair, onlyOn('Twin THEIRS', 'four'), 'the pick landed on the slide that reads the same');
	});
});

// A guest's own tour in a session is a practice run: the shared text is kept aside (`practice.real`) and comes back when
// the tour ends. A co-editor's change and its undo that reach the guest before its next render must leave the kept-aside
// text on the undo (live-source-bridge.ts, #3896). The test forces "before its next render" without a hook: it keeps the
// guest's main thread busy while the host edits and undoes, so both updates queue up and run back to back, ahead of the
// render the first one schedules.
const spin = (page: Page, ms: number) =>
	page.evaluate((busy) => {
		const end = Date.now() + busy;
		setTimeout(() => {
			while (Date.now() < end);
		}, 0);
		return end;
	}, ms);

// Desktop only: on Gecko a guest's tour in a session never reached its new-deck step in 150 s, and on the tablet the
// Show me button is hidden (followups.d/3896-p3-guest-tour-in-session-on-gecko-and-tablet.md). The code under test is the
// shell's state handling, the same on every engine; the engine-dependent part, WebRTC timing, is the forced describe above.
test.describe("a guest's practice run in a live session", () => {
	test.describe.configure({ timeout: 180_000 });
	test("a co-editor's change and its undo, both before the guest renders, leave the guest on the undo when the tour ends", async ({ browser }, info) => {
		const pair = await liveSession(await sessionBrowser(browser), info);
		const { host, guest } = pair;
		await openCompose(host);
		await caretInCompose(host, 2);
		// The guest's own tour: in a session it practices on a throwaway deck, keeping the shared text aside.
		await openShowMe(guest);
		await guest.locator('[data-tour="first-look"]').first().click();
		await expect(guest.getByText('Practice deck').first(), "the guest's tour started a practice run").toBeVisible({ timeout: 60_000 });
		const busyUntil = await spin(guest, 8_000);
		await host.keyboard.insertText(' BLIP');
		await expect.poll(() => sourceOf(host)).toContain('Body three. BLIP');
		await undoChord(host);
		await expect.poll(() => sourceOf(host)).not.toContain('BLIP');
		// Witness: both updates left the host while the guest was busy, so they reach it back to back.
		expect(Date.now(), 'witness: the host edited and undid while the guest was busy').toBeLessThan(busyUntil);
		await guest.waitForFunction((end) => Date.now() > end, busyUntil, { timeout: 30_000 });
		// Escape ends the tour: the guest's deck goes back to the shared text it kept aside.
		await guest.keyboard.press('Escape');
		await expect(guest.getByText('Practice deck'), 'the practice run ended').toHaveCount(0, { timeout: 30_000 });
		await bothHold(pair, (s) => s.includes('Body three.') && !s.includes('BLIP'), "the guest's kept-aside text ended on the host's undo");
	});
});

// A STEP PRESS COMPOSES, IN A LIVE FOLLOW AND FROM THE STAGE (#3860). A move steps from the step Present last ASKED for
// (present/step-from.ts `stepFrom`), and each move writes that ask to a ref at once (PresentOverlay.tsx `askedRef`), so
// two presses that land before Present re-renders reveal two steps. Before #3860 a move read the step the frame last
// REPORTED, which reaches Present a render after the frame paints: the second press asked for the same step again and
// was lost. `burst` sends its keys inside ONE task, so both land before any re-render: on the old code that drops a press
// every time, not one run in eight (present-steps.spec's two awaited presses).
const STEP_DECK = ['# Steps', '<!-- @meta{build} -->\n\n## Built in place\n\n- First\n- Second\n- Third', '# End'].join('\n\n---\n\n');

/** The step a page's presented frame paints, and each item's visibility (v shown, h hidden). */
const builtPaint = (page: Page) =>
	page
		.frameLocator('[aria-label="Presented slide"] iframe.live')
		.locator('section')
		.first()
		.evaluate((s) => ({ h: s.querySelector('h1, h2')?.textContent ?? '', at: s.getAttribute('data-step-at'), items: [...s.querySelectorAll('li')].map((li) => (getComputedStyle(li).visibility === 'visible' ? 'v' : 'h')).join('') }));

/** Press `keys` in one task: every keydown reaches the page's listeners before React renders again. */
const burst = (page: Page, keys: string[]) =>
	page.evaluate((ks) => {
		for (const key of ks) window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
	}, keys);

const BUILT = 'Built in place';

for (const tag of ['@gecko', '@webkit-tablet']) test.describe(`a Live follow walks every step ${tag}`, () => {
	test.describe.configure({ timeout: 180_000 });
	test.skip(({ browserName }) => browserName === 'firefox' && !!process.env.CI && !process.env.FILO_FIREFOX_WEBRTC, 'Firefox on CI runs in the firefox-webrtc job (followups.d/2959-p3-firefox-live-e2e-on-the-bare-runner.md)');

	/** A session on STEP_DECK, the host presenting to everyone from the first slide, the guest's Present following it. */
	async function presenting(browser: Browser, info: TestInfo) {
		const pair = await liveSession(await sessionBrowser(browser), info, { deck: STEP_DECK });
		const { host, guest } = pair;
		await host.getByRole('button', { name: 'Session options' }).click();
		await host.locator('[data-live-present-all]').click();
		await expect(host.getByRole('dialog', { name: 'Present' })).toBeVisible();
		await expect(guest.getByRole('dialog', { name: 'Present' }), "the host's Present reached the guest").toBeVisible({ timeout: 30_000 });
		// Present opens where the host's editor is (the caret ends on the last slide); Home starts from the first.
		await host.keyboard.press('Home');
		await expect.poll(() => builtPaint(host).then((p) => p.h)).toBe('Steps');
		await expect.poll(() => builtPaint(guest).then((p) => p.h), { timeout: 30_000 }).toBe('Steps');
		// Opened by the room, the guest's Present ignores keys until a click (PresentOverlay.tsx `inertRef`): this is that
		// click, without landing on a control.
		await guest.evaluate(() => window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
		// The host enters the build: it lands with nothing revealed, here and on the follower.
		await host.keyboard.press('ArrowRight');
		await expect.poll(() => builtPaint(host)).toEqual({ h: BUILT, at: '0', items: 'hhh' });
		await expect.poll(() => builtPaint(guest), { timeout: 30_000 }).toEqual({ h: BUILT, at: '0', items: 'hhh' });
		return pair;
	}

	test("the presenter's two quick presses reveal two items, here and on the follower; the follower's own two step back two", async ({ browser }, info) => {
		const { host, guest } = await presenting(browser, info);
		await burst(host, ['ArrowRight', 'ArrowRight']);
		await expect.poll(() => builtPaint(host), { message: "a presenter's second press was lost" }).toEqual({ h: BUILT, at: '2', items: 'vvh' });
		await expect.poll(() => builtPaint(guest), { timeout: 30_000, message: "the follower did not reach the presenter's step" }).toEqual({ h: BUILT, at: '2', items: 'vvh' });
		// The follower moves on its own from the step it was following (it was ASKED for 2 by the follow, so a press steps
		// from there), two presses back to back: both count, and the presenter stays where it is.
		await burst(guest, ['ArrowLeft', 'ArrowLeft']);
		await expect.poll(() => builtPaint(guest), { message: "a follower's second press was lost" }).toEqual({ h: BUILT, at: '0', items: 'hhh' });
		expect(await builtPaint(host), 'the follower moving on its own moved the presenter').toEqual({ h: BUILT, at: '2', items: 'vvh' });
	});

	test("a burst of presses on the presenter's Stage reveals one item each, on the console and the follower", async ({ browser }, info) => {
		const { host, guest } = await presenting(browser, info);
		test.skip(isPhone(host), 'the Stage is not offered on a phone');
		const launcher = host.getByRole('dialog', { name: 'Present' }).getByRole('button', { name: 'Stage', exact: true });
		test.skip((await launcher.count()) === 0, 'the Stage is not offered below the md breakpoint');
		const popup = host.context().waitForEvent('page');
		await launcher.click();
		const stage = await popup;
		// `data-stage-ready` is the signal the Stage's own script, and so its key handler, has run: it is the script's last
		// act (lib/core/frame-agents.mjs, the stage-fit agent; stage-window.spec.ts `openStage`). The Stage has no counter
		// any more (#3849: the slide alone, edge to edge), so `#fey-count` no longer exists to read.
		await expect(stage.locator('#fey-film .feybon')).not.toBeEmpty();
		await expect(stage.locator('html')).toHaveAttribute('data-stage-ready', '');
		// Three keys in one task on the Stage: each reaches the console as its own message, all before it renders again.
		await burst(stage, ['ArrowRight', 'ArrowRight', 'ArrowRight']);
		await expect.poll(() => builtPaint(host), { message: 'a Stage press in the burst was lost' }).toEqual({ h: BUILT, at: '3', items: 'vvv' });
		await expect.poll(() => builtPaint(guest), { timeout: 30_000 }).toEqual({ h: BUILT, at: '3', items: 'vvv' });
	});
});

/** An init script: `window.__dropNetwork()` stands in for this browser losing its network. Every peer connection
 *  closes, and one made after that finds no route (no ICE servers, relay only), so it fails as it would offline. */
function networkSwitch() {
	const Native = window.RTCPeerConnection;
	if (!Native) return;
	const w = window as unknown as { __pcs: RTCPeerConnection[]; __offline: boolean; __dropNetwork: () => void };
	w.__pcs = [];
	w.__offline = false;
	w.__dropNetwork = () => {
		w.__offline = true;
		for (const pc of w.__pcs) pc.close();
	};
	// biome-ignore lint/complexity/useArrowFunction: it is called with `new`, which an arrow cannot be.
	const Switched = function (...a: ConstructorParameters<typeof RTCPeerConnection>) {
		if (w.__offline) a[0] = { ...(a[0] ?? {}), iceServers: [], iceTransportPolicy: 'relay' };
		const pc = new Native(...a);
		w.__pcs.push(pc);
		return pc;
	} as unknown as typeof RTCPeerConnection;
	Switched.prototype = Native.prototype;
	window.RTCPeerConnection = Switched;
}

/** Open the Live panel on `page` if it is closed (a reload closes it). */
async function openLivePanel(page: Page): Promise<void> {
	if (await page.locator('#live-auto-admit, input[aria-label="Invite link"], [data-live-away-note]').count()) return;
	await page.locator('nav[aria-label="Studio panels"] button[aria-label="Toggle Live"]').last().click();
}

// A host that reloads keeps everyone it let in. The admission was saved a second late, after a debounce, and a reload
// writes only the last save already sealed, so a reload in that second brought the session back with nobody in it:
// the guest had to knock again ("1 waiting"), and the saved term was the one before the heir's cert, so the heir the
// reloaded host certified next was refused (#4179). The reload here comes the moment the heir is named, inside that second.
for (const tag of ['@gecko', '@webkit-tablet']) test.describe(`a live session across a host reload ${tag}`, () => {
	test.describe.configure({ timeout: 180_000 });
	test.skip(({ browserName }) => browserName === 'firefox' && !!process.env.CI && !process.env.FILO_FIREFOX_WEBRTC, 'Firefox on CI runs in the firefox-webrtc job (followups.d/2959-p3-firefox-live-e2e-on-the-bare-runner.md)');

	// A host's deck without a start copy waits for the vault (#4725). Back in the session before its text, the host's empty
	// editor went into the shared deck as the host's own change, and wiped it for everyone.
	test('a host whose deck is still opening after a reload does not wipe the shared deck', async ({ browser }, info) => {
		type Hooks = { __feybonShelfHold?: boolean; __feybonShelfHeld?: boolean; __feybonShelfRelease: () => void };
		const pair = await liveSession(await sessionBrowser(browser), info, {}, async (ctx, role) => {
			if (role !== 'host') return;
			await ctx.addInitScript(() => {
				if (location.protocol === 'about:' || !sessionStorage.getItem('no-copy')) return;
				localStorage.removeItem('feybon-studio-boot-src');
				sessionStorage.removeItem('feybon-studio-tab-boot-src');
				(window as unknown as Hooks).__feybonShelfHold = true;
			});
		});
		const { host, guest } = pair;
		// The deck moves into the vault, as every author's is; the suite keeps decks out of it otherwise.
		await expect.poll(() => host.evaluate(() => !!sessionStorage.getItem('feybon-live-host')), { message: 'witness: the session is saved for the reload', timeout: 30_000 }).toBe(true);
		await host.evaluate(() => localStorage.setItem('feybon-deck-storage', 'vault'));
		await host.reload();
		await host.locator('[data-live-pill]').waitFor({ timeout: 60_000 });
		await expect.poll(async () => Object.keys(await storedDecks(host)).length, { message: 'witness: the vault holds the deck', timeout: 30_000 }).toBeGreaterThan(0);
		await expect.poll(() => host.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('feybon-studio-src-')).length), { timeout: 60_000 }).toBe(0);

		await host.evaluate(() => sessionStorage.setItem('no-copy', '1'));
		await host.reload();
		await expect.poll(() => host.evaluate(() => (window as unknown as Hooks).__feybonShelfHeld === true), { timeout: 60_000 }).toBe(true);
		await expect(host.locator('[data-deck-wait="loading"]')).toBeVisible({ timeout: 30_000 });
		await toSourceIfCompose(guest);
		await appendToEditor(guest, '\n\nWritten while the host was away.');
		await host.evaluate(() => (window as unknown as Hooks).__feybonShelfRelease());

		const pill = host.locator('[data-live-pill] button').first();
		await expect.poll(() => pill.getAttribute('aria-label'), { message: 'the guest is back in the reloaded session', timeout: 60_000 }).toContain('Guest');
		await toSourceIfCompose(host);
		const whole = (t: string | null) => !!t && t.includes('Body one.') && t.includes('Body three.') && t.includes('Written while the host was away.');
		await expect.poll(async () => whole(await deckEditorText(host)), { message: 'the host shows the whole shared deck', timeout: 30_000 }).toBe(true);
		expect(whole(await deckEditorText(guest)), 'the guest still has the whole deck').toBe(true);
	});

	// The session takes a moment to come back, and seconds on a slow machine. Another deck opened in that time ended it with no
	// question. The moment is held open here, so every machine meets it: by the session code, which is still on its way, or by the
	// first thing the return does. In the third, the host has started a new session by the time the old one could come back.
	for (const [when, held] of [['before the session code has loaded', 'code'], ['before the reloaded session is back', 'return'], ['and starts a new session before the old one is back', 'new']] as const) test(`a host who opens another deck ${when} is asked first, it stays ended, and the guest is told`, async ({ browser }, info) => {
		type Hooks = { __opening?: boolean; __letOpen?: () => void };
		// Who only views can't take the session over, so however slow the machine is, the guest is still there to be told.
		let code = '';
		let codeAsked = false;
		let letCode = () => {};
		const { host, guest } = await liveSession(await sessionBrowser(browser), info, { viewer: true }, async (ctx, role) => {
			if (role === 'host') ctx.on('request', (r) => {
				if (/\/_astro\/live-controller\.[^/]+\.js$/.test(r.url())) code = new URL(r.url()).pathname;
			});
		});
		const save = () => host.evaluate(() => sessionStorage.getItem('feybon-live-host'));
		await expect.poll(save, { message: 'witness: the session is saved for the reload', timeout: 30_000 }).not.toBeNull();
		const room = JSON.parse((await save()) ?? '').room;
		if (held === 'code') {
			expect(code, 'witness: the session code came from its own file').not.toBe('');
			const go = new Promise<void>((done) => {
				letCode = done;
			});
			// WebKit takes the file from memory on a reload, where no route sees it. The reloaded page asks for it by another address.
			await host.route((url) => url.pathname.startsWith('/studio'), async (route) => {
				if (route.request().resourceType() !== 'document') return route.continue();
				const response = await route.fetch();
				const map = JSON.stringify({ imports: { [code]: `${code}?held` } });
				await route.fulfill({ response, body: (await response.text()).replace('<head>', `<head><script type="importmap">${map}</script>`) });
			});
			await host.route((url) => url.pathname === code && url.search === '?held', async (route) => {
				codeAsked = true;
				await go;
				await route.continue();
			});
		} else await host.addInitScript(() => {
			const subtle = crypto.subtle;
			const decrypt = subtle.decrypt.bind(subtle);
			const w = window as unknown as Hooks;
			const go = new Promise<void>((done) => {
				w.__letOpen = done;
			});
			Object.defineProperty(subtle, 'decrypt', {
				configurable: true,
				value: async (...a: Parameters<typeof decrypt>) => {
					const first = !w.__opening; // the old session's own save; a new session opens what it needs
					w.__opening = true;
					if (first) await go;
					return decrypt(...a);
				},
			});
		});
		await host.reload();
		await expect.poll(async () => codeAsked || (await host.evaluate(() => (window as unknown as Hooks).__opening === true)), { message: 'witness: the session is on its way back', timeout: 60_000 }).toBe(true);
		await deckSwitcher(host).click();
		await host.getByRole('menuitem').filter({ hasText: 'Q3 Board Review' }).first().click();
		await host.getByRole('button', { name: 'End session', exact: true }).click();
		await expectNotice(host, /Live session ended/);
		await toSourceIfCompose(host);
		await expect(host.locator('.cm-content')).not.toContainText('Body two.');
		if (held === 'new') {
			const start = host.getByRole('button', { name: 'Start live session' });
			if (!(await start.isVisible())) await host.locator('nav[aria-label="Studio panels"] button[aria-label="Toggle Live"]').last().click();
			await host.locator('#live-start-name').fill('Host');
			await start.click();
			await expect(host.getByText('In this session (1/4)')).toBeVisible({ timeout: 30_000 });
		}
		letCode();
		await host.evaluate(() => (window as unknown as Hooks).__letOpen?.());
		await expectNotice(guest, /The host ended the session/);
		await expect(guest.locator('.cm-content, .cs-host').first(), 'the guest keeps the deck').toContainText('Body two.');
		// It is over for the host too once it lets go of the session, which it held against a second tab.
		await expect.poll(() => host.evaluate(async (old) => (await navigator.locks.query()).held?.filter((l) => l.name?.startsWith('feybon-live-host:') && l.name.includes(old)).length, room), { timeout: 30_000 }).toBe(0);
		await expect(host.locator('.cm-content'), 'the shared text went into another deck').not.toContainText('Body two.');
		if (held === 'new') {
			await expect(host.getByText('In this session (1/4)'), 'the new session was replaced or ended').toBeVisible();
			await expect.poll(async () => JSON.parse((await save()) ?? 'null')?.room ?? room, { message: 'the new session is not the one saved for a reload' }).not.toBe(room);
			return;
		}
		await expect(host.locator('[data-live-pill]'), 'the session came back on another deck').toHaveCount(0);
		expect(await save()).toBeNull();
	});

	test('the guest rejoins a reloaded host without knocking, and hosts as its heir when the host drops', async ({ browser }, info) => {
		const { host, guest } = await liveSession(await sessionBrowser(browser), info, {}, async (ctx, role) => {
			if (role === 'host') await ctx.addInitScript(networkSwitch);
		});
		await expect(host.locator('[data-live-heir]'), 'witness: the host named the guest its heir before the reload').toBeVisible({ timeout: 30_000 });

		await host.reload();
		await host.locator('[data-live-pill]').waitFor({ timeout: 60_000 });
		const pill = host.locator('[data-live-pill] button').first();
		await expect.poll(() => pill.getAttribute('aria-label'), { message: 'the guest is back in the reloaded session', timeout: 60_000 }).toContain('Guest');
		expect(await pill.getAttribute('aria-label'), 'the guest walked back in, without knocking').not.toContain('waiting');
		await expect(guest.locator('[data-live-pill]')).toBeVisible();

		// The reloaded host certifies its heir again, and the cert holds: when the host's network drops, the guest hosts.
		await openLivePanel(host);
		await expect(host.locator('[data-live-heir]'), 'the reloaded host named its heir').toBeVisible({ timeout: 30_000 });
		await host.evaluate(() => (window as unknown as { __dropNetwork: () => void }).__dropNetwork());
		await openLivePanel(guest);
		await expect(guest.locator('input[aria-label="Invite link"]'), 'the heir hosts after the grace period').toBeVisible({ timeout: 90_000 });
	});
});

// Someone back from a dropped connection sends all they did in one message. Taken for one change, a slide they deleted and a line
// they rewrote on the next one looked like one change around that slide's title, and the slide was cut in two (#4823).
for (const tag of ['@gecko', '@webkit-tablet']) test.describe(`a live session after a dropped connection ${tag}`, () => {
	test.describe.configure({ timeout: 180_000 });
	test.skip(({ browserName }) => browserName === 'firefox' && !!process.env.CI && !process.env.FILO_FIREFOX_WEBRTC, 'Firefox on CI runs in the firefox-webrtc job (followups.d/2959-p3-firefox-live-e2e-on-the-bare-runner.md)');

	type Net = { __dropNetwork: () => void; __offline: boolean };
	/** A session whose guest can lose their connection, with Compose open. */
	const withSwitch = async (browser: Browser, info: TestInfo) => {
		const people = await liveSession(await sessionBrowser(browser), info, {}, async (ctx, role) => {
			if (role === 'guest') await ctx.addInitScript(networkSwitch);
		});
		await openCompose(people.guest);
		return people;
	};
	const reconnect = (page: Page) =>
		page.evaluate(() => {
			(window as unknown as Net).__offline = false;
		});
	const deleteInCompose = async (page: Page, says: string) => {
		const slide = page.locator('.cs-slide', { hasText: says });
		await slide.getByRole('button', { name: 'Delete slide' }).click();
		// With others in the session it asks first, in the same press.
		const sure = slide.getByRole('button', { name: 'Confirm delete slide' });
		if (await sure.count()) await sure.click();
		await expect(slide).toHaveCount(0);
	};

	test('a guest who deletes a slide and rewrites a line while offline comes back to the same deck as the host', async ({ browser }, info) => {
		const { host, guest } = await withSwitch(browser, info);
		await guest.evaluate(() => (window as unknown as Net).__dropNetwork());
		await deleteInCompose(guest, 'Body one.');
		await guest.locator('.cs-slide p', { hasText: 'Body two.' }).click({ clickCount: 3 });
		await guest.keyboard.type('Rewritten');
		const [, two, three] = DECK.split('\n\n---\n\n');
		const mine = [two.replace('Body two.', 'Rewritten'), three].join('\n\n---\n\n');
		await expect.poll(() => sourceOf(guest)).toBe(mine);
		expect(await sourceOf(host), 'witness: the host has not heard').toContain('Body one.');
		await reconnect(guest);
		for (const page of [host, guest]) await expect.poll(() => sourceOf(page), { message: 'the same two slides on both screens', timeout: 120_000 }).toBe(mine);
	});

	test('Undo brings a slide back whole, after someone else deleted it too and the one above it', async ({ browser }, info) => {
		const { host, guest } = await withSwitch(browser, info);
		await openCompose(host);
		await guest.evaluate(() => (window as unknown as Net).__dropNetwork());
		await deleteInCompose(guest, 'Body one.');
		await deleteInCompose(guest, 'Body two.');
		await deleteInCompose(host, 'Body two.');
		await reconnect(guest);
		await expect.poll(() => sourceOf(host), { message: 'the host has heard', timeout: 120_000 }).not.toContain('Body one.');
		await studioUndo(host).click();
		const [, two, three] = DECK.split('\n\n---\n\n');
		for (const page of [host, guest])
			await expect.poll(async () => (await sourceOf(page)).split(/\n+---\n+/).map((x) => x.trim()).filter(Boolean), { message: 'two slides, apart, on both screens', timeout: 30_000 }).toEqual([two.trim(), three.trim()]);
	});
});

/** Serves this context the Studio with the version a session had before `PROTOCOL_VERSION` 3, while `old.on`: a tab left open
 *  across a publish. `served`: how often each version went out. */
type Published = { on: boolean; served: { old: number; now: number } };
async function acrossPublish(ctx: BrowserContext, old: Published): Promise<void> {
	// As in a real publish, the new version's scripts have new addresses: WebKit keeps a script by its address for a reload.
	await ctx.route(/\/studio\/(\?.*)?$/, async (route) => {
		const answer = await route.fetch();
		const page = await answer.text();
		await route.fulfill({ response: answer, body: old.on ? page : page.replaceAll(/((?:src|href|component-url|renderer-url)=")\/_astro\//g, '$1/_new/') });
	});
	await ctx.route(/\/(_astro|_new)\/.*\.js$/, async (route) => {
		const url = route.request().url();
		const isNew = url.includes('/_new/');
		if (!isNew && !/\/dist\.[^/]*\.js$/.test(url)) return route.fallback();
		const answer = await route.fetch({ url: url.replace('/_new/', '/_astro/') });
		const now = await answer.text().catch(() => null);
		if (now === null) return route.abort(); // the page was reloaded while it was on its way
		const was = now.replaceAll(/(?<=t:`hello`,v:|\.v!==)3\b/g, '2');
		if (was !== now) old.served[isNew ? 'now' : 'old']++;
		await route.fulfill({ response: answer, body: isNew ? now : was });
	});
	await ctx.route(/\/_new\/.*\.(?!js$)\w+$/, async (route) => route.fulfill({ response: await route.fetch({ url: route.request().url().replace('/_new/', '/_astro/') }) }));
}
/** Reloads `page` as after a publish: it gets the new version. */
async function reloadToNew(page: Page, old: Published): Promise<void> {
	old.on = false;
	await page.reload();
	await expect.poll(() => old.served.now, { message: 'witness: the reloaded page got the new version', timeout: 60_000 }).toBeGreaterThan(0);
}

// Two versions of the Studio that edit one deck by different rules can cut each other's text (#4823), so they never share a
// session. Whoever still has the old one gets back in by a reload, with all they typed.
for (const tag of ['@gecko', '@webkit-tablet']) test.describe(`a live session across a publish ${tag}`, () => {
	test.describe.configure({ timeout: 240_000 });
	test.skip(({ browserName }) => browserName === 'firefox' && !!process.env.CI && !process.env.FILO_FIREFOX_WEBRTC, 'Firefox on CI runs in the firefox-webrtc job (followups.d/2959-p3-firefox-live-e2e-on-the-bare-runner.md)');
	const pair = async (browser: Browser, info: TestInfo) => {
		const old = { host: { on: true, served: { old: 0, now: 0 } }, guest: { on: true, served: { old: 0, now: 0 } } };
		const both = await liveSession(await sessionBrowser(browser), info, {}, async (ctx, role) => acrossPublish(ctx, old[role]));
		expect(Math.min(old.host.served.old, old.guest.served.old), 'witness: both started on the old version').toBeGreaterThan(0);
		return { ...both, old };
	};
	const label = (page: Page) => page.locator('[data-live-pill] button').first().getAttribute('aria-label', { timeout: 2000 }).catch(() => '');
	const has = async (page: Page, words: string) => ((await deckEditorText(page)) ?? '').includes(words);

	test('a guest who reloads first is told to wait for the host, and is let in once the host reloads', async ({ browser }, info) => {
		const { host, guest, old } = await pair(browser, info);
		await reloadToNew(guest, old.guest);
		await expect(guest.getByText('Reload to join')).toBeVisible({ timeout: 60_000 });
		await toSourceIfCompose(host);
		await appendToEditor(host, '\n\nWritten on the old version.');
		await reloadToNew(host, old.host);
		await expect.poll(() => label(host), { message: 'the guest is back', timeout: 90_000 }).toContain('Guest');
		await toSourceIfCompose(guest);
		await expect.poll(() => has(guest, 'Written on the old version.'), { timeout: 30_000 }).toBe(true);
	});

	test('when the host reloads first, what both type meanwhile comes together as the guest reloads', async ({ browser }, info) => {
		const { host, guest, old } = await pair(browser, info);
		await reloadToNew(host, old.host);
		await expect.poll(() => label(host), { timeout: 60_000 }).toContain('nobody else yet');
		await toSourceIfCompose(guest);
		await appendToEditor(guest, '\n\nThe guest, on the old version.');
		await toSourceIfCompose(host);
		await appendToEditor(host, '\n\nThe host, on the new version.');
		await openLivePanel(guest);
		await expect(guest.getByText('you are hosting now').first(), 'the old tab is told the host is gone').toBeVisible({ timeout: 90_000 });
		expect(await has(host, 'The guest'), 'the two versions share no text').toBe(false);
		await reloadToNew(guest, old.guest);
		for (const page of [host, guest]) {
			await toSourceIfCompose(page);
			await expect.poll(async () => (await has(page, 'The guest')) && (await has(page, 'The host')), { message: 'both texts, on both screens', timeout: 90_000 }).toBe(true);
		}
	});
});

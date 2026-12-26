import http from 'node:http';
import { createRequire } from 'node:module';
import { documentSettled } from './barriers';
import { witnessLanded } from './net-witness';
import { CHROME, expect, gotoStudio, livePreview, setEditorContent, test } from './studio-fixture';

// ── The Reading view loads nothing from the web the reader did not allow (HARD RULE #22) ─────
//
// Read · Article renders the deck in the Studio's OWN page. `blockWebImages` and `blockWebCss` (lib/core/remote-ref.js)
// rewrite every web reference to a placeholder there, and since #3581 slice C the page's strict policy refuses every
// other site's picture as well (docs/scripts/csp.mjs). Every spelling in test/fixtures/web-ref-beacons.js once fetched
// past the rewrite; the integration tier proves the functions' output in a bare page, and this spec proves the real
// surface, with a real loopback server standing in for the tracker (a network log, not a claim about a string):
//
//   1. BLOCKED: the reader has allowed nothing, and the server sees no request.
//   2. CONTROL: "Import … from 127.0.0.1" DOES reach the server (the import fetches the control picture once, through
//      the sealed picture frame), so the empty log above is a refusal, not a probe that cannot see. The log then names
//      what else reached it from the Reading view: with the page's policy, nothing should.

test.describe.configure({ timeout: 300_000 });

const require = createRequire(import.meta.url);
const { webRefBeacons, asHtml } = require('../../test/fixtures/web-ref-beacons.js') as {
	webRefBeacons: (base: string) => Array<{ name: string; kind: string; text: string }>;
	asHtml: (p: { name: string; kind: string; text: string }) => string;
};

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

// Every engine family runs it: the browser decides what fetches, and engines disagree (WebKit and
// Firefox, for one, never fetch an external SVG paint server). `@gecko` runs on desktop Chromium
// and on Firefox; `@webkit-tablet` runs on WebKit only, so the body is registered twice.
const readingViewRefusesTheWeb = async ({ page }: { page: import('@playwright/test').Page }) => {
	const hits: string[] = [];
	const server = http.createServer((req, res) => {
		hits.push((req.url || '').slice(1).split('?')[0]);
		res.writeHead(200, { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*' });
		res.end(PNG);
	});
	await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
	const { port } = server.address() as { port: number };
	const origin = `http://127.0.0.1:${port}`;
	const payloads = webRefBeacons(origin);
	// One slide per spelling, plus a plain web image that every surface fetches once allowed.
	const deck = [
		`# A photo from the web\n\n![team photo](${origin}/control-image.png)`,
		...payloads.map((p) => `## ${p.name}\n\n${asHtml(p)}\n`),
	].join('\n\n---\n\n');

	const openArticle = async () => {
		await page.getByRole('button', { name: CHROME.postureStops[0] }).click();
		await page.getByRole('button', { name: CHROME.readArticle }).click();
		await expect(page.locator('article.st-read-article')).toBeVisible({ timeout: 60_000 });
	};

	try {
		await gotoStudio(page);
		await setEditorContent(page, deck);
		await expect(livePreview(page).locator('section').first()).toBeVisible({ timeout: 60_000 });
		const notice = page.locator('[data-slot="web-images"]');
		await expect(notice).toHaveAttribute('data-state', 'blocked', { timeout: 30_000 });
		hits.length = 0;

		// 1. BLOCKED. An absence, so it waits on barriers rather than a window (HARD RULE #32): the
		// article has projected every slide (the last payload's heading is in it; both blockWebImages
		// passes run on the HTML before it is inserted), every resource it started has answered, and
		// a witness (the same kinds of request from a fresh page) has landed on a second listener.
		await openArticle();
		await expect(page.locator('article.st-read-article')).toContainText(payloads[payloads.length - 1].name, { timeout: 60_000 });
		await documentSettled(page, 'article.st-read-article');
		await witnessLanded(page.context(), { udp: false });
		const blocked = [...new Set(hits)].sort();
		expect(blocked, `the Reading view fetched with nothing allowed: ${blocked.join(', ')}`).toEqual([]);

		// 2. CONTROL. A fresh Studio: the article stays open across a posture change, and the
		// notice that offers "Import" lives in the editor's view.
		await gotoStudio(page);
		await setEditorContent(page, deck);
		await expect(notice).toHaveAttribute('data-state', 'blocked', { timeout: 30_000 });
		await notice.getByRole('button', { name: /^Import \d+ pictures? from/ }).click();
		// The import fetches every picture from the site once (that is the control); what the Reading view fetches
		// after it is counted from here.
		await expect(notice).toHaveAttribute('data-state', 'loaded', { timeout: 120_000 });
		expect(hits.includes('control-image.png'), 'the control fetched nothing, so the blocked arm proves nothing').toBe(true);
		const imported = hits.length;
		await openArticle();
		// The rest of the article's fetches, for the report below: once every image in the article has settled
		// (loaded or failed). Not `networkidle`, which waits for 500 ms of quiet, a guess about time.
		await expect
			.poll(() => page.locator('article.st-read-article img').evaluateAll((imgs) => imgs.every((i) => (i as HTMLImageElement).complete)), {
				message: 'an image in the article never settled',
				timeout: 30_000,
			})
			.toBe(true);
		const loaded = [...new Set(hits.slice(imported))].sort();
		const reached = payloads.map((p) => p.name).filter((n) => loaded.includes(n));
		const absent = payloads.map((p) => p.name).filter((n) => !loaded.includes(n));
		test.info().annotations.push({ type: 'reached the Reading view', description: `${reached.length}: ${reached.join(', ')}` });
		test.info().annotations.push({ type: 'never reached it (escaped or sanitized upstream)', description: `${absent.length}: ${absent.join(', ')}` });
		console.log(`reached (${reached.length}): ${reached.join(', ')}\nnever reached (${absent.length}): ${absent.join(', ')}`);
	} finally {
		// `close` waits for every open connection to end, and the browser keeps its keep-alive connections to this
		// server open: without `closeAllConnections` the test hung here until its 300 s cap (2 of 10 runs under load).
		server.closeAllConnections();
		await new Promise<void>((r) => server.close(() => r()));
	}
};

test('the Reading view fetches none of a deck’s web references until the reader allows them @gecko', readingViewRefusesTheWeb);
test('the Reading view fetches none of a deck’s web references until the reader allows them (WebKit) @webkit-tablet', readingViewRefusesTheWeb);

// ── A Mermaid `click … href` link, clicked in the real Reading view (followups 2909-p5) ─────────
//
// Measured in a bare page on 2026-10-27 (engineering/decisions/2026-10-26-web-ref-fuzz.md, the
// Mermaid table): at the runtime's `securityLevel: 'strict'` a flowchart `click A href "…"` draws
// an `<a>`, nothing is fetched on render, and a click navigates. This drives the same link where a
// reader meets it: the Studio's Reading view, which has no content-security policy. It asserts that
// the address is not requested before the click (the diagram is held back until the reader allows
// it, then drawn), that the click reaches it, and it pins WHERE the browser goes: a NEW tab with no
// opener and no referrer, while the Studio stays where it was. An SVG link carries none of the
// `target="_blank"` an HTML link gets, so the Reading view routes the click through the one link rule
// every surface uses (lib/core/link-open.mjs `openWebLinkClick`; owner, 2026-12-26: "diagram links yes").
// A host that let the link take the Studio's own tab again fails here.
//
// The address is `https:` because a deck links only to a slide, an https page, an email or a phone
// (content-policy.js `linkHrefKind`, #4352, owner decision 2026-12-18): an `http:` address draws as
// plain text, and an earlier loopback `http://127.0.0.1` link here stopped being a link at all. The
// page is this spec's own: the context answers the example host and logs each request, as
// link-safety.spec.ts does, so nothing leaves the machine.
const DIAGRAM_LINK = 'https://example.com/diagram-link';
const TEXT_LINK = 'https://example.com/text-link';
type Page = import('@playwright/test').Page;
type Locator = import('@playwright/test').Locator;

/** Answer the example host here, and log each request: its path, and its Referer ('' for none on every engine:
 *  WebKit sends an empty header, the others none, as link-safety.spec.ts reads it). */
async function stubExample(page: Page) {
	const hits: { path: string; referer: string }[] = [];
	await page.context().route(/^https:\/\/example\.com\//, (route) => {
		hits.push({ path: new URL(route.request().url()).pathname, referer: route.request().headers().referer ?? '' });
		return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>clicked</title><p>the link landed here</p>' });
	});
	return hits;
}

// Every way a reader opens a link: link-safety.spec.ts's click kinds, plus Enter on the focused link. Each one must
// open ONE new tab at the address, with no opener and no referrer, and leave the Studio where it was. Exactly one
// matters here: an HTML link also carries `target="_blank"`, so a default the handler failed to stop would open twice.
const OPENS: { name: string; open: (link: Locator) => Promise<void> }[] = [
	{ name: 'plain click', open: (l) => l.click() },
	{ name: 'middle click', open: (l) => l.click({ button: 'middle' }) },
	{ name: 'Control click', open: (l) => l.click({ modifiers: ['Control'] }) },
	{ name: 'Meta click', open: (l) => l.click({ modifiers: ['Meta'] }) },
	{ name: 'Shift click', open: (l) => l.click({ modifiers: ['Shift'] }) },
	{ name: 'Alt click', open: (l) => l.click({ modifiers: ['Alt'] }) },
	{
		name: 'Enter',
		open: async (l) => {
			await l.focus();
			await l.press('Enter');
		},
	},
];
// A phone has no mouse buttons or keys: one tap.
const TAP: typeof OPENS = [{ name: 'tap', open: (l) => l.tap() }];

async function eachOpensOneNewTab(page: Page, article: Locator, link: Locator, url: string, hits: { path: string; referer: string }[], opens: typeof OPENS) {
	const studioUrl = page.url();
	const path = new URL(url).pathname;
	for (const { name, open } of opens) {
		const before = hits.filter((h) => h.path === path).length;
		const tab = page.context().waitForEvent('page', { timeout: 20_000 });
		await open(link);
		const opened = await tab;
		await expect(opened, `${name}: the new tab did not land on the address`).toHaveURL(url);
		const mine = hits.filter((h) => h.path === path);
		expect(mine.length, `${name}: the address was requested ${mine.length - before} times`).toBe(before + 1);
		expect(mine.at(-1)?.referer, `${name}: the link address was sent the Studio as its referrer`).toBe('');
		expect(await opened.evaluate(() => window.opener), `${name}: the new tab can reach back into the Studio`).toBeNull();
		expect(page.context().pages(), `${name}: opened more than one tab`).toHaveLength(2);
		// The Studio stays where the reader was: same address, the article still open.
		expect(page.url(), `${name}: the Studio moved`).toBe(studioUrl);
		await expect(article).toBeVisible();
		await opened.close();
	}
}

/** On a phone the Studio is reached wide (the editor is a swapped pane there), then shrunk; the link is tapped. */
async function startWide(page: Page) {
	const phone = page.viewportSize() ?? { width: 393, height: 659 };
	await page.setViewportSize({ width: 1440, height: 900 });
	return phone;
}

const diagramLinkOpensANewTab = (phoneSize: boolean) => async ({ page }: { page: Page }) => {
	const hits = await stubExample(page);
	const phone = phoneSize ? await startWide(page) : null;
	const deck = ['# A diagram with a link', '', '```mermaid', 'flowchart LR', '  A[Open the report] --> B[Done]', `  click A href "${DIAGRAM_LINK}"`, '```'].join('\n');
	await gotoStudio(page);
	await setEditorContent(page, deck);
	const notice = page.locator('[data-slot="web-images"]');
	// The link's address is a web reference, so the diagram is held back until it is allowed.
	await expect(notice).toHaveAttribute('data-state', 'blocked', { timeout: 60_000 });
	await notice.getByRole('button', { name: /^Import \d+ pictures? from/ }).click();
	await expect(notice).toHaveAttribute('data-state', 'loaded');
	await page.getByRole('button', { name: CHROME.postureStops[0] }).click();
	await page.getByRole('button', { name: CHROME.readArticle }).click();
	const article = page.locator('article.st-read-article');
	await expect(article).toBeVisible({ timeout: 60_000 });
	const link = article.locator('svg a').first();
	await expect(link, 'the Reading view drew no anchor for the click link').toBeAttached({ timeout: 60_000 });
	// An absence again: a drawn link must not fetch its address. Same barriers: the article has
	// settled, and a witness has landed.
	await documentSettled(page, 'article.st-read-article');
	await witnessLanded(page.context(), { udp: false });
	expect(hits, 'the diagram link was requested before anyone clicked it').toEqual([]);
	if (phone) {
		await page.setViewportSize(phone);
		await link.scrollIntoViewIfNeeded();
	}
	await eachOpensOneNewTab(page, article, link, DIAGRAM_LINK, hits, phone ? TAP : OPENS);
	test.info().annotations.push({ type: 'a diagram link click goes to', description: 'a new tab' });
};

test('a Mermaid click link in the Reading view fetches nothing until clicked, then opens a new tab @gecko', diagramLinkOpensANewTab(false));
test('a Mermaid click link in the Reading view fetches nothing until clicked, then opens a new tab (WebKit) @webkit-tablet', diagramLinkOpensANewTab(false));
test('a Mermaid click link in the Reading view opens a new tab when tapped on a phone @webkit-phone', diagramLinkOpensANewTab(true));

// A Markdown link beside the diagram one: an HTML link already carried `target="_blank"`, and now the Reading view's
// click rule takes it as well, so both kinds open the same way (lib/core/link-open.mjs `openWebLinkClick`).
const textLinkOpensANewTab = (phoneSize: boolean) => async ({ page }: { page: Page }) => {
	const hits = await stubExample(page);
	const phone = phoneSize ? await startWide(page) : null;
	await gotoStudio(page);
	await setEditorContent(page, ['# A slide with a link', '', `Read [the report](${TEXT_LINK}) first.`].join('\n'));
	// The deck is drawn before the posture changes, as read-placed-photo.spec.ts waits for it.
	await expect(livePreview(page).getByRole('link', { name: 'the report' })).toBeVisible({ timeout: 60_000 });
	await page.getByRole('button', { name: CHROME.postureStops[0] }).click();
	await page.getByRole('button', { name: CHROME.readArticle }).click();
	const article = page.locator('article.st-read-article');
	const link = article.getByRole('link', { name: 'the report' });
	await expect(link).toBeVisible({ timeout: 60_000 });
	if (phone) {
		await page.setViewportSize(phone);
		await link.scrollIntoViewIfNeeded();
	}
	await eachOpensOneNewTab(page, article, link, TEXT_LINK, hits, phone ? TAP : OPENS);
};

test('a Markdown link in the Reading view opens a new tab @gecko', textLinkOpensANewTab(false));
test('a Markdown link in the Reading view opens a new tab (WebKit) @webkit-tablet', textLinkOpensANewTab(false));
test('a Markdown link in the Reading view opens a new tab when tapped on a phone @webkit-phone', textLinkOpensANewTab(true));

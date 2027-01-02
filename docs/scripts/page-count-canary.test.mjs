import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { BEACONS, withPolicy } from './csp.mjs';
import { ACCOUNT_ID, beaconProblems, countedProblems, PAGES, pageProblems, policyOf, releasedPageProblems, report, reportProblems, runChecks, SITE_TAGS } from './page-count-canary.mjs';
import { BEACON_SRC, BEACON_SRI, LOADER_TAG, REPORT_ORIGIN, SITE_TOKENS, withLoader } from './web-analytics.mjs';

const OWN = ['https://feybon.com', 'https://feybon.studio'];
const SKELETON = '<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body>hi</body></html>';
/** A page the way the build writes it: the loader step, then the policy step with the beacon allowance. */
const built = (html = SKELETON) => withPolicy(withLoader(html), BEACONS[BEACON_SRC], OWN);
const BYTES = Buffer.from('/* a stand-in beacon */');
const SRI = `sha512-${createHash('sha512').update(BYTES).digest('base64')}`;
const GRAPHQL = 'https://api.cloudflare.com/client/v4/graphql';
const TOKEN = 'test-token';
const OPTS = { sri: SRI, token: TOKEN };

/** A fake fetch: a live site where every link holds, with overrides per URL prefix. */
function site(over = {}) {
	return async (url, init = {}) => {
		for (const [prefix, fn] of Object.entries(over)) if (url.startsWith(prefix)) return fn(url, init);
		if (url.startsWith(BEACON_SRC)) return new Response(BYTES, { headers: { 'access-control-allow-origin': '*' } });
		if (url.startsWith(GRAPHQL)) return Response.json({ data: { viewer: { accounts: [{ rumPageloadEventsAdaptiveGroups: [{ count: 3 }] }] } }, errors: null });
		if (url.startsWith(REPORT_ORIGIN))
			return new Response('', { headers: { 'access-control-allow-origin': init.headers.Origin, 'access-control-allow-methods': 'POST,OPTIONS' } });
		return new Response(built());
	};
}

describe('page-count canary: a live page', () => {
	it('passes a page built by the real steps', () => {
		expect(pageProblems(built())).toEqual([]);
	});

	it('fails a page without the loader, so a skipped build step is caught', () => {
		const html = withPolicy(SKELETON, BEACONS[BEACON_SRC], OWN);
		expect(pageProblems(html).join('\n')).toMatch(/loader: 0 on the page/);
	});

	it('fails a page with two loaders, which would count twice', () => {
		const html = built().replace('</head>', `${LOADER_TAG}</head>`);
		expect(pageProblems(html).join('\n')).toMatch(/loader: 2 on the page/);
	});

	it('fails a page whose loader is stale (another token), so a deploy that lags main is caught', () => {
		// A deploy built from an older main: its loader and its policy agree with each other, not with this checkout.
		const stale = withPolicy(withLoader(SKELETON).replace(SITE_TOKENS['feybon.com'], '0'.repeat(32)), BEACONS[BEACON_SRC], OWN);
		const problems = pageProblems(stale).join('\n');
		expect(problems).toMatch(/none current/);
		expect(problems).toMatch(/lacks the loader’s hash/);
	});

	it('feybon.studio serves a release older than main: its own loader passes, and a broken one still fails', async () => {
		const older = (from, to) => withPolicy(withLoader(SKELETON).replaceAll(from, to), BEACONS[BEACON_SRC], OWN);
		// Another loader than main's, whole in itself. The same page on feybon.com, which follows main, is a fault.
		const changed = older('navigator.webdriver', 'navigator.webdriver||0');
		expect(pageProblems(changed)).not.toEqual([]);
		expect(releasedPageProblems(changed, 'feybon.studio')).toEqual([]);
		expect(releasedPageProblems(older(SITE_TOKENS['feybon.studio'], '0'.repeat(32)), 'feybon.studio').join()).toMatch(/lacks the token/);
		expect(releasedPageProblems(SKELETON, 'feybon.studio').join()).toMatch(/0 on the page/);
		expect(releasedPageProblems(withLoader(SKELETON), 'feybon.studio').join()).toMatch(/the page has none/);
		expect(releasedPageProblems(built().replace(/'sha256-[^']+'/g, ''), 'feybon.studio').join()).toMatch(/loader’s hash/);
		// A release that names an older beacon file: that file is read, and its bytes must match what the page asks for.
		const oldFile = (sri) => withPolicy(withLoader(SKELETON).replace(BEACON_SRC, `${BEACON_SRC}-old`).replace(BEACON_SRI, sri), { 'script-src': [`${BEACON_SRC}-old`], 'connect-src': [REPORT_ORIGIN] }, OWN);
		const problems = async (page) => (await runChecks(site({ 'https://feybon.studio': () => new Response(page) }), { ...OPTS, sites: ['feybon.studio'] })).flatMap((r) => r.problems);
		expect(await problems(oldFile(SRI))).toEqual([]);
		expect((await problems(oldFile(BEACON_SRI))).join()).toMatch(/its bytes changed/);
	});

	it('fails a page whose policy does not admit the beacon or its report host', () => {
		const html = withPolicy(withLoader(SKELETON), {}, OWN);
		const problems = pageProblems(html);
		expect(problems).toContain(`policy: script-src lacks ${BEACON_SRC}`);
		expect(problems).toContain(`policy: connect-src lacks ${REPORT_ORIGIN}`);
	});

	it('fails a page with no policy at all', () => {
		expect(pageProblems(withLoader(SKELETON))).toContain('policy: the page has none');
	});

	it('reads a policy into directives', () => {
		const p = policyOf(built());
		expect(p['script-src'].has(BEACON_SRC)).toBe(true);
		expect(p['connect-src'].has(REPORT_ORIGIN)).toBe(true);
		expect(policyOf(SKELETON)).toBeNull();
	});
});

describe('page-count canary: the beacon file and the report host', () => {
	it('passes the pinned file when it answers with CORS and the pinned bytes', async () => {
		expect(await beaconProblems(site(), SRI)).toEqual([]);
	});

	it('fails a retired file, a file without CORS, and changed bytes', async () => {
		expect(await beaconProblems(site({ [BEACON_SRC]: () => new Response('gone', { status: 404 }) }), SRI)).toEqual([`beacon: ${BEACON_SRC} answered 404`]);
		expect((await beaconProblems(site({ [BEACON_SRC]: () => new Response(BYTES) }), SRI)).join()).toMatch(/no access-control-allow-origin/);
		const changed = site({ [BEACON_SRC]: () => new Response('/* new */', { headers: { 'access-control-allow-origin': '*' } }) });
		expect((await beaconProblems(changed, SRI)).join()).toMatch(/bytes changed/);
	});

	it('checks the report host with a preflight only: it never POSTs a visit', async () => {
		const seen = [];
		const spy = async (url, init = {}) => {
			seen.push([url, init.method ?? 'GET']);
			return site()(url, init);
		};
		await runChecks(spy, OPTS);
		const toReport = seen.filter(([u]) => u.startsWith(REPORT_ORIGIN));
		expect(toReport.length).toBe(Object.keys(PAGES).length);
		for (const [, method] of toReport) expect(method).toBe('OPTIONS');
		// The one POST is the read-only analytics query; nothing is POSTed anywhere a visit could count.
		expect(seen.filter(([, m]) => m === 'POST').every(([u]) => u === GRAPHQL)).toBe(true);
	});

	it('fails a report host that moved, refuses the site, or refuses POST', async () => {
		expect(await reportProblems('feybon.com', site({ [REPORT_ORIGIN]: () => new Response('', { status: 404 }) }))).toHaveLength(1);
		const other = site({ [REPORT_ORIGIN]: () => new Response('', { headers: { 'access-control-allow-origin': 'https://x.example', 'access-control-allow-methods': 'POST' } }) });
		expect((await reportProblems('feybon.com', other)).join()).toMatch(/does not allow https:\/\/feybon.com/);
		const noPost = site({ [REPORT_ORIGIN]: () => new Response('', { headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET' } }) });
		expect((await reportProblems('feybon.studio', noPost)).join()).toMatch(/does not allow POST/);
		const lenient = site({ [REPORT_ORIGIN]: () => new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': '*' } }) });
		expect(await reportProblems('feybon.com', lenient)).toEqual([]);
	});
});

describe('page-count canary: the counts in the dashboard', () => {
	const NOW = Date.parse('2026-12-27T12:00:00Z');
	const answering = (body, status = 200) => async () => (status === 200 ? Response.json(body) : new Response('', { status }));
	const groups = (...counts) => ({ data: { viewer: { accounts: [{ rumPageloadEventsAdaptiveGroups: counts.map((count) => ({ count })) }] } }, errors: null });

	it('names a Web Analytics site for every counted site', () => {
		expect(Object.keys(SITE_TAGS).sort()).toEqual(Object.keys(SITE_TOKENS).sort());
		for (const tag of Object.values(SITE_TAGS)) expect(tag).toMatch(/^[0-9a-f]{32}$/);
	});

	it('passes a site that recorded a page load in the window', async () => {
		expect(await countedProblems('feybon.com', TOKEN, answering(groups(5)), NOW)).toEqual([]);
	});

	it('fails a site that recorded none: a token Cloudflare refuses looks exactly like this', async () => {
		expect(await countedProblems('feybon.com', TOKEN, answering(groups()), NOW)).toEqual(['counted: feybon.com recorded no page load in the last 72 hours']);
		expect(await countedProblems('feybon.com', TOKEN, answering(groups(0)), NOW)).toHaveLength(1);
	});

	it('fails, never skips, without the token', async () => {
		let called = false;
		const spy = async () => {
			called = true;
			return Response.json(groups(1));
		};
		expect((await countedProblems('feybon.com', undefined, spy, NOW)).join()).toMatch(/CLOUDFLARE_ANALYTICS_TOKEN is not set/);
		expect(called).toBe(false);
	});

	it('fails when the API refuses: a bad status, a GraphQL error, or no account in the answer', async () => {
		expect((await countedProblems('feybon.com', TOKEN, answering({}, 403), NOW)).join()).toMatch(/answered 403/);
		expect((await countedProblems('feybon.com', TOKEN, answering({ data: null, errors: [{ message: 'not authorized' }] }), NOW)).join()).toMatch(/not authorized/);
		expect((await countedProblems('feybon.com', TOKEN, answering({ data: { viewer: { accounts: [] } }, errors: null }), NOW)).join()).toMatch(/no account data/);
	});

	it('asks for this site, in this account, over the last 72 hours, with the token only in the Authorization header', async () => {
		let sent;
		const spy = async (url, init) => {
			sent = { url, init };
			return Response.json(groups(1));
		};
		await countedProblems('feybon.studio', TOKEN, spy, NOW);
		expect(sent.url).toBe(GRAPHQL);
		expect(sent.init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
		const { query, variables } = JSON.parse(sent.init.body);
		expect(variables).toEqual({ a: ACCOUNT_ID, t: SITE_TAGS['feybon.studio'], since: '2026-12-24T12:00:00.000Z' });
		expect(query).toMatch(/rumPageloadEventsAdaptiveGroups/);
		expect(sent.init.body).not.toContain(TOKEN);
	});
});

describe('page-count canary: a whole run', () => {
	it('checks every page of every counted site, each report host and the beacon', async () => {
		expect(Object.keys(PAGES).sort()).toEqual(Object.keys(SITE_TOKENS).sort());
		const results = await runChecks(site(), OPTS);
		const pages = Object.values(PAGES).flat().length;
		expect(results).toHaveLength(pages + 2 * Object.keys(PAGES).length + 1);
		expect(results.every((r) => r.problems.length === 0)).toBe(true);
		expect(report(results)).toMatch(/^All 8 page-count checks passed/);
	});

	it('checks only the site that deployed, plus the beacon and the report host, when asked', async () => {
		const results = await runChecks(site(), { ...OPTS, sites: ['feybon.studio'] });
		expect(results.map((r) => r.what)).toEqual(['https://feybon.studio/', 'report for feybon.studio', 'beacon', 'counts for feybon.studio']);
		await expect(runChecks(site(), { ...OPTS, sites: ['feybon.org'] })).rejects.toThrow(/not a counted site/);
	});

	it('runs the chain and the counts apart, so the retry loop never re-reads the counts', async () => {
		const seen = [];
		const spy = async (url, init) => {
			seen.push(url);
			return site()(url, init);
		};
		const chainOnly = await runChecks(spy, { ...OPTS, counts: false });
		expect(chainOnly.some((r) => r.what.startsWith('counts for'))).toBe(false);
		expect(seen).not.toContain(GRAPHQL);
		const countsOnly = await runChecks(site(), { ...OPTS, chain: false });
		expect(countsOnly.map((r) => r.what)).toEqual(['counts for feybon.com', 'counts for feybon.studio']);
	});

	it('counts a request that throws as a failed check, never a skipped one', async () => {
		const results = await runChecks(
			async () => {
				throw new Error('network down');
			},
			OPTS,
		);
		expect(results.every((r) => r.problems.length === 1 && /network down/.test(r.problems[0]))).toBe(true);
		expect(report(results)).toMatch(/^\*\*Page counts may have stopped\*\*: 8 of 8/);
	});

	it('fails a page that is not there', async () => {
		const results = await runChecks(site({ 'https://feybon.studio/': () => new Response('', { status: 503 }) }), OPTS);
		expect(results.find((r) => r.what === 'https://feybon.studio/').problems).toEqual(['page: answered 503']);
	});
});

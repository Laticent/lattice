import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { BEACONS, withPolicy } from './csp.mjs';
import { beaconProblems, PAGES, pageProblems, policyOf, report, reportProblems, runChecks } from './page-count-canary.mjs';
import { BEACON_SRC, LOADER_TAG, REPORT_ORIGIN, SITE_TOKENS, withLoader } from './web-analytics.mjs';

const OWN = ['https://feybon.com', 'https://feybon.studio'];
const SKELETON = '<!doctype html><html><head><meta charset="utf-8"><title>t</title></head><body>hi</body></html>';
/** A page the way the build writes it: the loader step, then the policy step with the beacon allowance. */
const built = (html = SKELETON) => withPolicy(withLoader(html), BEACONS[BEACON_SRC], OWN);
const BYTES = Buffer.from('/* a stand-in beacon */');
const SRI = `sha512-${createHash('sha512').update(BYTES).digest('base64')}`;

/** A fake fetch: a live site where every link holds, with overrides per URL prefix. */
function site(over = {}) {
	return async (url, init = {}) => {
		for (const [prefix, fn] of Object.entries(over)) if (url.startsWith(prefix)) return fn(url, init);
		if (url.startsWith(BEACON_SRC)) return new Response(BYTES, { headers: { 'access-control-allow-origin': '*' } });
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
		await runChecks(spy, { sri: SRI });
		const toReport = seen.filter(([u]) => u.startsWith(REPORT_ORIGIN));
		expect(toReport.length).toBe(Object.keys(PAGES).length);
		for (const [, method] of toReport) expect(method).toBe('OPTIONS');
		expect(seen.some(([, m]) => m === 'POST')).toBe(false);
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

describe('page-count canary: a whole run', () => {
	it('checks every page of every counted site, each report host and the beacon', async () => {
		expect(Object.keys(PAGES).sort()).toEqual(Object.keys(SITE_TOKENS).sort());
		const results = await runChecks(site(), { sri: SRI });
		const pages = Object.values(PAGES).flat().length;
		expect(results).toHaveLength(pages + Object.keys(PAGES).length + 1);
		expect(results.every((r) => r.problems.length === 0)).toBe(true);
		expect(report(results)).toMatch(/^All 6 page-count checks passed/);
	});

	it('checks only the site that deployed, plus the beacon and the report host, when asked', async () => {
		const results = await runChecks(site(), { sites: ['feybon.studio'], sri: SRI });
		expect(results.map((r) => r.what)).toEqual(['https://feybon.studio/', 'report for feybon.studio', 'beacon']);
		await expect(runChecks(site(), { sites: ['feybon.org'], sri: SRI })).rejects.toThrow(/not a counted site/);
	});

	it('counts a request that throws as a failed check, never a skipped one', async () => {
		const results = await runChecks(
			async () => {
				throw new Error('network down');
			},
			{ sri: SRI },
		);
		expect(results.every((r) => r.problems.length === 1 && /network down/.test(r.problems[0]))).toBe(true);
		expect(report(results)).toMatch(/^\*\*Page counts may have stopped\*\*: 6 of 6/);
	});

	it('fails a page that is not there', async () => {
		const results = await runChecks(site({ 'https://feybon.studio/': () => new Response('', { status: 503 }) }), { sri: SRI });
		expect(results.find((r) => r.what === 'https://feybon.studio/').problems).toEqual(['page: answered 503']);
	});
});

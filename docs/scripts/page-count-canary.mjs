#!/usr/bin/env node
/**
 * THE PAGE-COUNT CANARY. Checks, against the LIVE sites, that every link in the page-count chain still
 * holds, so counting cannot stop in silence (engineering/decisions/2026-12-26-web-analytics.md §5).
 * Run after each deploy and daily by .github/workflows/page-count-canary.yml.
 *
 * Per counted site (SITE_TOKENS) it checks:
 *   loader  the page carries exactly one current loader (LOADER_TAG): the build step ran and the deploy shipped it;
 *           feybon.studio serves the last RELEASE while main moves on, so its loader is held to itself: our site's token,
 *           and the beacon file the page itself names (releasedPageProblems);
 *   policy  the page's own policy lets the loader run (its sha256) and admits exactly what BEACONS names;
 *   then, once:
 *   beacon  the pinned file still answers 200, with CORS, and its bytes still match BEACON_SRI;
 *   report  the report host still accepts a POST (a CORS preflight, which counts nothing). It allows any origin today,
 *           so this proves the host and its path are alive, not that it accepts our sites in particular;
 *   and per site, last:
 *   counted the site's Web Analytics site recorded at least one page load in the last WINDOW_HOURS (GraphQL, read-only).
 *           The checks above cannot see a token Cloudflare rejects: the report host answers every probe short of a real
 *           page load the same for a valid and a made-up token (measured 2026-12-26, when feybon.com's token was
 *           refused). Needs CLOUDFLARE_ANALYTICS_TOKEN (Account Analytics: Read); without it the check FAILS, never skips.
 * It never sends a visit: no request here adds to a count.
 *
 * Usage: node scripts/page-count-canary.mjs [--md report.md] [--wait <minutes>] [--site <host>]
 *   --md    also write a Markdown report (the issue body)
 *   --wait  retry a failing run every 30 s for up to <minutes>: GitHub Pages caches a page for 10 minutes and ignores the
 *           query string, so after a deploy only waiting outlasts the old page; a short wait also rides out one network blip
 *   --site  check only this site's pages (after its own deploy: the other site may still be deploying another commit);
 *           the beacon file and the report host are checked on every run
 * Exit: 0 every check passed; 1 a check failed. The last line is `checked=<n> failed=<n>`, which the workflow reads.
 */

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BEACONS, sha256 } from './csp.mjs';
import { BEACON_SRC, BEACON_SRI, loaderSource, loaderState, loadersIn, REPORT_ORIGIN, SITE_TOKENS } from './web-analytics.mjs';

/** The pages read on each counted site: the docs home and one docs page; the Studio's one page. */
export const PAGES = Object.freeze({
	'feybon.com': ['/', '/privacy/'],
	'feybon.studio': ['/'],
});

/** The site that changes with a release, not with main (engineering/decisions/2027-01-01-app-updates.md §2). */
const RELEASED_SITE = 'feybon.studio';

const REPORT_URL = `${REPORT_ORIGIN}/cdn-cgi/rum`;
const GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';
/** The Laticent Cloudflare account (also in studio-publish.yml and docs-preview.yml; an id, not a secret). */
export const ACCOUNT_ID = '8545f0383e6ec803f5518a048f9ae266';
/** Each counted site's Web Analytics site_tag, for reading its counts (rum/site_info/list, 2026-12-26). */
export const SITE_TAGS = Object.freeze({
	'feybon.com': '6a38c9605250475781ffd20a5d08cf9b',
	'feybon.studio': '9b612f79138f46cabd48861cecb3b691',
});
/** fetch with a 20 s limit, so one hung request fails its check instead of running the job into its timeout. */
const timedFetch = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
const META_RE = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/i;

/** The page's policy as { directive: Set(sources) }, or null when the page has none. PURE. */
export function policyOf(html) {
	const m = html.match(META_RE);
	if (!m) return null;
	const out = {};
	for (const part of m[1].split(';')) {
		const [name, ...sources] = part.trim().split(/\s+/);
		if (name) out[name] = new Set(sources);
	}
	return out;
}

/** The problems with one live page, [] when it would count. PURE. */
export function pageProblems(html) {
	const problems = [];
	const { count, current } = loaderState(html);
	if (count !== 1 || !current) problems.push(`loader: ${count} on the page, ${current ? 'one current' : 'none current'} (want exactly one current)`);
	const policy = policyOf(html);
	if (!policy) return [...problems, 'policy: the page has none'];
	if (!policy['script-src']?.has(sha256(loaderSource()))) problems.push('policy: script-src lacks the loader’s hash, so the loader cannot run');
	for (const [directive, sources] of Object.entries(BEACONS[BEACON_SRC]))
		for (const s of sources) if (!policy[directive]?.has(s)) problems.push(`policy: ${directive} lacks ${s}`);
	return problems;
}

/** The beacon file a loader starts, and the integrity hash it asks for. PURE. */
export const beaconOf = (loader) => ({ src: /\.src="([^"]+)"/.exec(loader)?.[1], sri: /\.integrity="([^"]+)"/.exec(loader)?.[1] });

/** The problems with a page built from an older commit than this checkout, [] when it would count: it is held to its own
 *  loader, not to main's. PURE. */
export function releasedPageProblems(html, site) {
	const loaders = loadersIn(html);
	if (loaders.length !== 1) return [`loader: ${loaders.length} on the page (want exactly one)`];
	const { src, sri } = beaconOf(loaders[0]);
	const problems = [];
	if (!loaders[0].includes(SITE_TOKENS[site])) problems.push(`loader: it lacks the token of ${site}`);
	if (!src || !sri) problems.push('loader: it names no beacon file with an integrity hash');
	const policy = policyOf(html);
	if (!policy) return [...problems, 'policy: the page has none'];
	const wants = [['script-src', sha256(loaders[0]), 'the loader’s hash, so the loader cannot run'], ['script-src', src, src], ['connect-src', REPORT_ORIGIN, REPORT_ORIGIN]];
	for (const [directive, source, what] of wants) if (!policy[directive]?.has(source)) problems.push(`policy: ${directive} lacks ${what}`);
	return problems;
}

/** The problems with a beacon file, [] when it would load: main's pinned one, or the one a released page names. */
export async function beaconProblems(get = timedFetch, sri = BEACON_SRI, src = BEACON_SRC) {
	const res = await get(src);
	if (res.status !== 200) return [`beacon: ${src} answered ${res.status}`];
	const problems = [];
	if (!res.headers.get('access-control-allow-origin')) problems.push('beacon: no access-control-allow-origin, so the integrity check refuses it');
	const got = `sha512-${createHash('sha512').update(Buffer.from(await res.arrayBuffer())).digest('base64')}`;
	if (got !== sri) problems.push(`beacon: its bytes changed (${got.slice(0, 22)}…), so the integrity check refuses it`);
	return problems;
}

/** The problems with the report host for one site's origin, [] when it would accept the report. */
export async function reportProblems(site, get = timedFetch) {
	const origin = `https://${site}`;
	const res = await get(REPORT_URL, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' } });
	if (res.status < 200 || res.status > 299) return [`report: ${REPORT_URL} answered ${res.status} to ${site}`];
	const allow = res.headers.get('access-control-allow-origin');
	const methods = res.headers.get('access-control-allow-methods') ?? '';
	if (allow !== origin && allow !== '*') return [`report: ${REPORT_URL} does not allow ${origin}`];
	if (!/\bPOST\b|^\s*\*\s*$/i.test(methods)) return [`report: ${REPORT_URL} does not allow POST`];
	return [];
}

/** How far back the counts check looks. 72 hours, not 24: at a few page loads a day (feybon.com 7, feybon.studio 3,
 *  measured 2026-12-26) a whole day with none is ordinary, and each would file and then close the issue. Three days
 *  still catches a broken token or site within the week the dashboards are read in (command center, 2026-12-26). */
export const WINDOW_HOURS = 72;

/** The problems with one site's counts, [] when it recorded a page load in the WINDOW_HOURS before `now`. */
export async function countedProblems(site, token, get = timedFetch, now = Date.now()) {
	if (!token) return ['counted: CLOUDFLARE_ANALYTICS_TOKEN is not set, so the counts cannot be read'];
	const query = `query($a:String!,$t:String!,$since:Time!){viewer{accounts(filter:{accountTag:$a}){rumPageloadEventsAdaptiveGroups(limit:1,filter:{siteTag:$t,datetime_geq:$since}){count}}}}`;
	const variables = { a: ACCOUNT_ID, t: SITE_TAGS[site], since: new Date(now - WINDOW_HOURS * 3600_000).toISOString() };
	const res = await get(GRAPHQL_URL, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables }) });
	if (res.status !== 200) return [`counted: the analytics API answered ${res.status}`];
	const body = await res.json();
	if (body.errors?.length) return [`counted: the analytics API refused the query: ${body.errors.map((e) => e.message).join('; ')}`];
	const groups = body.data?.viewer?.accounts?.[0]?.rumPageloadEventsAdaptiveGroups;
	if (!Array.isArray(groups)) return ['counted: the analytics API returned no account data (check the token can read this account)'];
	const count = groups.reduce((n, g) => n + (g.count ?? 0), 0);
	return count > 0 ? [] : [`counted: ${site} recorded no page load in the last ${WINDOW_HOURS} hours`];
}

/** Every check, as [{ what, problems }]. A request that throws is a failed check, never a skipped one. `chain` runs the
 *  page, report and beacon checks, `counts` the dashboard counts; main() retries only the chain, which waiting can fix. */
export async function runChecks(get = timedFetch, { sites = Object.keys(PAGES), sri = BEACON_SRI, token = process.env.CLOUDFLARE_ANALYTICS_TOKEN, now = Date.now(), chain = true, counts = true } = {}) {
	const results = [];
	const attempt = async (what, fn) => {
		try {
			results.push({ what, problems: await fn() });
		} catch (err) {
			results.push({ what, problems: [`${what}: ${err.message}`] });
		}
	};
	for (const site of sites) if (!PAGES[site]) throw new Error(`not a counted site: ${site} (one of ${Object.keys(PAGES).join(', ')})`);
	for (const site of chain ? sites : []) {
		for (const p of PAGES[site]) {
			const url = `https://${site}${p}`;
			await attempt(url, async () => {
				const res = await get(url);
				if (res.status !== 200) return [`page: answered ${res.status}`];
				const html = await res.text();
				if (site !== RELEASED_SITE) return pageProblems(html);
				const own = beaconOf(loadersIn(html)[0] ?? '');
				const other = own.src && own.sri && (own.src !== BEACON_SRC || own.sri !== BEACON_SRI);
				return [...releasedPageProblems(html, site), ...(other ? await beaconProblems(get, own.sri, own.src) : [])];
			});
		}
		await attempt(`report for ${site}`, () => reportProblems(site, get));
	}
	if (chain) await attempt('beacon', () => beaconProblems(get, sri));
	for (const site of counts ? sites : []) await attempt(`counts for ${site}`, () => countedProblems(site, token, get, now));
	return results;
}

/** The Markdown report. PURE. */
export function report(results) {
	const failed = results.filter((r) => r.problems.length);
	const lines = [
		failed.length ? `**Page counts may have stopped**: ${failed.length} of ${results.length} checks failed.` : `All ${results.length} page-count checks passed.`,
		'',
		'| Check | Result |',
		'|---|---|',
		...results.map((r) => `| ${r.what} | ${r.problems.length ? r.problems.join('<br>') : 'ok'} |`),
		'',
		'What each check means and how to fix it: `docs/scripts/page-count-canary.mjs` and `engineering/decisions/2026-12-26-web-analytics.md`.',
	];
	return lines.join('\n');
}

async function main() {
	const arg = (name) => {
		const i = process.argv.indexOf(name);
		return i < 0 ? undefined : process.argv[i + 1];
	};
	const md = arg('--md');
	const deadline = Date.now() + Number(arg('--wait') ?? 0) * 60_000;
	const opts = arg('--site') ? { sites: [arg('--site')] } : {};
	// Retry only the chain (a CDN still serving the old page, a network blip); a site's counts do not change in minutes.
	let results = await runChecks(undefined, { ...opts, counts: false });
	while (results.some((r) => r.problems.length) && Date.now() < deadline) {
		await new Promise((r) => setTimeout(r, 30_000));
		results = await runChecks(undefined, { ...opts, counts: false });
	}
	results = [...results, ...(await runChecks(undefined, { ...opts, chain: false }))];
	const failed = results.filter((r) => r.problems.length).length;
	for (const r of results) console.log(`${r.problems.length ? 'FAIL' : 'ok  '} ${r.what}${r.problems.map((p) => `\n       ${p}`).join('')}`);
	if (md) fs.writeFileSync(md, `${report(results)}\n`);
	console.log(`checked=${results.length} failed=${failed}`);
	process.exit(failed ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

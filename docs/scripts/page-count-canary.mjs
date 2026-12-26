#!/usr/bin/env node
/**
 * THE PAGE-COUNT CANARY. Checks, against the LIVE sites, that every link in the page-count chain still
 * holds, so counting cannot stop in silence (engineering/decisions/2026-12-26-web-analytics.md §5).
 * Run after each deploy and daily by .github/workflows/page-count-canary.yml.
 *
 * Per counted site (SITE_TOKENS) it checks:
 *   loader  the page carries exactly one current loader (LOADER_TAG): the build step ran and the deploy shipped it;
 *   policy  the page's own policy lets the loader run (its sha256) and admits exactly what BEACONS names;
 *   then, once:
 *   beacon  the pinned file still answers 200, with CORS, and its bytes still match BEACON_SRI;
 *   report  the report host still accepts a POST (a CORS preflight, which counts nothing). It allows any origin today,
 *           so this proves the host and its path are alive, not that it accepts our sites in particular.
 * It never sends a visit: no request here reaches a dashboard.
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
import { BEACON_SRC, BEACON_SRI, loaderSource, loaderState, REPORT_ORIGIN } from './web-analytics.mjs';

/** The pages read on each counted site: the docs home and one docs page; the Studio's one page. */
export const PAGES = Object.freeze({
	'feybon.com': ['/', '/privacy/'],
	'feybon.studio': ['/'],
});

const REPORT_URL = `${REPORT_ORIGIN}/cdn-cgi/rum`;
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

/** The problems with the pinned beacon file, [] when it would load. `sri` is a parameter for the tests only. */
export async function beaconProblems(get = timedFetch, sri = BEACON_SRI) {
	const res = await get(BEACON_SRC);
	if (res.status !== 200) return [`beacon: ${BEACON_SRC} answered ${res.status}`];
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

/** Every check, as [{ what, problems }]. A request that throws is a failed check, never a skipped one. */
export async function runChecks(get = timedFetch, { sites = Object.keys(PAGES), sri = BEACON_SRI } = {}) {
	const results = [];
	const attempt = async (what, fn) => {
		try {
			results.push({ what, problems: await fn() });
		} catch (err) {
			results.push({ what, problems: [`${what}: ${err.message}`] });
		}
	};
	for (const site of sites) {
		if (!PAGES[site]) throw new Error(`not a counted site: ${site} (one of ${Object.keys(PAGES).join(', ')})`);
		for (const p of PAGES[site]) {
			const url = `https://${site}${p}`;
			await attempt(url, async () => {
				const res = await get(url);
				if (res.status !== 200) return [`page: answered ${res.status}`];
				return pageProblems(await res.text());
			});
		}
		await attempt(`report for ${site}`, () => reportProblems(site, get));
	}
	await attempt('beacon', () => beaconProblems(get, sri));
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
	let results = await runChecks(undefined, opts);
	while (results.some((r) => r.problems.length) && Date.now() < deadline) {
		await new Promise((r) => setTimeout(r, 30_000));
		results = await runChecks(undefined, opts);
	}
	const failed = results.filter((r) => r.problems.length).length;
	for (const r of results) console.log(`${r.problems.length ? 'FAIL' : 'ok  '} ${r.what}${r.problems.map((p) => `\n       ${p}`).join('')}`);
	if (md) fs.writeFileSync(md, `${report(results)}\n`);
	console.log(`checked=${results.length} failed=${failed}`);
	process.exit(failed ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

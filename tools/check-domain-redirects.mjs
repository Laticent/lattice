#!/usr/bin/env node
// Check that a domain forwards every page to feybon.com, path and query kept (#4223, owner decisions 3 and 4).
//
// The site moved to https://feybon.com. Each domain that forwards to it answers every page with a 301 whose Location is
// the same path on feybon.com. This reads the page list from a sitemap (the live one, or a local build's), then asks
// each forwarding host for every page, with redirects not followed, and reports each page that does not forward.
//
//   node tools/check-domain-redirects.mjs --from <host> [--from <host>…] [--to https://feybon.com]
//                                         [--sitemap <url|file>] [--limit N] [--concurrency 8]
//
// A host's home page may forward to another page: feybon.org's goes to /overview/ (the owner, 2026-12-26: "i am also
// wanting feybon.org to point to https://feybon.com/overview/"). ROOT_TARGETS holds each such case.
//
// --from is the host that should forward: feybon.org. No `--from` host is built in: the command center names each one
// when its redirect rule is in place. Never name the old domain the site left: it does not forward and has no web
// records (the owner, 2026-12-26: "it is best to avoid the old url"). Exit 1 when any page does not forward, 0 when
// every page does.

import fs from 'node:fs';
import { runAsScript } from '../lib/cli/run-as-script.mjs';

export const SITE = 'https://feybon.com';

/** A forwarding host whose home page lands on another page of the site, not on its home page. */
export const ROOT_TARGETS = Object.freeze({ 'feybon.org': '/overview/' });

/** Every `<loc>` in a sitemap or sitemap index. PURE. */
export function locs(xml) {
	return [...String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1]);
}

/** The URL a forwarding host is asked for, and the Location it must answer with. A probe query proves the query
 *  survives. PURE. */
export function probe(pageUrl, fromHost, to = SITE) {
	const u = new URL(pageUrl);
	const query = '?redirect-check=1';
	const target = u.pathname === '/' ? (ROOT_TARGETS[fromHost] ?? '/') : u.pathname;
	return { ask: `https://${fromHost}${u.pathname}${query}`, expect: `${to}${target}${query}` };
}

/** A verdict on one answer: null when it forwards as it must, else the reason. PURE. */
export function verdict(status, location, expected) {
	if (status !== 301) return `status ${status}, not 301`;
	if (location !== expected) return `Location ${location ?? '(none)'}, not ${expected}`;
	return null;
}

async function readSitemap(where, fetchImpl) {
	if (!/^https?:/.test(where)) return locs(fs.readFileSync(where, 'utf8'));
	const res = await fetchImpl(where);
	if (!res.ok) throw new Error(`${where}: HTTP ${res.status}`);
	return locs(await res.text());
}

/** Every page of the sitemap at `sitemap` (an index is followed one level down). */
export async function pages(sitemap, fetchImpl = fetch) {
	const top = await readSitemap(sitemap, fetchImpl);
	const nested = top.filter((u) => /\.xml$/.test(new URL(u).pathname));
	if (!nested.length) return top;
	const out = [];
	for (const u of nested) out.push(...(await readSitemap(u, fetchImpl)));
	return out;
}

/** Ask each host for each page; returns the failures as `{ ask, why }`. */
export async function check({ from, to = SITE, urls, concurrency = 8, fetchImpl = fetch }) {
	const jobs = from.flatMap((host) => urls.map((u) => probe(u, host, to)));
	const failures = [];
	let next = 0;
	const worker = async () => {
		while (next < jobs.length) {
			const job = jobs[next++];
			try {
				const res = await fetchImpl(job.ask, { redirect: 'manual' });
				const why = verdict(res.status, res.headers.get('location'), job.expect);
				if (why) failures.push({ ask: job.ask, why });
			} catch (e) {
				failures.push({ ask: job.ask, why: `request failed: ${e.message}` });
			}
		}
	};
	await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
	return { asked: jobs.length, failures };
}

export async function main(argv, fetchImpl = fetch) {
	const all = (name) => argv.flatMap((a, i) => (a === name && argv[i + 1] ? [argv[i + 1]] : []));
	const one = (name, dflt) => all(name).at(-1) ?? dflt;
	const from = all('--from');
	if (!from.length) {
		console.error('check-domain-redirects: name each forwarding host with --from <host>');
		return 2;
	}
	const to = one('--to', SITE);
	let urls = await pages(one('--sitemap', `${to}/sitemap-index.xml`), fetchImpl);
	const limit = Number(one('--limit', '0'));
	if (limit > 0) urls = urls.slice(0, limit);
	const { asked, failures } = await check({ from, to, urls, concurrency: Number(one('--concurrency', '8')), fetchImpl });
	for (const f of failures) console.error(`  ✗ ${f.ask}: ${f.why}`);
	console.log(`check-domain-redirects: ${asked - failures.length} of ${asked} pages forward to ${to} (${from.join(', ')})`);
	return failures.length ? 1 : 0;
}

if (runAsScript(import.meta.url)) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });

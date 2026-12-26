// tools/check-domain-redirects.mjs: every page of the sitemap forwards from each named host to feybon.com,
// path and query kept (#4223); feybon.org's home page goes to /overview/ (ROOT_TARGETS). A stubbed fetch stands in for the network, so the test passes or fails on the code.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const load = () => import('../../../tools/check-domain-redirects.mjs');

const INDEX = '<sitemapindex><sitemap><loc>https://feybon.com/sitemap-0.xml</loc></sitemap></sitemapindex>';
const PAGES = '<urlset><url><loc>https://feybon.com/</loc></url><url><loc>https://feybon.com/spec/ffm/</loc></url></urlset>';

/** Forward as the real rule does: the same path and query on feybon.com, and feybon.org's home page to /overview/. */
const forward = (url) => {
	const u = new URL(url);
	const p = u.host === 'feybon.org' && u.pathname === '/' ? '/overview/' : u.pathname;
	return [301, `https://feybon.com${p}${u.search}`];
};

/** A fetch that serves the two sitemaps and answers each forwarding request with `answer(url)`. */
function stub(answer) {
	const seen = [];
	const fetchImpl = async (url, opts = {}) => {
		seen.push({ url, redirect: opts.redirect });
		if (url === 'https://feybon.com/sitemap-index.xml') return new Response(INDEX);
		if (url === 'https://feybon.com/sitemap-0.xml') return new Response(PAGES);
		const [status, location] = answer(url);
		return new Response(null, { status, headers: location ? { location } : {} });
	};
	return { fetchImpl, seen };
}

test('a host that forwards every page with its path and query passes, and redirects are never followed', async () => {
	const { main } = await load();
	const { fetchImpl, seen } = stub(forward);
	assert.equal(await main(['--from', 'feybon.org'], fetchImpl), 0);
	const asked = seen.filter((s) => new URL(s.url).host === 'feybon.org');
	assert.deepEqual(asked.map((s) => s.url), ['https://feybon.org/?redirect-check=1', 'https://feybon.org/spec/ffm/?redirect-check=1']);
	assert.ok(asked.every((s) => s.redirect === 'manual'));
});

test('the failing arms: a 302, a dropped path and a dropped query each fail, and say why', async () => {
	const { check, pages } = await load();
	const urls = await pages('https://feybon.com/sitemap-index.xml', stub(() => [0]).fetchImpl);
	for (const [answer, why] of [
		[() => [302, 'https://feybon.com/'], /status 302, not 301/],
		[() => [301, 'https://feybon.com/?redirect-check=1'], /Location https:\/\/feybon\.com\/\?redirect-check=1, not https:\/\/feybon\.com\/spec\/ffm\//],
		[(url) => [301, url.replace(/^https:\/\/[^/]+/, 'https://feybon.com').replace(/\?.*$/, '')], /, not https:\/\/feybon\.com\/spec\/ffm\/\?redirect-check=1/],
		[() => [200, null], /status 200/],
		[(url) => [301, url.replace(/^https:\/\/[^/]+/, 'https://feybon.com')], /Location https:\/\/feybon\.com\/\?redirect-check=1, not https:\/\/feybon\.com\/overview\/\?redirect-check=1/],
	]) {
		const { failures, asked } = await check({ from: ['feybon.org'], urls, fetchImpl: stub(answer).fetchImpl });
		assert.equal(asked, 2);
		assert.ok(failures.length >= 1, String(answer));
		assert.ok(failures.some((f) => why.test(f.why)), `${failures.map((f) => f.why).join('; ')} names ${why}`);
	}
});

test('several hosts are each asked for every page; a local sitemap file works; no host means exit 2', async () => {
	const { check, main, pages } = await load();
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'redirects-'));
	const file = path.join(dir, 'sitemap-0.xml');
	fs.writeFileSync(file, PAGES);
	const urls = await pages(file);
	assert.deepEqual(urls, ['https://feybon.com/', 'https://feybon.com/spec/ffm/']);
	const { asked, failures } = await check({ from: ['a.example', 'b.example'], urls, fetchImpl: stub((url) => [301, url.replace(/^https:\/\/[^/]+/, 'https://feybon.com')]).fetchImpl });
	assert.equal(asked, 4);
	assert.deepEqual(failures, []);
	assert.equal(await main([], stub(() => [0]).fetchImpl), 2);
	fs.rmSync(dir, { recursive: true, force: true });
});

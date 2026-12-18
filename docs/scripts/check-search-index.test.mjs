// Unit tests for scripts/check-search-index.mjs. No site build: the pure checks read text, and the
// built-site checks run on a small dist/ written to a fresh temp directory per test.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkBuiltSite, checkSearchIndex, countIndexablePages, entryPath, hasPagefindBody, SEARCH_INDEX_FLOOR } from './check-search-index.mjs';

const entry = (pages, held = pages) => JSON.stringify({ version: 1, pages, index: { documentCount: held } });

describe('check-search-index', () => {
	it('passes an index at or above the floor', () => {
		expect(checkSearchIndex(entry(SEARCH_INDEX_FLOOR))).toEqual({ ok: true, pages: SEARCH_INDEX_FLOOR, problem: null });
		expect(checkSearchIndex(entry(SEARCH_INDEX_FLOOR + 1)).ok).toBe(true);
	});

	it('fails an empty file as "built empty"', () => {
		const r = checkSearchIndex('');
		expect(r.ok).toBe(false);
		expect(r.problem).toMatch(/built empty/);
	});

	it('fails a truncated file as "built empty or truncated"', () => {
		const r = checkSearchIndex(entry(200).slice(0, 30));
		expect(r.ok).toBe(false);
		expect(r.problem).toMatch(/built empty or truncated/);
	});

	it('fails a missing file and a file without a page count', () => {
		expect(checkSearchIndex(null).problem).toMatch(/not built/);
		expect(checkSearchIndex('{"version":1}').problem).toMatch(/built empty/);
		expect(checkSearchIndex('{"pages":"200","index":{"documentCount":200}}').problem).toMatch(/not numbers/);
	});

	it('fails an index one page short of the floor', () => {
		const r = checkSearchIndex(entry(SEARCH_INDEX_FLOOR - 1));
		expect(r.ok).toBe(false);
		expect(r.problem).toMatch(/floor is 186/);
	});

	it('counts what the index really holds, not only what it says', () => {
		const r = checkSearchIndex(entry(SEARCH_INDEX_FLOOR, SEARCH_INDEX_FLOOR - 1));
		expect(r).toMatchObject({ ok: false, pages: SEARCH_INDEX_FLOOR - 1 });
	});

	it('fails an index above the floor but short of the built pages', () => {
		const built = SEARCH_INDEX_FLOOR + 3;
		expect(checkSearchIndex(entry(built), { built }).ok).toBe(true);
		const r = checkSearchIndex(entry(built - 1), { built });
		expect(r).toEqual({ ok: false, pages: built - 1, problem: `the search index lost pages: ${built - 1} indexed, but ${built} built pages carry data-pagefind-body` });
	});
});

describe('hasPagefindBody', () => {
	it('finds the attribute on a tag, bare or valued', () => {
		expect(hasPagefindBody('<main class="x" data-pagefind-body>')).toBe(true);
		expect(hasPagefindBody('<main data-pagefind-body="">')).toBe(true);
		expect(hasPagefindBody('<div\n  data-pagefind-body\n>')).toBe(true);
	});

	it('ignores the words in prose, in escaped code and in a longer attribute name', () => {
		expect(hasPagefindBody('<p>mark it data-pagefind-body</p>')).toBe(false);
		expect(hasPagefindBody('<code>&lt;main data-pagefind-body&gt;</code>')).toBe(false);
		expect(hasPagefindBody('<main data-pagefind-body-x>')).toBe(false);
	});

	it('ignores a tag written inside a script or a comment', () => {
		expect(hasPagefindBody('<script>const t = "<main data-pagefind-body>";</script><main>x</main>')).toBe(false);
		expect(hasPagefindBody('<!-- <main data-pagefind-body> --><main>x</main>')).toBe(false);
		expect(hasPagefindBody('<script type="module">1</script><main data-pagefind-body>x</main>')).toBe(true);
		expect(hasPagefindBody('<script>"<main data-pagefind-body>"</script\t\n bar><main>x</main>')).toBe(false);
		expect(hasPagefindBody('<!-- <main data-pagefind-body> --!><main>x</main>')).toBe(false);
	});
});

describe('the built site', () => {
	let dist;
	const page = (rel, body) => {
		const file = path.join(dist, rel);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, `<!doctype html><html><body>${body}</body></html>`);
	};
	const index = (pages) => {
		fs.mkdirSync(path.dirname(entryPath(dist)), { recursive: true });
		fs.writeFileSync(entryPath(dist), entry(pages));
	};

	beforeEach(() => {
		dist = fs.mkdtempSync(path.join(os.tmpdir(), 'search-index-'));
		page('index.html', '<main data-pagefind-body>home</main>');
		page('docs/a/index.html', '<main data-pagefind-body>a</main>');
		page('components/b/index.html', '<main data-pagefind-body>b</main>');
		page('library/demo/index.html', '<main>a demo, out of the index by design</main>');
	});
	afterEach(() => fs.rmSync(dist, { recursive: true, force: true }));

	it('counts every page that carries the attribute', () => {
		expect(countIndexablePages(dist)).toBe(3);
	});

	it('passes an index that holds every built page', () => {
		index(3);
		expect(checkBuiltSite(dist, 1)).toEqual({ ok: true, pages: 3, built: 3, problem: null });
	});

	it('fails when a page drops out of the index', () => {
		index(2);
		const r = checkBuiltSite(dist, 1);
		expect(r.ok).toBe(false);
		expect(r.problem).toMatch(/2 indexed, but 3 built pages/);
	});

	it('fails a site with no index at all', () => {
		expect(checkBuiltSite(dist, 1).problem).toMatch(/not built/);
	});
});

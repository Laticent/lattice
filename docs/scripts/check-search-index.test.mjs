// Unit tests for scripts/check-search-index.mjs. No build: the checker reads the entry file's text.

import { describe, expect, it } from 'vitest';
import { checkSearchIndex, SEARCH_INDEX_FLOOR } from './check-search-index.mjs';

const entry = (pages) => JSON.stringify({ version: '1.4.0', languages: { en: { hash: 'en_x', wasm: 'en', page_count: pages } } });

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
		expect(checkSearchIndex('{"languages":{}}').problem).toMatch(/built empty/);
		expect(checkSearchIndex('{"languages":{"en":{"page_count":"200"}}}').problem).toMatch(/not a number/);
	});

	it('fails an index one page short of the floor', () => {
		const r = checkSearchIndex(entry(SEARCH_INDEX_FLOOR - 1));
		expect(r.ok).toBe(false);
		expect(r.problem).toMatch(/lost pages/);
	});
});

// @vitest-environment node
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { guidesFor, LAYOUT_GUIDES } from './component-guides.mjs';

// The layout pages link to the Status and labels guide through this map. A
// layout rename or a moved guide page would otherwise leave a link that 404s
// with nothing to catch it, so both ends are pinned here.

const docsRoot = join(__dirname, '..', '..');
const repoRoot = join(docsRoot, '..');
const require = createRequire(import.meta.url);
const { loadAll } = require(join(repoRoot, 'lib/layouts/index.js'));
const names = new Set(loadAll().map((m: { name: string }) => m.name));

function pageExists(slug: string) {
	const base = join(docsRoot, 'src/content/docs', slug);
	return ['.md', '.mdx', '/index.md', '/index.mdx'].some((ext) => existsSync(base + ext));
}

describe('component guide links', () => {
	it('names only layouts that exist', () => {
		const missing = Object.keys(LAYOUT_GUIDES).filter((n) => !names.has(n));
		expect(missing).toEqual([]);
	});

	it('points only at guide pages that exist', () => {
		const dead = Object.values(LAYOUT_GUIDES)
			.flat()
			.map((g) => g.slug)
			.filter((slug) => !pageExists(slug));
		expect(dead).toEqual([]);
	});

	it('returns an empty list for a layout with no guide', () => {
		expect(guidesFor('title')).toEqual([]);
	});
});

import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentSources } from './lastmod.mjs';

const REPO = path.resolve(__dirname, '../../..');

describe('contentSources', () => {
	it('maps each kind of page to its main-content source', () => {
		expect(contentSources('/', REPO)).toEqual(['docs/src/pages/index.astro']);
		expect(contentSources('/features/', REPO)).toEqual(['docs/src/pages/features.astro']);
		// The index renders the whole catalog, so every layout is its content.
		expect(contentSources('/layouts/', REPO)).toEqual(['docs/src/pages/layouts/index.astro', 'lib/layouts', 'lib/plugins/chart-family/kinds']);
		expect(contentSources('/layouts/statement/quote/', REPO)).toEqual(['lib/layouts/statement/quote']);
		expect(contentSources('/layouts/chart/bar/', REPO)).toEqual(['lib/plugins/chart-family/kinds/bar']);
		expect(contentSources('/plugins/math/learn/', REPO)).toEqual(['docs/src/content/catalog/plugins/math.md']);
		expect(contentSources('/libraries/filo/learn/', REPO)).toEqual(['docs/src/content/catalog/libraries/filo.md']);
		expect(contentSources('/releases/1.0.0/', REPO)).toEqual(['release-notes/1.0.0.md']);
		expect(contentSources('/getting-started/', REPO)?.[0]).toMatch(/^docs\/src\/content\/docs\/getting-started\.mdx?$/);
	});

	it('returns null for a route it does not know, so the gate asks for a mapping', () => {
		expect(contentSources('/no-such-page/', REPO)).toBeNull();
		expect(contentSources('/plugins/no-such-plugin/', REPO)).toBeNull();
		expect(contentSources('/releases/0.0.1/', REPO)).toBeNull();
		expect(contentSources('/layouts/statement/no-such-component/', REPO)).toBeNull();
	});
});

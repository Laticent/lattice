import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOUSE, house } from './house-look.js';

const css = fs.readFileSync(path.join(__dirname, '../styles/feybon-tokens.generated.css'), 'utf8');
/** The site default: the first `:root` block for light, and the one inside the dark media query. */
const block = (start: string) => css.slice(css.indexOf(start), css.indexOf('}', css.indexOf(start)));
const ROOT = { light: block(':root{color-scheme:light'), dark: block(':root{color-scheme:dark') };

describe('the house look (house-look.js)', () => {
	for (const mode of ['light', 'dark'] as const)
		it(`has the site's own default colors, ${mode}`, () => {
			const site = Object.fromEntries(Object.keys(HOUSE[mode]).map((k) => [k, ROOT[mode].match(new RegExp(`[{;]--${k}:([^;]+)`))?.[1]]));
			expect(HOUSE[mode]).toEqual(site);
		});

	it('takes the palette of the page first', () => {
		expect(house('accent')).toBe(`var(--accent,light-dark(${HOUSE.light.accent},${HOUSE.dark.accent}))`);
	});
});

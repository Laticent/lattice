import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOUSE, HOUSE_BODY, HOUSE_DISPLAY, house } from './house-look.js';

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

	it("starts with the site's own two faces", () => {
		const first = (list: string | undefined) => list?.split(',')[0].replace(/['"]/g, '').trim();
		expect(first(HOUSE_BODY)).toBe(first(css.match(/--font-body:([^;]+)/)?.[1]));
		expect(first(HOUSE_DISPLAY)).toBe(first(css.match(/--font-display:([^;]+)/)?.[1]));
	});

	it('forces the face of a guided tour and of nothing else', () => {
		const landing = fs.readFileSync(path.join(__dirname, '../styles/landing.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
		const forced = [...landing.matchAll(/([^{}]+)\{[^{}]*font-family:[^;}]*!important/g)].map((m) => m[1].trim());
		expect(forced).toEqual(['.vetrina-stage']);
	});
});

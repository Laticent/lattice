import { describe, expect, it } from 'vitest';
import { BAKE_GZ_CEILING, gzBytes, overCeiling } from './bake-ceiling.mjs';

/** A bake of `ids`, each slide `n` characters that do not compress to nothing. */
const bake = (ids, n = 400) => ({
	v: 3,
	css: '.a{color:var(--b)}',
	defs: '<svg class="fey-a11y-defs"><defs><pattern id="t-1"/></defs></svg>',
	slides: Object.fromEntries(ids.map((id, i) => [id, Array.from({ length: n }, (_, k) => ((k * 7919 + i * 104729) % 36).toString(36)).join('')])),
	palettes: ['cuoio'],
});

describe('the home bake ceiling', () => {
	it('is 33,000 gzipped bytes', () => {
		expect(BAKE_GZ_CEILING).toBe(33_000);
	});

	it('measures the file as written, gzipped at level 6', () => {
		const b = bake(['one']);
		expect(gzBytes(JSON.stringify(b))).toBeLessThan(JSON.stringify(b).length);
		expect(gzBytes('')).toBe(20);
	});

	it('passes a bake at the ceiling', () => {
		const b = bake(['one', 'two']);
		expect(overCeiling(b, gzBytes(JSON.stringify(b)))).toBe('');
	});

	// The failing arm: one byte over is refused, and the message names the size, the ceiling and every part.
	it('refuses a bake one byte over, and says what weighs what', () => {
		const b = bake(['one', 'two']);
		const size = gzBytes(JSON.stringify(b));
		const why = overCeiling(b, size - 1);
		expect(why).toContain(`bake.json is ${size} B gzipped, over its ${size - 1} B ceiling`);
		expect(why).toContain(`the sheet ${gzBytes(b.css)}; the shared texture definitions ${gzBytes(b.defs)}; one ${gzBytes(b.slides.one)}, two ${gzBytes(b.slides.two)}.`);
	});

	it('says so when the slides share no texture definitions', () => {
		const b = { ...bake(['one', 'two']), defs: '' };
		expect(overCeiling(b, 1)).toContain('the shared texture definitions none (each slide carries its own); one ');
	});

	it('a slide added to a full bake goes over', () => {
		const full = bake(['one', 'two']);
		const ceiling = gzBytes(JSON.stringify(full));
		expect(overCeiling(bake(['one', 'two', 'three']), ceiling)).not.toBe('');
	});
});

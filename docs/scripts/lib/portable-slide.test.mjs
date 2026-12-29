import { describe, expect, it } from 'vitest';
import { fillSlide, nameSlides, portableSlide } from './portable-slide.mjs';

const ORIGIN = 'http://127.0.0.1:4391';
const record = (over = {}) => ({
	v: 1,
	deckId: 'welcome',
	slideIndex: 0,
	sig: 'abc',
	html: `<html style="--slide-edge-k: 0.1356; --cartiglio-grid-size: 20.84px; --cartiglio-grid-line-width: 1.7px;"><meta content="font-src 'self' ${ORIGIN}; script-src 'nonce-xyz' 'strict-dynamic'"><h1>Hi</h1></html>`,
	...over,
});

describe('portableSlide', () => {
	it("takes the capture's origin, width, grid and nonce out, and fillSlide puts the visitor's in", () => {
		const { html, sig } = portableSlide(record(), ORIGIN);
		expect(html).toBe(`<html style="--slide-edge-k: %K%;"><meta content="font-src 'self' %O%; script-src 'none'"><h1>Hi</h1></html>`);
		expect(sig).toBe('abc');
		expect(fillSlide(html, 'https://feybon.studio', 400)).toBe(`<html style="--slide-edge-k: 0.25;"><meta content="font-src 'self' https://feybon.studio; script-src 'none'"><h1>Hi</h1></html>`);
	});
	it('refuses a record of another slide, one with no edge width, and one that still carries the capture', () => {
		expect(() => portableSlide(record({ deckId: 'other' }), ORIGIN)).toThrow(/not the welcome deck/);
		expect(() => portableSlide(record({ slideIndex: 1 }), ORIGIN)).toThrow(/not the welcome deck/);
		expect(() => portableSlide(record({ html: '<h1>Hi</h1>' }), ORIGIN)).toThrow(/slide-edge-k/);
		expect(() => portableSlide(record(), 'http://127.0.0.1:1')).toThrow(/still carries/);
	});
	it.each([
		['a script nonce', '<style nonce="nonce-abc"></style>'],
		['a script', '<script>1</script>'],
		['a blob URL', '<img src="blob:null/1">'],
		['another local origin', '<img src="http://localhost:9/a.png">'],
	])('refuses a record that still holds %s', (_what, left) => {
		expect(() => portableSlide(record({ html: record().html.replace('<h1>', `${left}<h1>`) }), ORIGIN)).toThrow(/still carries/);
	});
});

it('reads the same however the app last wrote the slide', () => {
	const at = (attr) => portableSlide(record({ html: record().html.replace('<h1>', `<article class="feybon"${attr}><h1>`) }), ORIGIN);
	expect(at(' data-feybon-swap="in-place"')).toEqual(at(''));
});

describe('nameSlides', () => {
	const page = "x.open('GET','/v/studio-newcomer/'+m+'.%SLIDES%.slide.json')";

	it('puts one key for both slides into the name the page asks for', () => {
		const { key, html } = nameSlides(page, ['a', 'b']);
		expect(key).toMatch(/^[0-9a-f]{12}$/);
		expect(html).toBe(`x.open('GET','/v/studio-newcomer/'+m+'.${key}.slide.json')`);
	});

	it('gives a changed slide a new name, and the same slides the same one', () => {
		const first = nameSlides(page, ['a', 'b']);
		expect(nameSlides(page, ['a', 'c']).key).not.toBe(first.key);
		expect(nameSlides(first.html, ['a', 'b'])).toEqual(first);
		expect(nameSlides(first.html, ['a', 'c']).html).not.toContain(first.key);
	});

	it('refuses a page that asks for no slide', () => {
		expect(() => nameSlides('<html></html>', ['a', 'b'])).toThrow(/no first slide/);
	});
});

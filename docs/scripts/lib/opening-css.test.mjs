import { describe, expect, it } from 'vitest';
import { openingCss, splitSheet } from './opening-css.mjs';

// The sample class names are none of Tailwind's: it reads this file too, and would ship a rule for each one it knew.

const HTML = `<html data-palette="cuoio"><style>#shell{color:var(--ink)}</style><script>r.classList.add('late')</script><div id="shell" class="bar md:zed zz-[3px]">x</div></html>`;
const keep = (css, html = HTML) => openingCss(css, html);

describe('openingCss', () => {
	it('keeps a rule the page can use and drops one it cannot', () => {
		expect(keep('.bar{top:0}.other{top:1px}.bar .other{top:2px}')).toBe('.bar{top:0}');
		expect(keep('.bar,.other{top:0}')).toBe('.bar{top:0}');
	});

	it('keeps an escaped class name, an id, and a class only a script adds', () => {
		expect(keep('.md\\:zed{top:0}')).toContain('zed');
		expect(keep('.zz-\\[3px\\]{top:0}')).toContain('3px');
		expect(keep('#shell{top:0}.late{top:0}')).toBe('#shell{top:0}.late{top:0}');
	});

	it('keeps a class whose name holds a quote, a bracket or an escaped character', () => {
		const html = `<i class="a [&amp;&gt;svg]:zz-4 before:zz-['x']"></i>`;
		expect(keep('.\\[\\&\\>svg\\]\\:zz-4>svg{top:0}', html)).toContain('zz-4');
		expect(keep(".before\\:zz-\\[\\'x\\'\\]:before{top:0}", html)).toContain('zz');
	});

	it('never drops a rule for a condition it cannot answer', () => {
		const css = '[data-palette=onyx]{top:0}.bar:hover{top:0}.bar:not(.other){top:0}.bar:is(.other,div){top:0}@media (width<9px){.bar{top:0}}';
		expect(keep(css)).toBe(css);
	});

	it('keeps every layer in its place, an empty one too, so their order cannot change', () => {
		expect(keep('@layer a,b;@layer b{.other{top:0}}@layer a{.bar{top:0}}')).toBe('@layer a,b;@layer b{}@layer a{.bar{top:0}}');
	});

	it('keeps a custom property that is read, directly, through another, or by the page, and drops the rest', () => {
		expect(keep(':root{--a:var(--b);--b:1px;--c:2px;--ink:red}.bar{top:var(--a)}')).toBe(':root{--a:var(--b);--b:1px;--ink:red}.bar{top:var(--a)}');
		expect(keep('@property --a{syntax:"*";inherits:false}@property --z{syntax:"*";inherits:false}.bar{top:var(--a)}')).toBe('@property --a{syntax:"*";inherits:false}.bar{top:var(--a)}');
	});

	it('keeps an animation in use, one named through a property too, with what it reads', () => {
		const css = ':root{--go:spin 1s;--far:9px;--no:1px}.bar{animation:var(--go)}@keyframes spin{to{top:var(--far)}}@keyframes gone{to{top:var(--no)}}';
		expect(keep(css)).toBe(':root{--go:spin 1s;--far:9px}.bar{animation:var(--go)}@keyframes spin{to{top:var(--far)}}');
	});

	it('keeps every font face, used or not: the whole sheet gives its own up', () => {
		const css = '@font-face{font-family:Other;src:url(o.woff2)}';
		expect(keep(css)).toBe(css);
	});

	it('refuses a font face inside another rule, which the page script would not find', () => {
		expect(() => keep('@layer base{@font-face{font-family:Other;src:url(o.woff2)}}')).toThrow(/font-face/);
	});

	it('drops print rules', () => {
		expect(keep('@media print{.bar{top:0}}')).toBe('');
	});
});

describe('splitSheet', () => {
	const page = (links) => `<head><style>a{}</style>${links}<style>b{}</style></head>`;
	const link = '<link rel="stylesheet" href="/_astro/main.css">';

	it('puts the opening sheet first and the whole one straight after it, where the page had it', () => {
		const out = splitSheet(page(link), '/_astro/main.css', '/_astro/opening.css');
		const at = ['a{}', 'opening.css', 'href="/_astro/main.css" media="print"', `<noscript>${link}</noscript>`, 'b{}'].map((s) => out.indexOf(s));
		expect(at).toEqual([...at].sort((x, y) => x - y));
		expect(at[0]).toBeGreaterThan(-1);
	});

	it('listens before either link can load', () => {
		const out = splitSheet(page(link), '/_astro/main.css', '/_astro/opening.css');
		expect(out.indexOf('<script>')).toBeLessThan(out.indexOf('opening.css'));
	});

	it('refuses a page without exactly one such link', () => {
		expect(() => splitSheet(page(''), '/_astro/main.css', '/o.css')).toThrow(/0 links/);
		expect(() => splitSheet(page(link + link), '/_astro/main.css', '/o.css')).toThrow(/2 links/);
	});
});

import { describe, expect, it } from 'vitest';
import { sanitizeStyleText } from '../../../lib/core/sanitize-style-text.mjs';
import { notInert } from './bake-inert.mjs';

// A baked document in small: a head with a policy and a stylesheet, a slide, and the hidden block of
// texture definitions, which holds stylesheets of its own (lib/core/accessibility-textures.js).
const DEFS = '<svg width="0" height="0" aria-hidden="true" class="fey-a11y-defs"><defs><style>.t{stroke:currentColor}</style><pattern id="t-1" patternUnits="userSpaceOnUse" width="8" height="8"><path d="M0 0L8 8" stroke-width="1"/></pattern></defs></svg>';
const DOC = `<!doctype html><html><head><meta charset="utf-8"><style>section{color:var(--text)}</style></head><body><section data-layout="bar"><h2>Revenue grew 22%, led by new customers.</h2><p>JavaScript: none here. Based on one=two.</p>${DEFS}</section></body></html>`;

const check = (markup) => notInert('design-bars', markup, sanitizeStyleText);

describe('nothing in the home bake runs', () => {
	it('passes a document as the engine draws it, and the shared block alone', () => {
		expect(check(DOC)).toBe('');
		expect(check(DEFS)).toBe('');
		expect(check('')).toBe('');
	});

	// The failing arms: one of each thing that would run, each named in the message.
	it('refuses a script element', () => {
		expect(check(DOC.replace('<h2>', '<script>fetch("/x")</script><h2>'))).toBe('design-bars holds a <script> element');
		expect(check(DOC.replace('<h2>', '<SCRIPT src="/x.js"></SCRIPT><h2>'))).toBe('design-bars holds a <script> element');
		expect(check(DEFS.replace('<pattern', '<script/><pattern'))).toBe('design-bars holds a <script> element');
	});

	it('refuses an event handler on any element', () => {
		expect(check(DOC.replace('<h2>', '<h2 onclick="x()">'))).toBe('design-bars holds an event handler (onclick)');
		expect(check(DEFS.replace('<path d=', '<path onload = "x()" d='))).toBe('design-bars holds an event handler (onload)');
	});

	it('refuses a javascript: address in an attribute', () => {
		expect(check(DOC.replace('<h2>', '<a href="javascript:x()">go</a><h2>'))).toBe('design-bars holds a javascript: address');
		expect(check(DOC.replace('<h2>', "<a href=' JavaScript :x()'>go</a><h2>"))).toBe('design-bars holds a javascript: address');
	});

	it('refuses a stylesheet the sanitizer would change, in the head or in the shared block', () => {
		// What the sanitizer exists for: text that ends the style element early, so the rest parses as markup.
		// A browser ends the element at `</style x>` too; the sanitizer writes every `</style` as `<\/style`.
		const early = 'a{}</style x><b>out</b>';
		expect(sanitizeStyleText(early)).not.toBe(early);
		const refused = 'design-bars holds a stylesheet the sanitizer would change';
		expect(check(DOC.replace('section{color:var(--text)}', early))).toBe(refused);
		expect(check(DEFS.replace('.t{stroke:currentColor}', early))).toBe(refused);
		// The same text, once through the sanitizer, is a stylesheet and nothing else.
		expect(check(DOC.replace('section{color:var(--text)}', () => sanitizeStyleText(early)))).toBe('');
	});

	it('names what it checked', () => {
		expect(notInert('the shared texture definitions', '<script>', sanitizeStyleText)).toBe('the shared texture definitions holds a <script> element');
	});
});

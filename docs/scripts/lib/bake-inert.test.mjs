import { describe, expect, it } from 'vitest';
import { sanitizeStyleText } from '../../../lib/core/sanitize-style-text.mjs';
import { notInert, readMarkup } from './bake-inert.mjs';

// A baked document in small: a head with a policy and a stylesheet, a slide, and the hidden block of
// texture definitions, which holds stylesheets of its own (lib/core/accessibility-textures.js).
const DEFS = '<svg width="0" height="0" aria-hidden="true" class="fey-a11y-defs"><defs><style>.t{stroke:currentColor}</style><pattern id="t-1" patternUnits="userSpaceOnUse" width="8" height="8"><path d="M0 0L8 8" stroke-width="1"/></pattern></defs></svg>';
const DOC = `<!doctype html><html><head><meta charset="utf-8"><style>section{color:var(--text)}</style></head><body><section data-layout="bar"><h2>Revenue grew 22%, led by new customers.</h2><p>JavaScript: none here. Based on one=two.</p>${DEFS}</section></body></html>`;

// The unit run's DOM parses as a browser does (parse5); at build time Chrome does it (bake-home-slides.mjs).
const check = (markup) => notInert('design-bars', readMarkup(markup), sanitizeStyleText);
const withTag = (tag) => check(DOC.replace('<h2>', `${tag}<h2>`));

describe('nothing in the home bake runs', () => {
	it('passes a document as the engine draws it, and the shared block alone', () => {
		expect(check(DOC)).toBe('');
		expect(check(DEFS)).toBe('');
		expect(check('')).toBe('');
	});

	// The failing arms: one of each thing that would run, each named in the message.
	it('refuses an element that runs code or brings in another document', () => {
		expect(withTag('<script>fetch("/x")</script>')).toBe('design-bars holds a <script> element');
		expect(withTag('<SCRIPT src="/x.js"></SCRIPT>')).toBe('design-bars holds a <script> element');
		expect(check(DEFS.replace('<pattern', '<script/><pattern'))).toBe('design-bars holds a <script> element');
		for (const tag of ['iframe', 'object', 'embed', 'base']) expect(withTag(`<${tag}></${tag}>`)).toBe(`design-bars holds a <${tag}> element`);
		// A template's content is a tree of its own.
		expect(withTag('<template><script></script></template>')).toBe('design-bars holds a <script> element');
	});

	it('refuses an event handler on any element, however the tag is written', () => {
		expect(withTag('<p onclick="x()">a</p>')).toBe('design-bars holds an event handler (onclick on <p>)');
		expect(check(DEFS.replace('<path d=', '<path onload = "x()" d='))).toBe('design-bars holds an event handler (onload on <path>)');
		// A parser reads both; a pattern over the text missed them.
		expect(withTag('<svg/onload="x()"></svg>')).toBe('design-bars holds an event handler (onload on <svg>)');
		expect(withTag('<svg><path d="a>b" onload="x()"/></svg>')).toBe('design-bars holds an event handler (onload on <path>)');
	});

	it('refuses an address that runs code, however it is written', () => {
		const refused = 'design-bars holds an address that runs code (href on <a>)';
		expect(withTag('<a href="javascript:x()">go</a>')).toBe(refused);
		expect(withTag("<a href=' JavaScript :x()'>go</a>")).toBe(refused);
		expect(withTag('<a href="java&#115;cript:x()">go</a>')).toBe(refused);
		expect(withTag('<a href="java\tscript:x()">go</a>')).toBe(refused);
		expect(withTag('<a href="data:text/html,<b>x</b>">go</a>')).toBe(refused);
		expect(withTag('<svg><a><animate attributeName="href" values="#a;javascript:x()"/></a></svg>')).toBe('design-bars holds an address that runs code (values on <animate>)');
	});

	it('refuses a document of its own and a reload', () => {
		expect(withTag('<div srcdoc="<p>x</p>"></div>')).toBe('design-bars holds a document of its own (srcdoc on <div>)');
		expect(check(DOC.replace('<meta charset="utf-8">', '<meta http-equiv="Refresh" content="0;url=/x">'))).toBe('design-bars holds a <meta> that reloads the page');
	});

	it('passes the same words where they are only words', () => {
		expect(withTag('<p title="JavaScript: the good parts" aria-label="JavaScript: a talk">JavaScript: onclick="x()" &lt;script&gt;</p>')).toBe('');
		expect(check(DOC.replace('<meta charset="utf-8">', '<meta http-equiv="Content-Security-Policy" content="script-src \'none\'">'))).toBe('');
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
		expect(notInert('the shared texture definitions', readMarkup('<script>'), sanitizeStyleText)).toBe('the shared texture definitions holds a <script> element');
	});
});

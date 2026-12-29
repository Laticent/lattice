// NOTHING IN THE HOME BAKE RUNS (bake-home-slides.mjs, step 6; HARD RULE #22).
// The page writes each baked document, with the shared texture definitions put back, into a frame
// that runs no script (src/components/landing/baked-slides.tsx). That is the first lock. This is the
// second, checked on the real documents at build time, in two halves: a browser parses the markup and
// lists what it found (`readMarkup`), and `notInert` judges the list. Reading the text with patterns
// missed what a parser sees: a handler after a slash, a quoted `>`, an address written with an entity.

/**
 * What a piece of markup holds, as a browser parses it. Runs in the page the bake has open
 * (`page.evaluate`) and in the unit test, so it closes over nothing. Parsing runs nothing: a document
 * from DOMParser has no window.
 *
 * @param {string} markup a slide's document, or the shared texture definitions
 * @returns {{ elements: string[], attributes: [string, string, string][], styles: string[] }}
 *   the names of its elements, each attribute as [element, name, value], and each stylesheet's text as
 *   written, up to its closing tag. As written, because a parser ends a stylesheet at the first `</style`:
 *   text that breaks out early would read as a clean stylesheet followed by markup
 */
export function readMarkup(markup) {
	const elements = new Set();
	const attributes = [];
	const walk = (root) => {
		for (const el of root.querySelectorAll('*')) {
			const tag = el.localName.toLowerCase();
			elements.add(tag);
			for (const a of el.attributes) attributes.push([tag, a.name.toLowerCase(), a.value]);
			if (tag === 'template') walk(el.content);
		}
	};
	walk(new DOMParser().parseFromString(markup, 'text/html'));
	const styles = [...markup.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)].map((m) => m[1]);
	return { elements: [...elements], attributes, styles };
}

/** Elements that run code, bring in another document, or change where the page's addresses point. */
const RUNS = new Set(['script', 'iframe', 'frame', 'object', 'embed', 'applet', 'base']);
/** Attributes that hold words or names, never an address: a slide may say "JavaScript: …" in one. */
const WORDS = /^(?:aria-|data-)|^(?:alt|title|class|id|content|label)$/;
/** An address that runs code, alone or in an animation's list of values, once `packed`. */
const SCRIPT_ADDRESS = /(?:^|;)(?:javascript|vbscript|data:text\/html)[:;,]/i;
/** A value without its spaces, tabs, line breaks and control characters: a browser drops them from an address. */
const packed = (value) => Array.from(value, (c) => (c > ' ' ? c : '')).join('');

/**
 * Why a baked document, or the shared block, may not ship, or '' when nothing in it runs. PURE.
 * `clean` is the stylesheet sanitizer (lib/core/sanitize-style-text.mjs): text it would change is
 * text it never passed.
 *
 * @param {string} name what was read, for the message
 * @param {ReturnType<typeof readMarkup>} read
 * @param {(css: string) => string} clean
 * @returns {string}
 */
export function notInert(name, read, clean) {
	for (const tag of read.elements) if (RUNS.has(tag)) return `${name} holds a <${tag}> element`;
	for (const [tag, attr, value] of read.attributes) {
		if (attr.startsWith('on')) return `${name} holds an event handler (${attr} on <${tag}>)`;
		if (attr === 'srcdoc') return `${name} holds a document of its own (srcdoc on <${tag}>)`;
		if (tag === 'meta' && attr === 'http-equiv' && value.trim().toLowerCase() === 'refresh') return `${name} holds a <meta> that reloads the page`;
		if (!WORDS.test(attr) && SCRIPT_ADDRESS.test(packed(value))) return `${name} holds an address that runs code (${attr} on <${tag}>)`;
	}
	for (const css of read.styles) if (clean(css) !== css) return `${name} holds a stylesheet the sanitizer would change`;
	return '';
}

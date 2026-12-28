// NOTHING IN THE HOME BAKE RUNS (bake-home-slides.mjs, step 6; HARD RULE #22).
// The page writes each baked document, with the shared texture definitions put back, into a frame
// that runs no script (src/components/landing/baked-slides.tsx). That is the first lock. This is the
// second, checked on the real file at build time: no document and no shared block holds a script, an
// event handler or a `javascript:` address, and every stylesheet in them is one the stylesheet
// sanitizer leaves as it is.

/**
 * Why a baked document, or the shared block, may not ship, or '' when nothing in it runs. PURE.
 * `clean` is the stylesheet sanitizer (lib/core/sanitize-style-text.mjs): text it would change is
 * text it never passed.
 *
 * @param {string} name what `markup` is, for the message
 * @param {string} markup a slide's document, or the shared texture definitions
 * @param {(css: string) => string} clean
 * @returns {string}
 */
export function notInert(name, markup, clean) {
	if (/<script[\s>/]/i.test(markup)) return `${name} holds a <script> element`;
	// An attribute inside a tag, not the words of a slide: "on" and an event's name, then "=".
	const handler = /<[a-z][^>]*?\s(on[a-z]+)\s*=/i.exec(markup);
	if (handler) return `${name} holds an event handler (${handler[1]})`;
	// An attribute's value, not the words of a slide: a slide may say "JavaScript: …".
	if (/=\s*["']?\s*javascript\s*:/i.test(markup)) return `${name} holds a javascript: address`;
	for (const [, css] of markup.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)) {
		if (clean(css) !== css) return `${name} holds a stylesheet the sanitizer would change`;
	}
	return '';
}

// ONE COPY OF THE TEXTURE DEFINITIONS IN THE HOME BAKE (engineering/decisions/2026-12-05-home-bake.md §2, step 7).
//
// Every document the engine draws carries the same hidden block of texture definitions
// (lib/core/accessibility-textures.js `.fey-a11y-defs`): about 41 KB that a palette block points into
// (`url(#fey-onyx-tex-light-9)`). Kept in each of nine baked slides, it was two thirds of bake.json's bytes and half its gzipped weight.
// The build keeps one copy and leaves a marker in each slide (scripts/bake-home-slides.mjs); the page
// puts the block back before it writes the frame (baked-slides.tsx). Both sides read this one module,
// and the build fails unless `restoreDefs(hoisted, defs)` is the document it gated, byte for byte.
//
// `nameOrigin`, below, is the page's other step: it names the site in each slide's own policy.
//
// Plain ESM with no imports: the build script and the page bundle both load it.

/** Where a slide's document had its texture definitions. */
export const DEFS_MARK = '<!--bk-defs-->';

const DEFS_BLOCK = /<svg\b[^>]*\bclass="fey-a11y-defs"[^>]*>[\s\S]*?<\/svg>/;

/**
 * Takes the texture definitions out of each slide's document and keeps one copy.
 * Changes nothing (`defs: ''`) unless at least two documents carry a block, every block is the same,
 * and no document already holds the marker: a bake that cannot share stays whole, and its size
 * ceiling (scripts/lib/bake-ceiling.mjs) is what reports it.
 *
 * @param {Record<string, string>} slides each slide's document, by id
 * @returns {{ defs: string, slides: Record<string, string> }}
 */
export function hoistDefs(slides) {
	const docs = Object.values(slides);
	const blocks = docs.map((doc) => doc.match(DEFS_BLOCK)?.[0]).filter((b) => b !== undefined);
	const defs = blocks[0] ?? '';
	if (blocks.length < 2 || blocks.some((b) => b !== defs) || docs.some((doc) => doc.includes(DEFS_MARK))) return { defs: '', slides };
	return { defs, slides: Object.fromEntries(Object.entries(slides).map(([id, doc]) => [id, doc.replace(DEFS_BLOCK, () => DEFS_MARK)])) };
}

/**
 * A slide's document as the engine drew it: the definitions back where the marker is.
 *
 * @param {string} doc
 * @param {string} defs
 * @returns {string}
 */
export const restoreDefs = (doc, defs) => (defs ? doc.replace(DEFS_MARK, () => defs) : doc);

/** The policy the engine writes first in a slide's document (lib/core/subresource-csp.mjs). */
const POLICY = /<meta http-equiv="Content-Security-Policy" content="[^"]*">/;
/** The one rule that names the site: the fonts are all a baked slide loads from it. */
const FONTS = /\bfont-src 'self'/;
const WEB_ORIGIN = /^https?:\/\/[a-z0-9.-]+(?::\d{1,5})?$/;

/**
 * A slide's document with the site it is shown on named in its own policy as a place fonts come from, as a
 * live preview's is (`previewCspMeta`). Only the fonts: a baked slide has no picture or media file. A baked
 * frame is `srcdoc`, and Firefox does not read `'self'` there as the site: it refused every font. The build
 * cannot name the site, because one build is served from several.
 * A document with no policy, or an `origin` that is not a web origin, comes back unchanged.
 *
 * @param {string} doc
 * @param {string} origin the page's own `location.origin`
 * @returns {string}
 */
export const nameOrigin = (doc, origin) => (WEB_ORIGIN.test(origin) ? doc.replace(POLICY, (meta) => meta.replace(FONTS, (rule) => `${rule} ${origin}`)) : doc);

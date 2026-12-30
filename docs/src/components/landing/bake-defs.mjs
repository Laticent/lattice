// ONE COPY OF THE TEXTURE DEFINITIONS IN THE HOME BAKE (engineering/decisions/2026-12-05-home-bake.md §2, step 7).
//
// Every document the engine draws carries the same hidden block of texture definitions
// (lib/core/accessibility-textures.js `.fey-a11y-defs`): about 41 KB that a palette block points into
// (`url(#fey-onyx-tex-light-9)`). Kept in each of nine baked slides, it was two thirds of bake.json's bytes and half its gzipped weight.
// The build keeps one copy and leaves a marker in each slide (scripts/bake-home-slides.mjs); the page
// puts the block back before it writes the frame (baked-slides.tsx). Both sides read this one module,
// and the build fails unless `restoreDefs(hoisted, defs)` is the document it gated, byte for byte.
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

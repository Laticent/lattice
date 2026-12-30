// HOW HEAVY THE HOME BAKE MAY BE (bake-home-slides.mjs, step 7; engineering/decisions/2026-12-05-home-bake.md §2, step 8).
// The page loads `bake.json` whole before its first baked slide shows: the base sheet, the texture
// definitions and every slide's document. No route budget counts it (check-route-budget.mjs measures a route's HTML and script), so a slide
// added to the bake grew every reader's download with nothing to say so. This is its ceiling.

import zlib from 'node:zlib';

/** Bytes of `text` gzipped at level 6, the way check-route-budget.mjs measures a chunk. */
export const gzBytes = (text) => zlib.gzipSync(text, { level: 6 }).length;

/**
 * The most `bake.json` may weigh, in gzipped bytes. About 10% above its size when the ceiling was set
 * (about 29,700 B, nine slides), the room the route budget gives a ceiling over its target. Raising it is the
 * owner's call: say what the bytes buy.
 */
export const BAKE_GZ_CEILING = 33_000;

/**
 * Why a bake is too heavy to ship, or '' when it fits. PURE. `bake` is the object the script writes
 * (`{ css, defs, slides }`); the message names the weight of each part, so the fix is a read, not a hunt.
 * A slide near 4,000 B that draws little still carries its own texture definitions: the bake could not
 * share them (src/components/landing/bake-defs.mjs says when).
 */
export function overCeiling(bake, ceiling = BAKE_GZ_CEILING) {
	const gz = gzBytes(JSON.stringify(bake));
	if (gz <= ceiling) return '';
	const parts = Object.entries(bake.slides).map(([id, doc]) => `${id} ${gzBytes(doc)}`);
	return `bake.json is ${gz} B gzipped, over its ${ceiling} B ceiling (scripts/lib/bake-ceiling.mjs).\n  Gzipped alone: the sheet ${gzBytes(bake.css)}; the shared texture definitions ${bake.defs ? gzBytes(bake.defs) : 'none (each slide carries its own)'}; ${parts.join(', ')}.\n  Drop a slide or lighten one. Raising the ceiling is the owner's call.`;
}

/**
 * lib/core/layout-names.mjs
 *
 * THE LAYOUT WORDS a slide record reads bare: `<!-- @meta{title} -->` is `<!-- @meta{layout=title} -->`, and
 * `<!-- @meta{title, class=dark} -->` is `<!-- @meta{layout=title, class=dark} -->` (LFM 1.0 §2.3, the owner on
 * 2026-12-05). The door (lib/core/meta-door.mjs) reads the rule; the writers (lib/core/meta-comment.mjs) emit it.
 *
 * A bare word can be a layout or a flag (`build`, `hide`), never both, so layout names and record field names stay
 * disjoint: `checkLayoutFieldNames` in tools/build-front-matter-schema.js fails the build on a new clash. Eight names
 * predate the rule and are both a layout and a field (GRANDFATHERED_FIELD_CLASHES): front-matter keys, and for `image`
 * and `video` also a slide register (`image=cover`). None of them is a bare flag, so as a bare word in a record each
 * one is the layout, and as `name=value` each one is the field.
 *
 * Pure, fs-free, ESM; shipped to the browser (the Studio).
 */

import STAGE_CATALOG from '../forms/cell/masthead/stage-catalog.generated.js';

/** Every component a `layout=` field may name: the catalog's stage map (components, chart kinds, sovereign frames). */
export const LAYOUT_NAMES = /* @__PURE__ */ new Set(Object.keys(STAGE_CATALOG));

/** The layout names that were front-matter keys before the rule. A new clash fails the build; these eight stay. */
export const GRANDFATHERED_FIELD_CLASHES = Object.freeze(['agenda', 'closing', 'code', 'glossary', 'image', 'math', 'title', 'video']);

/** Is this bare record word a layout (and so the record's `layout`)? */
export const isLayoutWord = (word) => LAYOUT_NAMES.has(String(word));

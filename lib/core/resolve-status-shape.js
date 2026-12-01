/**
 * lib/core/resolve-status-shape.js
 *
 * The deck front-matter `status-shape:` register selects the deck-wide STATUS SHAPE — the SHAPE
 * a tone marker (tone-pass/warn/fail/skip) renders in. Orthogonal to the semantic
 * tone: the semantic sets the color, this sets the shape (`tone-fail` + `tone-edge`).
 *
 *   status-shape: edge   → `tone-edge`   a top edge band deck-wide
 *   status-shape: stripe → `tone-stripe` the uniform default (a left stripe; also the no-config default)
 *
 * The class tokens keep their `tone-` prefix: the key's rename (renames decision Q3) changes no
 * rendered class. A slide carrying its own status-shape token overrides. All three shapes are
 * box-shadow-shaped (base.variants.css), so they never collide with the state
 * `::before` or the pagination `::after`. Pure + dependency-free; shared by all three
 * render paths, mirroring resolve-finish.js / resolve-stamp-shape.js.
 */

const { frontMatterName } = require('./front-matter-key');

const { frontMatterMatch } = require('./front-matter-fence.mjs');
const STATUS_SHAPE_NAMES = Object.freeze(['stripe', 'edge', 'glow']);
const STATUS_SHAPE_TOKENS = Object.freeze(STATUS_SHAPE_NAMES.map((n) => `tone-${n}`));
const STATUS_SHAPE_SET = new Set(STATUS_SHAPE_NAMES);

/** Extract the raw `status-shape:` value from a deck source's front matter, or null. */
function readFrontMatterStatusShape(md) {
  if (!md) return null;
  const m = frontMatterMatch(md);
  if (!m) return null;
  // The shared scalar rule + the SAME bare-name constraint this line used to fold into
  // one pattern. The old `$` anchor made a trailing YAML comment fail the whole
  // match, so an annotated register silently resolved to nothing.
  return frontMatterName(m[1], 'status-shape');
}

/** True if `value` is a recognized status shape name. */
function isKnownStatusShape(value) {
  return typeof value === 'string' && STATUS_SHAPE_SET.has(value.trim().toLowerCase());
}

/** Map a status shape value to its class token (`''` for unknown / empty). */
function statusShapeClass(value) {
  if (typeof value !== 'string') return '';
  const v = value.trim().toLowerCase();
  return STATUS_SHAPE_SET.has(v) ? `tone-${v}` : '';
}

/** Convenience: read `status-shape:` from a full deck source + map it to its class token. */
function statusShapeClassFromSource(md) {
  return statusShapeClass(readFrontMatterStatusShape(md) || '');
}

module.exports = {
  STATUS_SHAPE_NAMES,
  STATUS_SHAPE_TOKENS,
  readFrontMatterStatusShape,
  isKnownStatusShape,
  statusShapeClass,
  statusShapeClassFromSource,
};

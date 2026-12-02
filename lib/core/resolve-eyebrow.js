/**
 * lib/core/resolve-eyebrow.js
 *
 * The deck front-matter `eyebrow:` register controls the EYEBROW finish — the decoration
 * on the eyebrow kicker (the `p:has(> code:only-child) + heading` label, and the `form`
 * masthead's relocated kicker). An ACCENT finish, sibling of finish:/mode:/spectrum:/
 * stamp-shape:/tone:/card-lift: — a thin map from a value to the `eyebrow-<value>` class token
 * appended to every `<section>`, overridable per slide. Default = today's render (a bare
 * label, no ornament), so no existing deck moves a pixel.
 *
 *   eyebrow: plain     → (no token)        the bare label — the default
 *   eyebrow: dot       → eyebrow-dot        a small filled `--accent` dot before the label
 *   eyebrow: stroke    → eyebrow-stroke     a short leading `--accent` stroke before the label
 *   eyebrow: arrow     → eyebrow-arrow      a leading chevron before the label
 *   eyebrow: underline → eyebrow-underline  a hairline rule beneath the label
 *
 * Pure + dependency-free so it bundles into the browser runtime and is unit-testable in
 * isolation; shared by plugins.js and runtime/index.js so both render paths produce
 * identical class lists.
 * See engineering/decisions/2026-07-15-accent-finish-consolidation.md.
 */

const { frontMatterName } = require('./front-matter-key');

const { frontMatterMatch } = require('./front-matter-fence.mjs');
// Recognized values. `plain` is the default and maps to NO token (today's render); the
// other four each carry an `eyebrow-<value>` class. `stroke` was `bar` (renames decision Q2).
const EYEBROW_NAMES = Object.freeze(['plain', 'dot', 'stroke', 'arrow', 'underline']);
/** The class tokens — the per-slide override set.
 *  The baseline's own token (`eyebrow-plain`) is the RESTORE token, the same move as
 *  `claim-framed`: it draws nothing of its own, and because it is in this
 *  set, a slide carrying it evicts the deck's token. So one slide inside a `eyebrow: dot` deck
 *  can return to the default, which no other spelling could ask for. */
const EYEBROW_TOKENS = Object.freeze(['eyebrow-plain', 'eyebrow-dot', 'eyebrow-stroke', 'eyebrow-arrow', 'eyebrow-underline']);

const EYEBROW_NAME_SET = new Set(EYEBROW_NAMES);

/** Extract the raw `eyebrow:` value from a deck source's front matter, or null. */
function readFrontMatterEyebrow(md) {
  if (!md) return null;
  const m = frontMatterMatch(md);
  if (!m) return null;
  // The shared scalar rule + the SAME bare-name constraint this line used to fold into
  // one pattern. The old `$` anchor made a trailing YAML comment fail the whole
  // match, so an annotated register silently resolved to nothing.
  return frontMatterName(m[1], 'eyebrow');
}

/** True if `value` is a recognized eyebrow value. */
function isKnownEyebrow(value) {
  return typeof value === 'string' && EYEBROW_NAME_SET.has(value.trim().toLowerCase());
}

/** Map an eyebrow value to its class token. `plain` (default), empty, and unknown all map
 *  to `''` — only dot/stroke/arrow/underline carry a token. */
function eyebrowClass(value) {
  if (typeof value !== 'string') return '';
  const v = value.trim().toLowerCase();
  return v === 'plain' || v === '' || !EYEBROW_NAME_SET.has(v) ? '' : `eyebrow-${v}`;
}

/** Convenience: read `eyebrow:` from a full deck source + map it to its class token. */
function eyebrowClassFromSource(md) {
  return eyebrowClass(readFrontMatterEyebrow(md) || '');
}

module.exports = {
  EYEBROW_NAMES,
  EYEBROW_TOKENS,
  readFrontMatterEyebrow,
  isKnownEyebrow,
  eyebrowClass,
  eyebrowClassFromSource,
};

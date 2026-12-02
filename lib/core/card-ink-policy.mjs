/**
 * lib/core/card-ink-policy — WHEN a full-bleed card needs an ink, read from its classes.
 *
 * A full-bleed card thinner than 60% opaque lets the photo show through, so the theme's own ink is
 * read against the photo. This is the question the linter asks (`thin-card-no-ink`) and the Studio
 * asks before it samples anything; the arithmetic that answers WHICH ink lives in card-ink.mjs,
 * which re-exports this file. The two are separate because lint-core ships to the browser and has
 * a byte ceiling (docs/route-budget.json, `lintCoreGz`): it needs the class readers and none of
 * the pixel maths.
 *
 * Pure and DOM-free (HARD RULE #1), an .mjs so the Studio can import it and lint-core can `require` it.
 */

/** A full-bleed card thinner than this (percent opaque) needs an explicit ink. */
export const THIN_BACKING = 60;

const NAMED_BACKING = { 'image-card-solid': 100, 'image-card-soft': 80, 'image-card-sheer': 55, 'image-card-clear': 0 };
// The levels image.styles.css paints: every 5% from 5 to 95 except the two a name already holds
// (`soft` 80, `sheer` 55). `image-card-0`, `image-card-55` and `image-card-80` have no rule, so they set nothing;
// a test pins this list to BACKING_LEVELS in lib/core/resolve-image-card.js.
export const PAINTED_LEVELS = Array.from({ length: 19 }, (_, i) => (i + 1) * 5).filter((n) => n !== 55 && n !== 80);
const PAINTED_CLASS = new Map(PAINTED_LEVELS.map((n) => [`image-card-${n}`, n]));
const INK_CLASSES = ['image-card-light', 'image-card-dark'];

/**
 * The card's opacity, in percent, that a class list sets; `null` when it sets none. Two backing
 * classes on one slide is an authoring error (`conflicting-variants` says so), but the page still
 * paints one: every rule has the same specificity and the `image-card-<N>` levels sit after the four
 * names in image.styles.css, so a level beats a name, and within each the last class wins.
 */
export function backingPercent(classes) {
  let named = null;
  let level = null;
  for (const c of classes || []) {
    if (Object.hasOwn(NAMED_BACKING, c)) named = NAMED_BACKING[c];
    else {
      // Exact class names, not a number parsed out of one: `image-card-05` and `image-card-080` match no CSS rule.
      const n = PAINTED_CLASS.get(c);
      if (n !== undefined) level = n;
    }
  }
  return level ?? named;
}

/** `light` or `dark` when a class list names an ink; `null` when it does not. */
export function inkOf(classes) {
  let found = null;
  for (const c of classes || []) if (INK_CLASSES.includes(c)) found = c.slice('image-card-'.length);
  return found;
}

/**
 * The card a slide ends up with: its own class on an axis wins, then the deck's `image-card:`
 * words (as the classes they stamp), then the layout's default (a solid card, no ink).
 */
export function effectiveCard(slideClasses, deckClasses = []) {
  const backing = backingPercent(slideClasses) ?? backingPercent(deckClasses) ?? 100;
  const ink = inkOf(slideClasses) ?? inkOf(deckClasses);
  return { backing, ink };
}

/**
 * Whether a slide has a thin full-bleed card and no ink to read it by. Only a full-bleed card
 * qualifies: a statement's ink is fixed white on a dark scrim, so thinning it never leaves the
 * theme's ink on a photo. The composition is the one the slide NAMES; the linter cannot see the
 * one the engine resolves from the photo's shape, but the Studio can and passes it in.
 */
export function needsInk(slideClasses, deckClasses = [], composition) {
  const named = composition ?? ((slideClasses || []).includes('full-bleed') || (slideClasses || []).includes('full') ? 'full-bleed' : null);
  if (named !== 'full-bleed') return false;
  const { backing, ink } = effectiveCard(slideClasses, deckClasses);
  return ink === null && backing < THIN_BACKING;
}

const COMPOSITIONS = ['clean', 'split', 'statement', 'gallery', 'full-bleed'];
const LEGACY = { full: 'full-bleed', contain: 'gallery', museum: 'gallery' };

/**
 * The composition a class list names, as `compositionFromClass` in image-aspect.js reads it: the first
 * composition word wins, then a legacy alias. Restated here so lint-core need not pull image-aspect
 * in; a test pins the two together.
 * @param {string[]} tokens
 * @returns {string | null}
 */
export function compositionOf(tokens) {
  for (const t of tokens) if (COMPOSITIONS.includes(t)) return t;
  for (const t of tokens) if (LEGACY[t]) return LEGACY[t];
  return null;
}

'use strict';
/**
 * lib/core/deck-author.js — the deck's `author:`, read ONE way for every host (HARD RULE #1): the CLI's HTML shell,
 * PDF and office files (lattice.js), the player (lib/export/player-core.mjs) and the Studio's exports
 * (docs/src/components/studio/export/deck-export.js, share-export.ts).
 *
 * Export metadata only: the PDF /Author, the HTML author meta, the office creator. Never drawn on a slide.
 * Pure and fs-free.
 */
const { frontMatterValue } = require('./front-matter-key');

/** The longest author an export carries, in characters (code points, so a cut never splits a surrogate pair). */
const AUTHOR_MAX = 120;

/**
 * One line, trimmed, at most AUTHOR_MAX characters; '' for nothing. The Studio writes a value holding a quote as a
 * double-quoted scalar with `\"` and `\\` escapes (front-matter.ts `quoteIfNeeded`), and the engine's reader keeps the
 * escapes (followups.d/3581-p3-front-matter-quoted-escapes.md), so they are decoded here: `Ada "Countess" Lovelace`
 * typed in the field is what every export names.
 */
function normalizeAuthor(value) {
  const text = String(value == null ? '' : value).replace(/\\(["\\])/g, '$1');
  return Array.from(text.replace(/\s+/g, ' ').trim()).slice(0, AUTHOR_MAX).join('');
}

/** The `author:` of a deck's source (its front-matter block), normalized; '' when it names nobody. */
function deckAuthor(source) {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(source || ''))?.[1] ?? '';
  return normalizeAuthor(frontMatterValue(fm, 'author'));
}

module.exports = { AUTHOR_MAX, normalizeAuthor, deckAuthor };

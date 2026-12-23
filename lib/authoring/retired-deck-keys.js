/**
 * Deck keys Lattice read before 1.0, which the 1.0 engine and its published settings registry no longer
 * know. Only the linter's pre-1.0 migration rules (lib/authoring/rules.md, last section) use this list: each
 * key has its own rule that names the migration, so `unknown-key` stays quiet about it rather than saying
 * "check the spelling" of a correctly spelled old key. Removed with those rules after 1.0 (owner, 2026-12-04).
 * Pure and fs-free, like lint-core (HARD RULE #7).
 */
const RETIRED_DECK_KEYS = Object.freeze([
  { key: 'logo-finish', replacement: 'logo', rule: 'key-renamed' },
  { key: 'logo-style', replacement: 'logo', rule: 'retired-logo-key' },
  { key: 'logo-on', replacement: 'logo', rule: 'retired-logo-key' },
  { key: 'logo-scale', replacement: 'logo', rule: 'retired-logo-key' },
  { key: 'logo-x', replacement: 'logo', rule: 'retired-logo-key' },
  { key: 'logo-y', replacement: 'logo', rule: 'retired-logo-key' },
  { key: 'spectrum-edge', replacement: 'spectrum', rule: 'retired-spectrum-key' },
  { key: 'spectrum-card', replacement: 'card-spectrum', rule: 'retired-spectrum-key' },
  { key: 'spectrum-card-edge', replacement: 'card-spectrum', rule: 'retired-spectrum-key' },
  { key: 'spectrum-trim', replacement: 'trim-spectrum', rule: 'retired-spectrum-key' },
  { key: 'lexicon', replacement: 'terms', rule: 'terms-key-renamed' },
  { key: 'acronyms', replacement: 'terms', rule: 'terms-key-renamed' },
  { key: 'say', replacement: '@say', rule: 'note-key-retired' },
  { key: 'paginate', replacement: 'pagination', rule: 'key-renamed' },
  { key: 'preset', replacement: 'theme', rule: 'key-renamed' },
  { key: 'guards', replacement: 'fit', rule: 'key-renamed' },
  { key: 'tag', replacement: 'card-tag', rule: 'key-renamed' },
  { key: 'lift', replacement: 'card-lift', rule: 'key-renamed' },
  { key: 'corners', replacement: 'slide-corners', rule: 'key-renamed' },
  { key: 'rule', replacement: 'heading-rule', rule: 'key-renamed' },
  { key: 'headline', replacement: 'headline-align', rule: 'key-renamed' },
  { key: 'stamp', replacement: 'stamp-shape', rule: 'key-renamed' },
  { key: 'mode', replacement: 'drawing', rule: 'key-renamed' },
  { key: 'tone', replacement: 'status-shape', rule: 'key-renamed' },
  { key: 'progress-rail', replacement: 'progress-track', rule: 'key-renamed' },
  { key: 'marks', replacement: 'chart-finish color-intensity', rule: 'marks-split' },
  { key: 'autosplit', rule: 'autosplit-retired' },
  { key: 'captions', replacement: '@say', rule: 'note-key-retired' },
  { key: 'fonts', replacement: 'font-embedding', rule: 'key-renamed' },
  { key: 'cover', replacement: 'cover-layout', rule: 'key-renamed' },
  { key: 'backdrop', replacement: 'finish', rule: 'key-renamed' },
  { key: 'form', rule: 'retired-form-key' },
  { key: 'overflow-marker', rule: 'stray-overflow-marker' },
]);

/**
 * Slide-comment keys only Marp read, which the 1.0 engine treats as a plain comment. The linter still reads
 * them as directives so `pagination-comment-retired` can find and fix each one.
 */
const RETIRED_DIRECTIVE_KEYS = Object.freeze(['paginate']);
const RETIRED_DIRECTIVE_BODY = new RegExp(`^\\s*_?(?:${RETIRED_DIRECTIVE_KEYS.join('|')})\\s*:`);

/**
 * Whether a comment body is one of those old directives. The notes migration skips it: it is a page-number setting
 * `pagination-comment-retired` fixes, never a speaker note.
 */
function isRetiredDirectiveComment(body) {
  return RETIRED_DIRECTIVE_BODY.test(String(body ?? ''));
}

module.exports = { RETIRED_DECK_KEYS, RETIRED_DIRECTIVE_KEYS, isRetiredDirectiveComment };

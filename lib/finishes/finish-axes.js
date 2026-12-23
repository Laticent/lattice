/**
 * lib/finishes/finish-axes.js — the words of the `finish:` key's two restraint AXES, and the names a finish may
 * never take because of them.
 *
 *   finish: atrium 40 clear   → name `atrium`, strength `40`, mask `clear`
 *
 * A finish's NAME is an open set (the shipped packages, plus any finish a person saves in Foundry or installs). The
 * strength and mask words are a closed set, and they share the `finish-<word>` class family with the names
 * (`finish-atrium`, `finish-40`, `finish-clear`). So a finish may never be NAMED one of these words: `finish: clear`
 * would read as a mask, and a saved finish called `clear` would paint every slide that says `finish-clear`.
 * `RESERVED_FINISH_AXIS_WORDS` is the list every place that creates or validates a finish name checks
 * (lib/finishes/finish-generate.js, lib/packages/index.js, the Studio's finish-library.ts, lib/finishes/finish.schema.json).
 *
 * A LEAF on purpose: no `require`, so the Studio's dev-server shim can inline it into finish-generate.js
 * (docs/src/plugins/vite-cjs-lib-dev.mjs) and the browser runtime bundles it as is.
 */

/** Strength steps. `full` restores 1 and discards a finish's baked dim. */
const FINISH_STRENGTH_NAMES = Object.freeze(['20', '40', '60', '80', 'full']);
/** The nine window anchors, as the spot mask's suffix. */
const FINISH_SPOT_POSITIONS = Object.freeze(['tl', 't', 'tr', 'l', 'c', 'r', 'bl', 'b', 'br']);
/**
 * Masks: clean canvas behind content, no mask at all, or a window at one anchor. The two
 * KEEP-OUTS leave the finish running behind the content and clear only what a pattern must
 * never cross: `clear-footer` the footer band (its text, rail and page number), `clear-hero`
 * that band plus a big-number's hero stack. They are new words, not a wider `clear`, so a
 * deck that already says `clear` renders byte-identical (2026-11-20-deck-preset-study.md L6).
 */
const FINISH_MASK_NAMES = Object.freeze(['clear', 'open', ...FINISH_SPOT_POSITIONS.map((p) => `spot-${p}`), 'clear-footer', 'clear-hero']);

/**
 * Every word a finish may not be named: the two axes' words, and `layer` / `layer-mask`, the classes of the paint
 * layer the engine injects into a finish slide (`.finish-layer`, `.finish-layer-mask`), which a finish named `layer`
 * would share.
 */
const RESERVED_FINISH_AXIS_WORDS = Object.freeze([...FINISH_STRENGTH_NAMES, ...FINISH_MASK_NAMES, 'layer', 'layer-mask']);

/**
 * A `finish:` value's words as the engine reads them: lower-cased; split on spaces, commas and a YAML flow list's
 * brackets (`[atrium, 40]`); a `%` that ends a word dropped (`40%`); a record's `=` spelled `-`, as every register
 * reads it (lib/core/register-factory.js). The value is a scalar already: comment and quotes off.
 * lib/core/resolve-finish.js `parseFinish` reads through this, so a surface that splits a value here agrees with it.
 */
function finishValueWords(value) {
  if (typeof value !== 'string') return [];
  return value.trim().toLowerCase().split(/[\s,[\]]+/).filter(Boolean).map((w) => (w.endsWith('%') ? w.slice(0, -1) : w).split('=').join('-')).filter(Boolean);
}

const STRENGTHS = new Set(FINISH_STRENGTH_NAMES);
const MASKS = new Set(FINISH_MASK_NAMES);

/**
 * A `finish:` value sorted onto its three axes: `{ name, strength, mask }`, each '' when the value leaves it out. The
 * first strength and the first mask win, as in the engine. The name is the first word that is neither: or, given
 * `names` (the shipped finishes), the first of those, else the first other word, as `finishNameWord` reads it.
 * @param {string} value
 * @param {Iterable<string>} [names]
 */
function splitFinishValue(value, names) {
  const out = { name: '', strength: '', mask: '' };
  const known = names ? new Set(names) : null;
  let other = '';
  for (const w of finishValueWords(value)) {
    if (STRENGTHS.has(w)) out.strength ||= w;
    else if (MASKS.has(w)) out.mask ||= w;
    else if (known?.has(w)) out.name ||= w;
    else other ||= w;
  }
  out.name ||= other;
  return out;
}

module.exports = { FINISH_STRENGTH_NAMES, FINISH_SPOT_POSITIONS, FINISH_MASK_NAMES, RESERVED_FINISH_AXIS_WORDS, finishValueWords, splitFinishValue };

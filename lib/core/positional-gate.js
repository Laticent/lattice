/**
 * lib/core/positional-gate.js — could this deck hold a positional rule about a slide? The cheap gate the engine, the
 * Marp bake and the host read before they reach for the positional rewrite (lib/core/positional-css.mjs), kept apart
 * from it so a build that loads the rewrite on demand carries only this.
 *
 * It needs CSS of the deck's own (a `<style>` element or a `style:` key) and a positional pseudo-class spelled with its
 * colon, so prose that says "month-one" or "first-class" does not trip it. A false yes costs one scan; a no costs
 * nothing. Plain substring tests, no pattern.
 */
function wantsPositional(text) {
  const s = String(text ?? '').toLowerCase();
  if (!s.includes('section') || !(s.includes('<style') || s.includes('style:'))) return false;
  return s.includes(':nth-') || s.includes(':first-') || s.includes(':last-') || s.includes(':only-');
}

/**
 * Could this deck hold a rule the rewrite has to READ, if only to refuse it: a positional one, or one that picks a slide by
 * its neighbor (`section + section`, `~`, `:has(`). The host loads the rewrite for these, so the linter names a neighbor
 * rule in the browser as the CLI does (lib/authoring/lint-core.js `findPositionalAsWritten`). The engine keeps the narrower
 * gate above: it has nothing to do for a neighbor rule.
 */
function readsPositional(text) {
  if (wantsPositional(text)) return true;
  const s = String(text ?? '').toLowerCase();
  if (!s.includes('section') || !(s.includes('<style') || s.includes('style:'))) return false;
  return s.includes('+') || s.includes('~') || s.includes(':has(');
}

module.exports = { wantsPositional, readsPositional };

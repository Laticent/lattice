/**
 * lib/core/deck-styles.js — rewrite every stylesheet a deck's source holds, in place: the front matter's `style:` and
 * each in-slide `<style>` block. Two hosts answer a slide's place in a deck they rewrite: Export to Marp writes the
 * slides' Marp `id`s (lib/core/bake-splits.js `bakePositional`), and a lens's cut writes the places its own slides take
 * (lib/core/lente-cut.mjs). Both walk the deck here. Pure (no fs).
 */
const { boundaryParser: md, FRONT_MATTER } = require('./boundary-parser');
const { mapStyleBlocks } = require('./pane-css.js');

/**
 * `source` with each stylesheet rewritten. `rewriterFor` gets the body's block tokens (a host counts slides from them)
 * and returns the rewrite: `(css, q) => css`, where `q` is the quote an attribute selector it adds must use there.
 * @param {string} source
 * @param {(tokens: any[]) => (css: string, q: string) => string} rewriterFor
 */
function rewriteDeckStyles(source, rewriterFor) {
  const src = String(source);
  const fmMatch = src.match(FRONT_MATTER);
  const fm = fmMatch ? fmMatch[0] : '';
  const body = fmMatch ? src.slice(fm.length) : src;
  const tokens = md.parse(body, {});
  const rewrite = rewriterFor(tokens);
  return bakeFrontMatterStyle(fm, rewrite) + bakeStyleBlocks(body, tokens, rewrite);
}

/** The body with each in-slide `<style>` block rewritten, through the one `<style>` walk (lib/core/pane-css.js), which
 *  writes a changed block back through `sanitizeStyleText`. */
function bakeStyleBlocks(body, tokens, rewrite) {
  const lines = body.split('\n');
  const edits = [];
  for (const t of tokens) {
    if (t.type !== 'html_block' || !t.map || !t.content.toLowerCase().includes('<style')) continue;
    const text = lines.slice(t.map[0], t.map[1]).join('\n');
    const next = mapStyleBlocks(text, (css) => rewrite(css, '"'));
    if (next !== text) edits.push([t.map[0], t.map[1], next.split('\n')]);
  }
  for (const [a, b, rep] of edits.sort((x, y) => y[0] - x[0])) lines.splice(a, b - a, ...rep);
  return lines.join('\n');
}

/** The front matter's last top-level `style:` (lib/core/front-matter-style.js reads the same one), rewritten in place:
 *  a one-line quoted value takes the other quote in the attribute selectors it gains, and a `|` block keeps its indent.
 *  Read line by line, no pattern that could backtrack. Any other form is left as written. */
function bakeFrontMatterStyle(fm, rewrite) {
  const lines = String(fm).split('\n');
  let at = -1;
  for (let i = 0; i < lines.length; i++) if (lines[i].startsWith('style') && lines[i].slice(5).trimStart().startsWith(':')) at = i;
  if (at < 0) return fm;
  const value = lines[at].slice(lines[at].indexOf(':') + 1).trim();
  if (value.startsWith('|')) bakeStyleBlockLines(lines, at, rewrite);
  else bakeStyleQuoted(lines, at, value, rewrite);
  return lines.join('\n');
}

/** A one-line quoted `style:` value: the selectors it gains take the other quote. Any other form is left as written. */
function bakeStyleQuoted(lines, at, value, rewrite) {
  const q0 = value[0];
  if (!(q0 === '"' || q0 === "'") || value.length < 2 || !value.endsWith(q0)) return;
  const css = rewrite(value.slice(1, -1), q0 === '"' ? "'" : '"');
  lines[at] = `${lines[at].slice(0, lines[at].indexOf(':') + 1)} ${q0}${css}${q0}`;
}

/** A `|` block `style:` value, its two-space indent kept; it ends at the first line that is neither blank nor indented. */
function bakeStyleBlockLines(lines, at, rewrite) {
  let end = at + 1;
  while (end < lines.length && (lines[end] === '' || lines[end].startsWith('  '))) end++;
  // The closing fence is not part of the block.
  while (end > at + 1 && lines[end - 1] === '') end--;
  const css = lines.slice(at + 1, end).map((l) => l.slice(2)).join('\n');
  const next = rewrite(css, '"').split('\n').map((l) => (l ? `  ${l}` : l));
  lines.splice(at + 1, end - at - 1, ...next);
}

module.exports = { rewriteDeckStyles };

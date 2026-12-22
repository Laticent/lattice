/**
 * lib/core/settings-block-fold.js — a bundle deck coming BACK into Lattice: its settings block folded
 * into its front matter. The engine and lint read every deck through it; the runtime never does, so
 * it is a module of its own (docs/route-budget.json `engineJsGz`). The block itself:
 * lib/core/settings-block.js.
 */
const { keyGroups, classTokensOf } = require('./front-matter-groups');

// The block's grammar and the Marp export mark: a require-free sibling leaf, so the stale `theme:` rewrite
// (stale-palette-key.js) reads them without pulling this fold into the Studio's dev-server shim.
const { FRONT_MATTER_RE, settingsBlockAt, EXPORT_MARK } = require('./settings-block-at.js');

/**
 * Export to Marp writes the deck's LAST `pagination:` line as Marp's own `paginate:` on top (lib/core/marp-bundle-scope.js),
 * so coming back the last top `paginate:` line in `lines[from..to)` is `pagination:` again, on the same line. Returns its
 * index, or -1 when there is none or the top already says `pagination:` (a deck written by hand after the export).
 */
function paginateBack(lines, from, to) {
  let at = -1;
  for (let i = from; i < to; i++) {
    const l = lines[i];
    if (l.startsWith('pagination') && l.slice(10).trimStart().startsWith(':')) return -1;
    if (l.startsWith('paginate') && l.slice(8).trimStart().startsWith(':')) at = i;
  }
  if (at >= 0) lines[at] = `pagination${lines[at].slice(8)}`;
  return at;
}

/**
 * Export to Marp writes the deck's `palette:` as Marp's own `theme:` on top, on the same line (lib/export/bundle-front-matter.js):
 * Marp picks its theme from that key, and Lattice reads none of it. Coming back, each top-level `theme:` line in
 * `lines[from..to)` is `palette:` again. Returns how many lines it rewrote: none when the top already says `palette:`
 * (a deck written by hand after the export).
 */
function paletteBack(lines, from, to) {
  const at = [];
  for (let i = from; i < to; i++) {
    const l = lines[i];
    if (l.startsWith('palette') && l.slice(7).trimStart().startsWith(':')) return 0;
    if (l.startsWith('theme') && l.slice(5).trimStart().startsWith(':')) at.push(i);
  }
  for (const i of at) lines[i] = `palette${lines[i].slice(5)}`;
  return at.length;
}

/**
 * Fold a bundle's settings block back into its front matter — the way a bundle deck comes
 * BACK into Lattice (rendered, linted, re-exported). Returns the source unchanged when it
 * carries no block. The block's keys win over the top's, `class` is the union
 * (`mergeFrontMatter`), so the folded deck renders exactly as the bundle did.
 *
 * EVERY LINE KEEPS ITS NUMBER (the default), front matter included: the fold is written as
 * the same lines with the seam rewritten — the closing fence and the `<script>` line become
 * YAML comments and `</script>` becomes the closing fence — so each key stays on the line
 * the author sees it on. A key the top shares with the block is commented out at the top
 * (the block wins); for `class`, the block's first line carries the union. That is what lets
 * a lint finding, a fix that edits by line number, and an editor's line ↔ slide mapping work
 * on a bundle deck exactly as on any other. An earlier draft compacted the front matter and
 * padded below it: lines after the block kept their numbers, the keys did not, so a lint fix
 * aimed at a block key would have edited the wrong line.
 *
 * The exporter's re-export wants the compact merged form instead (it writes the block back itself,
 * and a re-export must be byte-identical): `foldSettingsBlockCompact`, lib/export/bundle-front-matter.js.
 */
function foldSettingsBlock(deckSource) {
  const src = String(deckSource || '');
  const at = settingsBlockAt(src);
  if (!at) {
    // An export whose front matter was all Marp keys has no block, and its `paginate:` and `theme:` still come back as
    // `pagination:` and `palette:`.
    if (!src.includes(EXPORT_MARK) || !FRONT_MATTER_RE.test(src)) return src;
    const lines = src.split('\n');
    const close = 1 + lines.slice(1).findIndex((l) => /^---[ \t]*\r?$/.test(l));
    if (close <= 0) return src;
    const paged = paginateBack(lines, 1, close) >= 0;
    return paletteBack(lines, 1, close) > 0 || paged ? lines.join('\n') : src;
  }
  const { lines, close, open, end } = at;
  paletteBack(lines, 1, close);

  // Each top-level key's line range, from the groups' own line counts (keyGroups keeps them in order).
  const ranges = (from, to) => {
    let at = from;
    return keyGroups(lines.slice(from, to).join('\n')).groups.map((g) => {
      const r = { key: g.key, start: at, end: at + g.text.split('\n').length, text: g.text };
      at = r.end;
      return r;
    });
  };
  const topRanges = ranges(1, close);
  const blockRanges = ranges(open + 1, end);
  const blockKeys = new Map(blockRanges.map((r) => [r.key, r]));
  const out = lines.slice();
  const commentOut = (from, to) => { for (let i = from; i < to; i++) out[i] = `#${out[i]}`; };
  for (const r of topRanges) {
    const mine = blockKeys.get(r.key);
    if (!mine) continue;
    commentOut(r.start, r.end);
    if (r.key === 'class') {
      const union = [...new Set([...classTokensOf(r.text), ...classTokensOf(mine.text)])];
      // The block's group may lead with its own comment lines; the `class:` line is the one to rewrite.
      const at = mine.start + mine.text.split('\n').findLastIndex((l) => /^class[ \t]*:/.test(l)); // the live one (#3050, D1)
      commentOut(mine.start, mine.end);
      out[at] = `class: ${union.join(' ')}`;
    }
  }
  // The top `paginate:` is the deck's last `pagination:` line, so it wins over an earlier repeat the export moved into
  // the block (`paginateBack`, above).
  if (paginateBack(out, 1, close) >= 0) for (const r of blockRanges) if (r.key === 'pagination') commentOut(r.start, r.end);
  for (let i = close; i <= open; i++) out[i] = '#';
  out[end] = '---';
  return out.join('\n');
}

module.exports = { FRONT_MATTER_RE, settingsBlockAt, foldSettingsBlock, paginateBack, paletteBack, EXPORT_MARK };

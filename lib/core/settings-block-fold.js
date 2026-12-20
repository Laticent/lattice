/**
 * lib/core/settings-block-fold.js — a bundle deck coming BACK into Lattice: its settings block folded
 * into its front matter. The engine and lint read every deck through it; the runtime never does, so
 * it is a module of its own (docs/route-budget.json `engineJsGz`). The block itself:
 * lib/core/settings-block.js.
 */
const { keyGroups, classTokensOf } = require('./front-matter-groups');

// The open tag, as settings-block.js writes it (kept literal here so the fold does not pull the
// merge and the DOM reader into the engine's boot bundle).
const SETTINGS_OPEN = '<script type="application/lattice-settings">';

// The front matter, closed at its FIRST fence — the same reading `readFrontMatterBlock` and Marpit
// make. One regex for "front matter, then the block" was the first draft, and its lazy body walked
// PAST the real closing fence to a later `---` that happened to be followed by a block (a deck that
// SHOWS a bundle in a fenced example): the whole deck up to there read as front matter, and rendered
// as one slide. Two anchored steps cannot do that.
const FRONT_MATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
/**
 * THE ONE GRAMMAR of a settings block in a deck source, shared by both folds (this one and the
 * exporter's `foldSettingsBlockCompact`) so they cannot disagree about where a block ends: directly
 * after the front matter (blank lines allowed), the open tag ALONE on its line, body lines with no
 * `<script` / `</script` in them, and `</script>` ALONE on its line (trailing spaces allowed on
 * both tag lines). Anything else is not a block and stays the author's text. Two grammars were the
 * red team's finding: a block closed mid-line made the line fold look for the next `</script>`
 * line ANYWHERE below, inside a fenced example, and fold a slide into the front matter.
 * @returns {{ lines: string[], close: number, open: number, end: number }|null} line indexes of
 *   the front matter's closing fence, the open tag and the close tag
 */
function settingsBlockAt(deckSource) {
  const src = String(deckSource || '');
  if (!FRONT_MATTER_RE.test(src)) return null;
  const lines = src.split('\n');
  // trimEnd, not `/[ \t\r]+$/`: that regex is quadratic on a long run of tabs (CodeQL js/polynomial-redos).
  const bare = (i) => (lines[i] || '').trimEnd();
  const close = 1 + lines.slice(1).findIndex((l) => /^---[ \t]*\r?$/.test(l));
  if (close < 1) return null;
  let open = close + 1;
  while (open < lines.length && bare(open) === '') open++;
  if (bare(open) !== SETTINGS_OPEN) return null;
  let end = open + 1;
  for (; end < lines.length && bare(end) !== '</script>'; end++) {
    if (/<\/?script/i.test(lines[end])) return null;
  }
  return end < lines.length ? { lines, close, open, end } : null;
}

// THE MARP EXPORT MARK: the export-settings line every Lattice export to Marp writes on its own line
// (lib/export/marp-bundle-html.js). A deck that carries it came FROM Lattice, so its Marp keys mean what they did.
const EXPORT_MARK = '\n<script type="application/lattice-export-settings">';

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

/** Whether `line` is the column-0 key `key` (`theme:`, `theme :`). */
function isTopKey(line, key) {
  return line.startsWith(key) && line.slice(key.length).trimStart().startsWith(':');
}

/** The value of a key line as the engine reads it: after the colon, quotes and a trailing comment off. */
function topScalar(line) {
  let v = line.slice(line.indexOf(':') + 1);
  for (let i = 0; i < v.length; i++) if (v[i] === '#' && (i === 0 || v[i - 1] === ' ' || v[i - 1] === '\t')) { v = v.slice(0, i); break; }
  v = v.trim();
  const q = v[0];
  return v.length >= 2 && (q === '"' || q === "'") && v.endsWith(q) ? v.slice(1, -1).trim() : v;
}

/**
 * A deck that still picks its colors with `theme:`, the key's name before the vocabulary rename
 * (engineering/decisions/2026-12-16-vocabulary-rename.md §3.1), rewritten to `palette:`: `paletteBack`'s twin for a
 * deck that is not a bundle. The engine reads only `palette:`, so the old line renders nothing. The linter's
 * `key-renamed` row and its `--fix` give the same deck; the Studio runs this when a deck arrives, which covers decks
 * stored outside the repo (a vault, a backup, a file).
 *
 * The key is renamed in place and keeps its value and comment, on the same line. When the deck also sets `palette:`,
 * that line decides and the old one goes; an empty `palette:` beside it is left for the author, as the lint leaves it.
 * A Marp bundle is left alone: its `theme:` is Marp's key, and `foldSettingsBlock` reads it back. Returns the source
 * unchanged (the same string) when there is nothing to rewrite.
 */
function renameStalePaletteKey(source) {
  const src = String(source ?? '');
  const m = src.match(FRONT_MATTER_RE);
  if (!m) return source;
  if (src.includes(EXPORT_MARK) || settingsBlockAt(src)) return source;
  const lines = m[1].split('\n');
  // Block-scalar bodies are indented, so a column-0 test never reads one as a key.
  const at = lines.findLastIndex((l) => isTopKey(l, 'theme'));
  if (at < 0) return source;
  const palette = lines.find((l) => isTopKey(l, 'palette'));
  if (palette !== undefined && topScalar(palette) === '') return source; // either edit would lose a word: the lint says so
  // The last `theme:` is the one the deck meant (YAML's last key wins); it becomes `palette:` unless the deck already
  // says `palette:`, and every other `theme:` line goes, in this one pass, as the lint's fix does.
  const out = [];
  lines.forEach((l, i) => {
    if (i === at && palette === undefined) out.push(`palette${l.slice('theme'.length)}`);
    else if (!isTopKey(l, 'theme')) out.push(l);
  });
  lines.length = 0;
  lines.push(...out);
  const open = src.slice(0, src.indexOf('\n') + 1);
  return open + lines.join('\n') + src.slice(open.length + m[1].length);
}

module.exports = { FRONT_MATTER_RE, settingsBlockAt, foldSettingsBlock, paginateBack, paletteBack, EXPORT_MARK, renameStalePaletteKey };

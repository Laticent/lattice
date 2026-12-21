/**
 * lib/core/settings-block-fold.js — a bundle deck coming BACK into Lattice: its settings block folded
 * into its front matter. The engine and lint read every deck through it; the runtime never does, so
 * it is a module of its own (docs/route-budget.json `engineJsGz`). The block itself:
 * lib/core/settings-block.js.
 */
const { keyGroups, classTokensOf } = require('./front-matter-groups');
const { isDeckTheme, THEME_NAMES } = require('./front-matter-key');
const { nearestName } = require('./edit-distance.js');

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
 * What a top-level `theme:` value is, now that `theme:` names the whole look and once named the colors
 * (engineering/decisions/2026-12-16-vocabulary-rename.md §3.1–3.2). The one decision the lint (`key-renamed`,
 * `unknown-theme`) and the Studio's rewrite on open (`renameStalePaletteKey`) both read, so they agree on every line:
 *   - `'theme'`   a theme name, in any case: the live key, left alone;
 *   - `'palette'` a palette the caller knows (built-in, installed or saved; `paletteNames`, any case): the old key;
 *   - `'typo'`    close to a theme name (the lint's "did you mean" bound, lib/core/edit-distance.js): a misspelled
 *                 look, which `unknown-theme` fixes and the Studio leaves for the author;
 *   - `'palette'` anything else: an old palette nobody here can see, so the old key all the same.
 * Palettes are checked before typos because a palette may sit close to a theme name (`brina` is two edits from `brand`).
 * @param {string} value the line's value as the engine reads it
 * @param {Iterable<string>} [paletteNames]
 * @returns {'theme'|'palette'|'typo'}
 */
function themeLineKind(value, paletteNames = []) {
  const v = String(value ?? '').trim();
  if (isDeckTheme(v)) return 'theme';
  const low = v.toLowerCase();
  for (const n of paletteNames || []) if (String(n).toLowerCase() === low) return 'palette';
  return v && nearestName(v, THEME_NAMES) ? 'typo' : 'palette';
}

/**
 * The edits that move a deck's old `theme:` lines (`themeLineKind` says `'palette'`) to `palette:`, as the lint's fix
 * and the Studio's rewrite both make them. `lines` is the front matter split on newlines, block-scalar bodies blank or
 * indented (only a column-0 key is read). The LAST old line is the palette the deck meant (YAML's last key wins): it
 * becomes `palette:`, keeping its value and comment, unless the deck already says `palette:`, which then decides. Every
 * other old line goes. A `theme:` that names a theme, or a typo of one, stays where it is. When the deck's `palette:`
 * is empty, either edit would lose a word, so nothing moves and `stuck` lists the old lines for the lint to report.
 * @param {string[]} lines
 * @param {Iterable<string>} [paletteNames]
 * @returns {{ edits: Array<{ at: number, to: string|null }>, stuck: number[], decides: boolean }}
 *   `to` is the line's replacement (`paletteLine`), null to delete it; `decides` says the deck's own `palette:` decided
 */
function stalePaletteEdits(lines, paletteNames = []) {
  const names = [...(paletteNames || [])];
  const old = [];
  lines.forEach((l, i) => {
    if (isTopKey(l, 'theme') && themeLineKind(topScalar(l), names) === 'palette') old.push(i);
  });
  if (!old.length) return { edits: [], stuck: [], decides: false };
  const palette = lines.findLast((l) => isTopKey(l, 'palette'));
  if (palette !== undefined && topScalar(palette) === '') return { edits: [], stuck: old, decides: false };
  const keep = palette === undefined ? old[old.length - 1] : -1;
  return { edits: old.map((at) => ({ at, to: at === keep ? paletteLine(lines[at], names) : null })), stuck: [], decides: palette !== undefined };
}

/**
 * An old `theme:` line as the `palette:` line it stands for: the key renamed in place, the value and comment kept. A
 * value that names a known palette in another case is written as that palette's name (`theme: Indaco` → `palette:
 * indaco`), because `palette:` matches names exactly; the lint and the Studio both write it so.
 */
function paletteLine(line, paletteNames = []) {
  const rest = line.slice('theme'.length);
  const value = topScalar(line);
  const low = value.toLowerCase();
  const name = value && paletteNames.find((n) => String(n).toLowerCase() === low && n !== value);
  if (!name) return `palette${rest}`;
  const colon = rest.indexOf(':') + 1;
  return `palette${rest.slice(0, colon)}${rest.slice(colon).replace(value, name)}`;
}

/**
 * A deck that still picks its colors with `theme:`, the key's name before the vocabulary rename
 * (engineering/decisions/2026-12-16-vocabulary-rename.md §3.1), rewritten to `palette:`: `paletteBack`'s twin for a
 * deck that is not a bundle. The engine reads only `palette:`, so the old line renders nothing. The linter's
 * `key-renamed` fix gives the same deck, from the same edits (`stalePaletteEdits`); the Studio runs this when a deck
 * arrives, which covers decks stored outside the repo (a vault, a backup, a file). `paletteNames` are the palettes the
 * caller knows (the Studio's built-in and saved ones), so a saved palette close to a theme name still reads as one.
 *
 * The key is renamed in place and keeps its value and comment, on the same line. A Marp bundle is left alone: its
 * `theme:` is Marp's key, and `foldSettingsBlock` reads it back. A `theme:` that names a theme (`theme: editorial`) is
 * the live key, and a near miss of one (`theme: editoral`) is the lint's to fix: both stay. Returns the source
 * unchanged (the same string) when there is nothing to rewrite.
 * @param {string} source
 * @param {Iterable<string>} [paletteNames]
 */
function renameStalePaletteKey(source, paletteNames = []) {
  const src = String(source ?? '');
  const m = src.match(FRONT_MATTER_RE);
  if (!m) return source;
  if (src.includes(EXPORT_MARK) || settingsBlockAt(src)) return source;
  const lines = m[1].split('\n');
  const { edits } = stalePaletteEdits(lines, paletteNames);
  if (!edits.length) return source;
  const to = new Map(edits.map((e) => [e.at, e.to]));
  const out = [];
  lines.forEach((l, i) => {
    if (!to.has(i)) out.push(l);
    else if (to.get(i) !== null) out.push(to.get(i));
  });
  const open = src.slice(0, src.indexOf('\n') + 1);
  return open + out.join('\n') + src.slice(open.length + m[1].length);
}

module.exports = { FRONT_MATTER_RE, settingsBlockAt, foldSettingsBlock, paginateBack, paletteBack, EXPORT_MARK, renameStalePaletteKey, stalePaletteEdits, themeLineKind };

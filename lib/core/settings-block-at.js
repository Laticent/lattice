'use strict';
/**
 * lib/core/settings-block-at.js: where a deck's settings block is, and the mark a Lattice export to Marp writes. Shared by
 * the bundle fold (settings-block-fold.js) and the stale `theme:` rewrite (stale-palette-key.js). A leaf with no imports,
 * so the Studio's dev-server shim can inline it.
 */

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

module.exports = { FRONT_MATTER_RE, settingsBlockAt, EXPORT_MARK };

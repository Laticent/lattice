'use strict';
/**
 * lib/core/stale-palette-key.js: a deck that still picks its colors with `theme:`, the key's name before the
 * vocabulary rename (engineering/decisions/2026-12-16-vocabulary-rename.md §3.1–3.2), and the edits that make it
 * `palette:`. The lint (`key-renamed`, `unknown-theme`) and the Studio's rewrite on open read it; the engine never
 * does, so it is a module of its own and stays out of the engine bundle (docs/route-budget.json `engineJsGz`).
 */
const { isDeckTheme, THEME_NAMES, frontMatterScalar } = require('./front-matter-key');
const { nearestName } = require('./edit-distance.js');
const { FRONT_MATTER_RE, settingsBlockAt, EXPORT_MARK } = require('./settings-block-at.js');
// Every require here is a require-free sibling, so the Studio's dev-server shim can inline this file
// (docs/src/plugins/vite-cjs-lib-dev.test.ts). So it reads a key line with front-matter-key's own scalar reader, the one
// the engine uses, rather than the `backdrop:` fold's helpers in lib/finishes/finish-key-merge.js.

/** Whether `line` is the column-0 key `key` (`theme:`, `theme :`). */
const isTopKey = (line, key) => line.startsWith(key) && line.slice(key.length).trimStart().startsWith(':');
/**
 * A key line's value as the engine reads it: after the colon, quotes and a trailing comment off. A value that opens
 * with `#` is all comment (YAML's reading): `frontMatterScalar` keeps it, and a `palette: # later` line then read as a
 * palette that "decides", so the rewrite deleted the one color the deck named (the checker's finding on #4403).
 */
const topScalar = (line) => {
  const raw = line.slice(line.indexOf(':') + 1);
  return raw.trimStart().startsWith('#') ? '' : frontMatterScalar(raw);
};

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

module.exports = { renameStalePaletteKey, stalePaletteEdits, themeLineKind };

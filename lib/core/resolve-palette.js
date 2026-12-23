/**
 * Resolve the active palette name from the four-tier precedence chain
 * Lattice exposes:
 *
 *   1. Explicit CLI argument (`--palette` flag or 4th positional)
 *   2. `LATTICE_PALETTE` environment variable
 *   3. Deck front-matter `palette:` directive
 *   4. Default: `DEFAULT_PALETTE` (lib/core/default-palette.js)
 *
 * Higher tiers override lower. Empty/whitespace strings at any tier
 * are treated as "not specified" so an empty `LATTICE_PALETTE=`
 * environment doesn't accidentally win the chain.
 *
 * Front-matter parsing accepts `palette: indaco`, `palette: 'cuoio'`,
 * `palette: "cuoio"`, with optional surrounding whitespace. Anything
 * outside the leading `---\n…\n---\n` block is ignored.
 */

const { topLevelRegisterValue } = require('./front-matter-key');

const { DEFAULT_PALETTE: DEFAULT } = require('./default-palette');

// A palette name becomes a FILENAME (`palettes/<name>/<name>.css`), so the value has to be
// constrained or a deck could path-traverse out of the themes directory. It used to be
// constrained implicitly, by the read pattern's own `([A-Za-z0-9_-]+)` capture. That
// conflated two jobs — reading the value and validating it — and the reading half was
// wrong: the pattern is anchored to `$`, so `palette: cuoio  # brand` matched NOTHING and
// the deck silently fell back to the default while the engine's own parse read `cuoio`.
// Now the read is shared and the constraint is its own explicit, testable predicate.
const SAFE_PALETTE_NAME = /^[A-Za-z0-9_-]+$/;

const { foldSettingsBlock } = require('./settings-block-fold');

function readFrontMatterTheme(md) {
  if (!md) return null;
  // NORMALIZE, don't pattern-match. This reader was the lone exception of ~55 whose regex
  // lacked `\r?`, and a Windows-authored deck lost its declared theme because of it (#1349).
  // The read boundaries now normalize, so this is belt-and-braces — but a `\r?\n` pattern is
  // belt-and-braces only for CRLF: it structurally cannot match a lone CR, because there is no
  // `\n` to anchor on. Normalizing the input instead makes the tolerance true for all three
  // conventions and keeps the pattern below simple, which is the whole argument of #1349.
  md = String(md).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  // A Marp bundle carries the palette as Marp's `theme:` on top; read the deck as the engine does, folded
  // (lib/core/settings-block-fold.js, a no-op on every other deck), so the CLI and the engine agree on it.
  md = foldSettingsBlock(md);
  const m = md.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return null;
  // The shared scalar rule — the same one the engine's own `parseFrontMatter` uses — so the
  // CLI/export path and the render path cannot disagree about which palette a deck declared.
  // The deck's preset answers for an absent `palette:` (D1, engineering/decisions/2026-11-20-deck-preset-study.md),
  // through the same reader the engine fills its `theme` directive with (lib/engine/index.js `deckDirectives`).
  const value = topLevelRegisterValue(m[1], 'palette');
  if (value === null) return null;
  return SAFE_PALETTE_NAME.test(value) ? value : null;
}

function clean(s) {
  if (typeof s !== 'string') return null;
  const t = s.trim();
  return t.length > 0 ? t : null;
}

/**
 * A palette NAME, for a source that can carry an arbitrary string.
 *
 * The front-matter reader has always run `SAFE_PALETTE_NAME`; the CLI argument and the environment
 * variable did not, and the name is joined onto the themes directory to build a file path. So
 * `--palette ../../elsewhere/sheet` read a stylesheet from outside the shipped themes — measured
 * carrying a `section:nth-of-type(6)` rule into an exported artifact, which also walked past the
 * reader-view refusal on caller-supplied CSS. It throws rather than falling back, because a silent
 * fallback to the default palette is the failure this module's own docblock was written about: a deck
 * rendering in indaco while its author believes they asked for something else.
 *
 * @param {string|null} value the cleaned name
 * @param {'--palette'|'LATTICE_PALETTE'} where what to name in the error
 * @returns {string|null} the name, unchanged, when it is a name at all
 */
function requireSafeName(value, where) {
  if (value === null || SAFE_PALETTE_NAME.test(value)) return value;
  throw new Error(`${where}: '${value}' is not a palette name (letters, digits, '-' and '_' only).`);
}

/**
 * @param {Object} args
 * @param {string} [args.md]      Deck source (front matter included)
 * @param {string} [args.cliArg]  Palette name from CLI (positional or --palette)
 * @param {Object} [args.env]     Process environment (defaults to process.env)
 * @returns {{name: string, source: 'cli'|'env'|'front-matter'|'default'}}
 */
function resolvePalette({ md = '', cliArg = null, env = process.env } = {}) {
  const cli = requireSafeName(clean(cliArg), '--palette');
  if (cli) return { name: cli, source: 'cli' };

  const envName = requireSafeName(clean(env?.LATTICE_PALETTE), 'LATTICE_PALETTE');
  if (envName) return { name: envName, source: 'env' };

  const fm = clean(readFrontMatterTheme(md));
  if (fm) return { name: fm, source: 'front-matter' };

  return { name: DEFAULT, source: 'default' };
}

module.exports = { resolvePalette, readFrontMatterTheme, DEFAULT };

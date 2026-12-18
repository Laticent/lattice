/**
 * lib/core/front-matter-block.mjs
 *
 * THE STUDIO'S FRONT-MATTER BLOCK, as one function every reader of it shares: the Studio's writers
 * (docs/src/lib/front-matter.ts) and Lente's Lattice adapter (lib/core/lente-host.mjs), which the CLI reaches too
 * (HARD RULE #1). It moved here from front-matter.ts so the adapter could read the same block without a copy.
 *
 * The leading block is the ENGINE's block, read by its own fence (@laticent/segno-languages/front-matter, the code
 * lib/core/front-matter-fence.mjs carries): `---`, a line end, anything up to the first `\n---`, then that line's end.
 * So the Studio reads front matter exactly where the engine does: `--- ` with a trailing blank opens no block in either.
 * A leading BOM belongs to the block: the engine drops it before it looks for front matter
 * (S0, lib/core/deck-model.mjs), so `\uFEFF---` opens the deck's settings there, and the Studio
 * reads the same block (followups.d/3042-p3, now closed). Writers keep the BOM where it was.
 *
 * `frontMatterBlockMatch` returns `[block, inner]` and `open`, where the inner body starts. `block` runs past the closing
 * `---` and any fully-blank lines after it, so stripping the block leaves the body flush, WITHOUT eating a content line's
 * own leading indentation (each consumed blank line must end in a newline). The writers split the inner body on `\n`
 * alone, so a block whose opening or closing line ends in a lone `\r` (classic Mac line ends) is not read as one here: a
 * writer would put a key on the wrong line. No Lattice deck is written that way; the engine reads that block.
 */

import { frontMatterFence } from './front-matter-fence.mjs';

const FM_TAIL_RE = /^[ \t]*(?:\r?\n(?:[ \t]*\r?\n)*)?/;
/** @param {string} text @param {number} at */
const loneCr = (text, at) => text[at] === '\r' && text[at + 1] !== '\n';

/**
 * A leading byte-order mark, or ''.
 * @param {string} src
 */
export const bomOf = (src) => (src.charCodeAt(0) === 0xfeff ? '\uFEFF' : '');

/**
 * @typedef {[block: string, inner: string] & { open: number }} FrontMatterBlockMatch
 */

/**
 * The leading front-matter block of `source`, or null when it has none.
 * @param {string} source
 * @returns {FrontMatterBlockMatch | null}
 */
export function frontMatterBlockMatch(source) {
  const bom = bomOf(source);
  const text = bom ? source.slice(bom.length) : source;
  const f = frontMatterFence(text);
  if (!f || loneCr(text, 3) || loneCr(text, f.yamlTo)) return null;
  const end = f.closeEnd + (FM_TAIL_RE.exec(text.slice(f.closeEnd))?.[0].length ?? 0);
  const m = /** @type {FrontMatterBlockMatch} */ (/** @type {unknown} */ ([bom + text.slice(0, end), text.slice(f.yamlFrom, f.yamlTo)]));
  m.open = bom.length + f.yamlFrom;
  return m;
}

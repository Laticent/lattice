'use strict';
/**
 * One front-matter key line, read the way the engine reads it. The two folds that move an old key onto a new one share
 * it: lib/finishes/finish-key-merge.js (`backdrop:` → `finish:`) and lib/core/settings-block-fold.js (`theme:` →
 * `palette:`). It lives here, the lower layer, so both can import it. A leaf with no imports, so the Studio and the
 * engine bundle it at its own few lines.
 */

/** Whether `line` is the column-0 key `key` (`finish:`, `finish :`), never a longer key (`finish-override:`). */
function isTopKey(line, key) {
  return line.startsWith(key) && line.slice(key.length).trimStart().startsWith(':');
}

/** Where a key line's trailing comment starts (a `#` that opens the value or follows a space or tab), or -1. */
function commentStart(line) {
  const colon = line.indexOf(':') + 1;
  for (let i = colon; i < line.length; i++) if (line[i] === '#' && (i === colon || line[i - 1] === ' ' || line[i - 1] === '\t')) return i;
  return -1;
}

/** A key line's value as the engine reads it: after the colon, a trailing comment and the quotes off. */
function topScalar(line) {
  const c = commentStart(line);
  const v = line.slice(line.indexOf(':') + 1, c < 0 ? line.length : c).trim();
  const q = v[0];
  return v.length >= 2 && (q === '"' || q === "'") && v.endsWith(q) ? v.slice(1, -1).trim() : v;
}

module.exports = { isTopKey, commentStart, topScalar };

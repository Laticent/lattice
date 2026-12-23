/**
 * lib/finishes/finish-key-merge.js — the old `backdrop:` key, folded into `finish:`
 * (engineering/decisions/2026-12-16-vocabulary-rename.md §3.3).
 *
 * `finish: atrium` + `backdrop: 40 clear` is now one key, `finish: atrium 40 clear`. The engine reads only `finish:`,
 * so a deck that still says `backdrop:` renders its finish unrestrained. Two callers move the words, from the one rule
 * here, so they give the same deck:
 *   - the linter's `key-renamed` row for `backdrop:` (lib/authoring/lint-core.js `KEY_RENAMES`), whose merge is
 *     `mergeFinishWords`, so `lattice lint --fix` writes it;
 *   - the Studio, when a deck arrives (`foldRetiredBackdropKey`, docs/src/components/studio/StudioShell.tsx), beside
 *     the `theme:` → `palette:` rewrite.
 * test/unit/core/finish-key-merge.test.js holds the two equal.
 *
 * The rule: the old line's strength and mask words fill each axis `finish:` leaves empty; an axis set on both keeps
 * the `finish:` word, so the old word goes. A word that is neither a strength nor a mask never rendered, so it is
 * dropped rather than carried: on `finish:` it would read as a misspelled finish name and turn the finish off. With no
 * `finish:` line the old line becomes one (`finish: 40 clear`), whose missing name falls back to the theme's, exactly
 * as the old key restrained the theme's finish. Only the LAST `backdrop:` line moves (the one the engine read); an
 * earlier one is deleted. An empty `finish:` decides nothing and a `backdrop:` line with indented children is the
 * retired map form: in both cases any edit would lose words, so nothing moves. A block the fold empties goes whole.
 *
 * Pure string logic, fs-free. It requires only its sibling leaf, so the Studio's dev server can serve it
 * (docs/src/plugins/vite-cjs-lib-dev.mjs).
 */

const { FINISH_STRENGTH_NAMES, FINISH_MASK_NAMES } = require('./finish-axes');

const STRENGTH = new Set(FINISH_STRENGTH_NAMES);
const MASK = new Set(FINISH_MASK_NAMES);

/** The axis a word is on ('strength', 'mask'), or ''. A strength may carry a `%` (`40%`). */
function axisOf(word) {
  const w = String(word).toLowerCase();
  const bare = w.endsWith('%') ? w.slice(0, -1) : w;
  return STRENGTH.has(bare) ? 'strength' : MASK.has(w) ? 'mask' : '';
}

/** A value's words, split as the register reads them: spaces, commas and a YAML flow list's brackets. */
const wordsOf = (value) => String(value ?? '').trim().split(/[\s,[\]]+/).filter(Boolean);

/**
 * `finish:`'s value with the old `backdrop:` value's words added on the axes it leaves empty: the first strength and
 * the first mask, in that order, lower-cased, a `%` dropped. The finish's own words stay first and as written.
 * @param {string} finishValue the `finish:` line's value ('' when the deck has none)
 * @param {string} backdropValue the old line's value
 * @returns {string}
 */
function mergeFinishWords(finishValue, backdropValue) {
  const have = String(finishValue ?? '').trim();
  const filled = new Set(wordsOf(have).map(axisOf).filter(Boolean));
  const add = { strength: '', mask: '' };
  for (const word of wordsOf(backdropValue)) {
    const axis = axisOf(word);
    if (!axis || filled.has(axis) || add[axis]) continue;
    const low = word.toLowerCase();
    add[axis] = low.endsWith('%') ? low.slice(0, -1) : low;
  }
  const extra = [add.strength, add.mask].filter(Boolean);
  if (!extra.length) return have;
  // A YAML flow list (`finish: [atrium, 40]`) takes the words inside its brackets.
  if (have.startsWith('[') && have.endsWith(']')) return `${have.slice(0, -1).trimEnd()}${have.length > 2 ? ', ' : ''}${extra.join(', ')}]`;
  return [have, ...extra].filter(Boolean).join(' ');
}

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

/** `key: value`, keeping the old line's trailing comment. */
function keyLine(key, value, from) {
  const c = commentStart(from);
  return `${key}: ${value}${c < 0 ? '' : ` ${from.slice(c).trim()}`}`;
}

/** Whether the key line at `at` is the retired map form: a bare `backdrop:` header with indented children. */
const isMapHeader = (lines, at) => topScalar(lines[at]) === '' && /^[ \t]+\S/.test(lines[at + 1] ?? '');

/**
 * The edits that fold a deck's `backdrop:` lines into `finish:`. Only the LAST line's words move: it is the one the
 * engine read (YAML's last key wins), so an earlier line said nothing and is deleted, never merged. `lines` is the
 * front matter split on newlines.
 * @param {string[]} lines
 * @returns {{ edits: Array<{ at: number, to: string|null }>, stuck: number[] }}
 *   `to` is the line's replacement, null to delete it; `stuck` holds the old lines when no edit can move them without
 *   losing words
 */
function retiredBackdropEdits(lines) {
  const old = [];
  lines.forEach((l, i) => { if (isTopKey(l, 'backdrop')) old.push(i); });
  if (!old.length) return { edits: [], stuck: [] };
  // Any line in the map form: deleting its header would hand its children to the key above, so nothing moves.
  if (old.some((at) => isMapHeader(lines, at))) return { edits: [], stuck: old };
  const last = old[old.length - 1];
  const value = topScalar(lines[last]);
  const earlier = old.slice(0, -1).map((at) => ({ at, to: null }));
  const finishAt = lines.findLastIndex((l) => isTopKey(l, 'finish'));
  if (finishAt < 0) {
    const moved = mergeFinishWords('', value);
    return { edits: [...earlier, { at: last, to: moved ? keyLine('finish', moved, lines[last]) : null }], stuck: [] };
  }
  const have = topScalar(lines[finishAt]);
  if (have === '') return { edits: [], stuck: old };
  const merged = mergeFinishWords(have, value);
  const drop = [...earlier, { at: last, to: null }];
  return { edits: merged === have ? drop : [{ at: finishAt, to: keyLine('finish', merged, lines[finishAt]) }, ...drop], stuck: [] };
}

const FRONT_MATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/**
 * A deck source with its `backdrop:` lines folded into `finish:` (`retiredBackdropEdits`), or the same string when
 * there is nothing to move. Line endings inside the front matter are kept as written.
 * @param {string} source
 */
function foldRetiredBackdropKey(source) {
  const src = String(source ?? '');
  const m = src.match(FRONT_MATTER_RE);
  if (!m) return source;
  const raw = m[1].split('\n');
  const { edits } = retiredBackdropEdits(raw.map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l)));
  if (!edits.length) return source;
  const to = new Map(edits.map((e) => [e.at, e.to]));
  const lines = [];
  raw.forEach((l, i) => {
    if (!to.has(i)) lines.push(l);
    else if (to.get(i) !== null) lines.push(to.get(i) + (l.endsWith('\r') ? '\r' : ''));
  });
  // A block left with nothing in it goes, fences and all, as the linter's fix driver drops an emptied front matter.
  if (lines.every((l) => l.trim() === '')) return src.slice(m[0].length);
  // The match stops before the closing fence's `\r\n`, so its last line carries no `\r`: keep it so after the edits.
  const end = lines.length - 1;
  if (lines[end].endsWith('\r')) lines[end] = lines[end].slice(0, -1);
  const open = src.slice(0, src.indexOf('\n') + 1);
  return open + lines.join('\n') + src.slice(open.length + m[1].length);
}

module.exports = { mergeFinishWords, retiredBackdropEdits, foldRetiredBackdropKey };

/**
 * lib/core/lente-host.mjs
 *
 * LENTE'S LATTICE ADAPTER: a Lattice deck as a Lente `Doc` (engineering/decisions/2026-12-11-lente-deck-state-machine.md
 * §8.1, §8.2; the slide spine, engineering/decisions/2026-11-28-slide-spine-on-segno.md §1, slice 1). Lente's core
 * (@laticent/lente, docs/src/lib/lente/doc.ts) knows units, parts and groups and nothing of Markdown; this file tells it
 * what a slide is, with the engine's own rules. The CLI and the Studio import this one file (HARD RULE #1); the Studio's
 * deck outliner (docs/src/lib/deck-outline/deck-outline.ts) is a thin view of the Doc it holds.
 *
 * WHAT THE ADAPTER SAYS:
 *   · kinds: a group is a SECTION, a unit a SLIDE, a part a heading split (`split: headings`, the engine's default), a
 *     piece a PANE. Sections from dividers are spine slice 7 (`opensGroup`), not this file yet: until then a deck is one
 *     lead section.
 *   · units: the written slides, the text between two separators, from the deck model (lib/core/deck-model.mjs, Segno's
 *     markdown-it block rules configured from the engine's options). An empty slide is a unit (the engine renders it),
 *     except an empty FIRST chunk, which the engine drops. A first chunk holding only a link reference definition renders
 *     nothing either, but it is source an edit must keep, so it stays a unit.
 *   · parts: where each heading split starts, from `headingSplitPoints`, the function the engine's ruler injects its
 *     breaks at. A slide is parsed for this only when it holds two top-level h1/h2 candidates. That parse stays, and the
 *     spine note asked slice 1 to say why (§1): the split pulls an EYEBROW (a paragraph that is one inline-code child)
 *     onto the next page with its heading, and the deck model holds block tokens, not inline children, so reading the
 *     split off the model would need its inline pass for the slide, which is the same parse.
 *   · tags: Lattice's lens-tag carrier, the `lens` field of the slide's `<!-- @meta{…} -->` record
 *     (lib/core/lens-carrier.mjs), handed to Lente through the adapter rather than the module-level carrier.
 *
 * INCREMENTAL. `update` takes the old text's state and one changed span, and updates the model it holds with
 * `updateDeckModel`, which re-reads the slide the edit touched. It keeps every unit outside the separator-bounded region
 * around the edit, and only when every separator outside that region survived, shifted; an edit that changes how later
 * text parses (an opened fence, a setext underline, an HTML block running on) moves one, and the units are rebuilt from
 * the updated model. Lente assigns the ids either way. The deck-outline suite holds every incremental result to the full
 * build of the same text.
 */

import { openDoc, rendered } from '@laticent/lente';
import { FORWARD_SCAN_LINES } from '../plugins/blocks.generated.mjs';
import { boundaryParser, boundaryRulesGeneration } from './boundary-parser.mjs';
import { updateDeckModel } from './deck-model.mjs';
import { frontMatterBlockMatch } from './front-matter-block.mjs';
import { headingSplitPoints } from './heading-split-core.mjs';
import { recordLensCarrier } from './lens-carrier.mjs';
import { resolveSplitMode } from './resolve-split.mjs';
import { normalizeSourceText, slideBoundaryModel } from './slide-boundaries.mjs';
import { slideHidden } from './slide-hidden.mjs';

/**
 * @typedef {{ index: number, length: number }} Sep  a separator line and its terminator, absolute
 * @typedef {{ readonly body: string, readonly boundaries: Int32Array, lineStart(line: number): number, lineEnd(line: number): number }} BodyModel
 * @typedef {{ bodyStart: number, mode: 'rule' | 'headings', seps: Sep[], rulesGeneration: number, model: BodyModel, front: string }} DeckState
 *   `front`: the front matter between its fences ('' when none). A splice never touches it: an edit at or above the body
 *   start rebuilds.
 * @typedef {import('@laticent/lente').UnitSpan} UnitSpan
 * @typedef {import('@laticent/lente').EditSpan} EditSpan
 * @typedef {import('@laticent/lente').Doc<DeckState>} DeckDoc
 * @typedef {{ skipClosingCheck?: boolean, rebuild?: boolean }} TestSwitches
 */

// Line starts in `text`, split on exactly the terminators markdown-it folds, so line N here is markdown-it's line N.
/** @param {string} text */
function lineStarts(text) {
  const bom = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const starts = [bom];
  const TERMINATOR = /\r\n|\r|\n/g;
  TERMINATOR.lastIndex = bom;
  for (let m = TERMINATOR.exec(text); m; m = TERMINATOR.exec(text)) starts.push(m.index + m[0].length);
  return starts;
}

/**
 * The separators of a body as absolute character ranges (`base` added), the separator line plus its terminator, read
 * off the body's model. Offsets index the RAW body: when it is the model's text exactly (no `\r`, no BOM), the model's
 * own line offsets; otherwise they are measured on the raw string by the terminators markdown-it folds.
 * @param {BodyModel} model @param {string} body @param {number} base
 * @returns {Sep[]}
 */
function separatorsOf(model, body, base) {
  const lines = model.boundaries;
  if (!lines.length) return [];
  const out = new Array(lines.length);
  if (model.body === body) {
    for (let i = 0; i < lines.length; i++) {
      const s = model.lineStart(lines[i]);
      const e = model.lineEnd(lines[i]);
      out[i] = { index: s + base, length: (e < body.length ? e + 1 : e) - s };
    }
    return out;
  }
  const starts = lineStarts(body);
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    out[i] = { index: starts[ln] + base, length: (starts[ln + 1] ?? body.length) - starts[ln] };
  }
  return out;
}

// A chunk can only split on headings if it holds at least two top-level h1/h2 candidates. ATX: up to three spaces, then
// `#` or `##` and a space or the line end. Setext: an `=` or `-` underline. Anything in a container is indented or
// prefixed and never matches, which is correct: only a top-level heading splits. Over-counting (a candidate inside a
// fence) costs a parse, never a wrong answer, because the parse decides.
const ATX_CANDIDATE = /^ {0,3}#{1,2}(?:[ \t]|$)/gm;
const SETEXT_CANDIDATE = /^ {0,3}(?:=+|-+)[ \t]*$/m;
/** @param {string} text */
function mayHeadingSplit(text) {
  if (SETEXT_CANDIDATE.test(text)) return true;
  ATX_CANDIDATE.lastIndex = 0;
  let n = 0;
  while (ATX_CANDIDATE.exec(text)) if (++n >= 2) return true;
  return false;
}

/**
 * Where each heading split of one chunk begins, relative to the chunk's `from`. A chunk parsed alone tokenizes exactly
 * as it does inside the body: it is bounded by top-level separators, which close every open block, and
 * `headingSplitPoints` resets its state at each separator anyway.
 * @param {string} text @param {number} startRel @param {'rule' | 'headings'} mode
 * @returns {number[]}
 */
function partsOf(text, startRel, mode) {
  if (mode !== 'headings') return [startRel];
  // A region re-cut (an op that moves a slide past 500 others re-reads all of them) meets the same chunk texts again:
  // their splits are remembered, keyed by the text itself, so only a chunk whose text changed is scanned or parsed.
  const key = `${boundaryRulesGeneration()}\u0000${startRel}\u0000${text}`;
  const known = PARTS_MEMO.get(key);
  if (known) return known.slice();
  const out = splitPoints(text, startRel);
  if (PARTS_MEMO.size >= PARTS_MEMO_MAX) PARTS_MEMO.clear();
  PARTS_MEMO.set(key, out);
  return out.slice();
}
/** Heading splits by chunk text (see `partsOf`). Bounded: past the cap it starts over. */
const PARTS_MEMO = new Map();
const PARTS_MEMO_MAX = 4096;

/** @param {string} text @param {number} startRel @returns {number[]} */
function splitPoints(text, startRel) {
  if (!mayHeadingSplit(text)) return [startRel];
  const tokens = /** @type {Array<{ map?: [number, number] | null }>} */ (boundaryParser.parse(normalizeSourceText(text), {}));
  const points = headingSplitPoints(tokens);
  if (!points.length) return [startRel];
  const starts = lineStarts(text);
  const out = [startRel];
  for (const p of points) {
    const ln = tokens[p]?.map?.[0];
    if (typeof ln === 'number') {
      const at = starts[ln];
      if (at > out[out.length - 1]) out.push(at);
    }
  }
  return out;
}

/**
 * The units between consecutive separators, `seps[lo..hi)`, from `from` to `to` (see the head of this file for the
 * empty-chunk rules). An empty unit starts where it ends.
 * @param {string} source @param {number} bodyStart @param {readonly Sep[]} seps @param {'rule' | 'headings'} mode
 * @returns {UnitSpan[]}
 */
function chunks(source, bodyStart, seps, mode, lo = 0, hi = seps.length, from = bodyStart, to = source.length) {
  /** @type {UnitSpan[]} */
  const out = [];
  /** @param {number} a @param {number} b */
  const push = (a, b) => {
    const s = source.slice(a, b);
    const lead = s.length - s.trimStart().length;
    if (lead === s.length && a === bodyStart) return;
    out.push({ from: a, start: a + lead, end: b, parts: partsOf(s, lead, mode) });
  };
  let pos = from;
  for (let i = lo; i < hi; i++) {
    push(pos, seps[i].index);
    pos = seps[i].index + seps[i].length;
  }
  push(pos, to);
  return out;
}

/**
 * Where the body starts: past the front matter, and past a leading BOM either way, because the engine drops a BOM
 * before anything reads the deck (S0), so `\uFEFF---` is a break or the settings block there, never text.
 * @param {string} text
 */
export function deckBodyStart(text) {
  return frontMatterBlockMatch(text)?.[0].length || (text.charCodeAt(0) === 0xfeff ? 1 : 0);
}

/**
 * Lines a FORWARD-SCANNING block rule reacts to (each plugin block rule declares `scansAhead` in its manifest, and the
 * generated `FORWARD_SCAN_LINES` carries the patterns). The MODEL no longer needs this: `updateDeckModel` re-reads the
 * deck itself when such a rule was tried above the reused tail. The UNITS still do, for their ids: an edit whose region
 * holds such a line has always rebuilt the units, so a changed slide there gets its id from the full matching passes,
 * and Fuoco's focus sync keys on ids. The rebuild reads the model just updated, so it parses nothing from nothing.
 */
const LOOKAHEAD_LINE = new RegExp(
  Object.values(/** @type {Record<string, string>} */ (FORWARD_SCAN_LINES))
    .map((src) => `(?:${src})`)
    .join('|') || '(?!)',
  'm',
);

/** Counters for tests and the benchmark: how many updates went incremental vs full. */
export const deckSourceStats = { incremental: 0, full: 0, regionChars: 0 };

/**
 * Cut `text` from nothing. `held`: a model of this body the caller already has.
 * @param {string} text @param {BodyModel} [held]
 * @returns {{ state: DeckState, units: UnitSpan[] }}
 */
function openDeckSource(text, held) {
  const bodyStart = deckBodyStart(text);
  const mode = resolveSplitMode(text);
  const body = text.slice(bodyStart);
  const model = held ?? /** @type {BodyModel} */ (slideBoundaryModel(body));
  const seps = separatorsOf(model, body, bodyStart);
  const front = frontMatterBlockMatch(text)?.[1] ?? '';
  return { state: { bodyStart, mode, seps, rulesGeneration: boundaryRulesGeneration(), model, front }, units: chunks(text, bodyStart, seps, mode) };
}

/**
 * The cut of `text`, the old text changed over `span`. Two switches exist for the deck-outline suite alone, through
 * `makeLatticeDocAdapter`: `skipClosingCheck` is its failing arm (it switches off the check that every separator
 * outside the region survived, and the incremental-equals-full property must then go red; a property that cannot fail
 * is not evidence), and `rebuild` takes the rebuild path for any edit, so the suite holds Lente's id passes on both.
 * @param {{ state: DeckState, text: string, units: readonly UnitSpan[] }} prev @param {string} text @param {EditSpan} span
 * @param {TestSwitches} [hint]
 * @returns {import('@laticent/lente').SourceUpdate<DeckState>}
 */
function updateDeckSource(prev, text, span, hint) {
  const st = prev.state;
  const { from, toA, toB } = span;
  /** @param {BodyModel} [held] */
  const rebuild = (held) => {
    deckSourceStats.full++;
    const { state, units } = openDeckSource(text, held);
    return /** @type {const} */ ({ state, kind: 'rebuild', units });
  };
  // Front-matter edits can change the split mode and the body start; plugin admission changes the parser itself. All
  // rebuild. The split mode is read by its own front-matter regex: an edit just past a broken block can change one
  // and not the other, and both are cheap anchored reads.
  if (hint?.rebuild || from < st.bodyStart || st.rulesGeneration !== boundaryRulesGeneration()) return rebuild();
  if (deckBodyStart(text) !== st.bodyStart || resolveSplitMode(text) !== st.mode) return rebuild();
  const delta = toB - toA;

  // The region: from just after the last separator that ends before the edit, to the end of the first separator that
  // begins at or after the edit's old end. Both are untouched by the edit, so their old offsets hold (the second shifts).
  const seps = st.seps;
  let a = -1;
  for (let i = 0; i < seps.length; i++) {
    // Strictly before: a separator at the end of the text has no terminator, and an edit that starts where it ends
    // gives it one, changing its range.
    if (seps[i].index + seps[i].length < from) a = i;
    else break;
  }
  let b = seps.length;
  for (let i = a + 1; i < seps.length; i++) {
    if (seps[i].index >= toA) {
      b = i;
      break;
    }
  }
  // An edit that ENDS exactly where a separator line begins can still turn that line into a setext underline (typing a
  // paragraph line right above it). The region includes the separator, so that is detected below, not assumed away.
  const regionStart = a >= 0 ? seps[a].index + seps[a].length : st.bodyStart;
  const closing = b < seps.length ? seps[b] : null;
  const regionEndNew = closing ? closing.index + delta + closing.length : text.length;
  const regionText = text.slice(regionStart, regionEndNew);
  // THE MODEL, UPDATED: it re-reads the edited slide, and the whole deck when that is the only right answer (a
  // forward-scanning rule, math's `$$`, read past a break). The span is handed on in body offsets when both bodies are
  // the model's text exactly; otherwise the model diffs the normalized bodies itself.
  const body = text.slice(st.bodyStart);
  const norm = normalizeSourceText(body);
  const plain = norm === body && st.model.body.length === prev.text.length - st.bodyStart;
  const model = /** @type {BodyModel} */ (updateDeckModel(st.model, norm, plain ? { from: from - st.bodyStart, toA: toA - st.bodyStart, toB: toB - st.bodyStart } : undefined));
  if (LOOKAHEAD_LINE.test(regionText) || LOOKAHEAD_LINE.test(prev.text.slice(regionStart, closing ? closing.index + closing.length : prev.text.length))) return rebuild(model);
  const all = separatorsOf(model, body, st.bodyStart);
  /** @param {Sep} s */
  const shifted = (s) => ({ index: s.index + delta, length: s.length });
  let lo = 0;
  while (lo < all.length && all[lo].index < regionStart) lo++;
  let hi = lo;
  const regionEndNewBody = closing ? closing.index + delta : text.length;
  while (hi < all.length && all[hi].index < regionEndNewBody) hi++;
  const found = all.slice(lo, hi);
  // Every separator outside the region must have survived, shifted, or the units outside it no longer sit where they
  // did: rebuild them from the updated model.
  if (!hint?.skipClosingCheck) {
    const tail = closing ? seps.length - b : 0;
    let same = lo === a + 1 && all.length - hi === tail;
    for (let i = 0; same && i <= a; i++) same = all[i].index === seps[i].index && all[i].length === seps[i].length;
    for (let i = 0; same && i < tail; i++) {
      const want = shifted(seps[b + i]);
      same = all[hi + i].index === want.index && all[hi + i].length === want.length;
    }
    if (!same) return rebuild(model);
  }
  deckSourceStats.incremental++;
  deckSourceStats.regionChars += regionText.length;
  // The failing arm splices the region's separators onto the OLD tail, as the region parse this replaced did.
  const newSeps = hint?.skipClosingCheck ? [...seps.slice(0, a + 1), ...found, ...(closing ? [shifted(closing)] : []), ...seps.slice(b + 1).map(shifted)] : all;

  // Old units split three ways by where each STARTS, not where it ends: an empty unit starts where it ends, so one right
  // after the region's opening separator, or at the very end of the text, would sit on both edges at once. A unit
  // before the region starts before its opening separator ends; one after it starts past the closing separator's first
  // character; with no closing separator the region runs to the end and nothing is after.
  const regionEndOld = closing ? closing.index : prev.text.length;
  const units = prev.units;
  let first = 0;
  while (first < units.length && units[first].from < regionStart) first++;
  let after = units.length;
  if (closing) {
    after = first;
    while (after < units.length && !(units[after].from > regionEndOld)) after++;
  }
  const fresh = chunks(text, st.bodyStart, found, st.mode, 0, found.length, regionStart, regionEndNewBody);
  return { state: { bodyStart: st.bodyStart, mode: st.mode, seps: newSeps, rulesGeneration: st.rulesGeneration, model, front: st.front }, kind: 'splice', lo: first, hi: after, fresh, delta };
}

/**
 * True when the deck's first unit is a chunk the engine renders no page for: it has text (a whitespace-only one is no
 * unit at all, `chunks`) and the model reads no tokens in it (only a link reference definition, `leadingEmpty`).
 * @param {DeckState} state
 */
function leadingSilent(state) {
  const model = /** @type {BodyModel & { leadingEmpty?: boolean }} */ (state.model);
  if (!model.leadingEmpty) return false;
  const end = model.boundaries.length ? model.lineStart(model.boundaries[0]) : model.body.length;
  return model.body.slice(0, end).trim() !== '';
}

/**
 * A Lattice adapter for `openDoc`. Production code uses `latticeDocAdapter`; the switches are the deck-outline suite's.
 * @param {TestSwitches} [switches]
 * @returns {import('@laticent/lente').DocAdapter<DeckState>}
 */
export function makeLatticeDocAdapter(switches) {
  const sw = switches && (switches.skipClosingCheck || switches.rebuild) ? { ...switches } : undefined;
  return Object.freeze({
    kinds: Object.freeze({ group: 'section', unit: 'slide', part: 'part', piece: 'pane' }),
    source: Object.freeze({
      open: (/** @type {string} */ text) => openDeckSource(text),
      update: (/** @type {Parameters<typeof updateDeckSource>[0]} */ prev, /** @type {string} */ text, /** @type {EditSpan} */ span) => updateDeckSource(prev, text, span, sw),
      stale: (/** @type {DeckState} */ state) => state.rulesGeneration !== boundaryRulesGeneration(),
      frontMatter: (/** @type {DeckState} */ state) => state.front,
      bodyStart: (/** @type {DeckState} */ state) => state.bodyStart,
      // A first unit that starts the body and holds no tokens (only a link reference definition) is source an edit must
      // keep, and the engine renders no page for it (`leadingEmpty`, lib/core/slide-boundaries.mjs).
      renders: (/** @type {DeckState} */ state, /** @type {number} */ i) => i !== 0 || !leadingSilent(state),
    }),
    rules: Object.freeze({ tags: recordLensCarrier, hidden: slideHidden }),
  });
}

/** The Lattice adapter (Lente §8.1). */
export const latticeDocAdapter = makeLatticeDocAdapter();

/**
 * Open a Lattice deck as a Lente Doc. Advance it with `doc.type(text, span?)`; one writer per Doc (Lente §2.2).
 * @param {string} text @param {import('@laticent/lente').DocAdapter<DeckState>} [adapter]
 * @returns {DeckDoc}
 */
export function openDeck(text, adapter = latticeDocAdapter) {
  return openDoc(adapter, String(text ?? ''));
}

/**
 * Which written slide a render's page comes from (spine §7, option D; the state machine note §6): the engine stamps each
 * top-level section `data-lattice-slide="N"`, hidden ones included, and the structural auto-split adds `.k` to each page
 * it cuts from one (lib/engine/split-gate.js, lib/core/auto-split.js). `N` indexes Lente's `rendered` order; `.k` is the
 * render's own page of that slide (`run`, 0-based), which the source cannot predict. Null for a stamp the deck does not
 * have. `pieces` is the pane rule the render was made under (a panes slide the engine split at its size).
 * @param {DeckDoc} doc @param {string} stamp
 * @param {{ pieces?: (unitText: string) => number }} [o]
 * @returns {(import('@laticent/lente').PageRef & { run: number }) | null}
 */
export function pageOf(doc, stamp, o = {}) {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(stamp ?? ''));
  if (!m) return null;
  const ref = rendered(doc, o)[Number(m[1]) - 1];
  return ref ? { ...ref, run: m[2] ? Math.max(0, Number(m[2]) - 1) : 0 } : null;
}


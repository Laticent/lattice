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
 *     piece a PANE.
 *   · sections (Lente §2.1): a slide OPENS one when its EFFECTIVE class is a divider, in any variant, `light`
 *     included (the one rule, lib/core/section-boundary.mjs). Effective is the engine's overlay (lib/engine/slides.js):
 *     the slide's own record class, else the last carried one (`@meta{…, carry}`) on it or before it. The deck's
 *     `class:` never names a layout (lib/core/deck-class-register.js filters it), so it cannot make a divider. A
 *     HIDDEN divider opens no section, as in every other reader (lib/core/section-boundary.mjs; the owner, 2026-12-18,
 *     event 9c99e86f, reversing §16 question 2's untitled section); its slides belong to the section before. Because a
 *     carried class reaches later slides, an edit that changes what a slide carries re-reads the slides after it until
 *     what they inherit is the same as before (`settle`).
 *   · units: the written slides, the text between two separators, from the deck model (lib/core/deck-model.mjs, Segno's
 *     markdown-it block rules configured from the engine's options). An empty slide is a unit (the engine renders it),
 *     except an empty FIRST chunk, which the engine drops. A first chunk holding only a link reference definition renders
 *     nothing either, but it is source an edit must keep, so it stays a unit.
 *   · parts: where each heading split starts, from `headingSplitPoints`, the function the engine's ruler injects its
 *     breaks at. A slide is parsed for this only when it holds two top-level h1/h2 candidates. That parse stays, and the
 *     spine note asked slice 1 to say why (§1): the split pulls an EYEBROW (a paragraph that is one inline-code child)
 *     onto the next page with its heading, and the deck model holds block tokens, not inline children, so reading the
 *     split off the model would need its inline pass for the slide, which is the same parse.
 *   · outline (`rules.outline`): a slide's title and its panes' titles (lib/core/slide-title.mjs, the reader the
 *     `title-missing` rule uses), and whether it is hidden: a top-level `@meta{hide}` record, read by
 *     lib/core/hide-directive.mjs as the engine reads it (a bare `<!-- hide -->` hides nothing since the cut).
 *   · a known limit: units are slides, so a slide that splits on headings opens its section at the slide, though the
 *     engine resolves the class per part (a divider record after the first heading makes only a later part a divider).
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

import { openDoc, pages, rendered } from '@laticent/lente';
import { FORWARD_SCAN_LINES } from '../plugins/blocks.generated.mjs';
import { boundaryParser, boundaryRulesGeneration, normalizeSource } from './boundary-parser.mjs';

// The parser this module reads every slide with, its rules generation, and its plugin admission: what deck-facts, which
// reads slides through this module, keys its caches on and lets its host set (lib/core/deck-facts.mjs `followRules`).
export { boundaryRulesGeneration, setBoundaryPluginsOff } from './boundary-parser.mjs';

import { readSettingEntries } from './comment-directive.mjs';
import { updateDeckModel } from './deck-model.mjs';
import { frontMatterBlockMatch } from './front-matter-block.mjs';
import { headingSplitPoints } from './heading-split-core.mjs';
import { hideOfComment } from './hide-directive.mjs';
import { recordLensCarrier } from './lens-carrier.mjs';
import { readRecord } from './meta-door.mjs';
import { memoGet, memoSet } from './meta-memo.mjs';
import { resolveSourceSplitMode } from './resolve-split.mjs';
import { opensSection as opensSectionRule } from './section-boundary.mjs';
import { normalizeSourceText, slideBoundaryModel } from './slide-boundaries.mjs';
import { isWholeRecordComment } from './slide-hidden.mjs';
import { paneSource, slideTitles } from './slide-title.mjs';

/**
 * @typedef {{ index: number, length: number }} Sep  a separator line and its terminator, absolute
 * @typedef {{ readonly body: string, readonly boundaries: Int32Array, lineStart(line: number): number, lineEnd(line: number): number }} BodyModel
 * @typedef {readonly string[] | null} Carried  the class a slide passes on (the running class after it), null for none
 * @typedef {{ bodyStart: number, mode: 'rule' | 'headings', seps: Sep[], rulesGeneration: number, model: BodyModel, front: string, carry: Carried[] }} DeckState
 *   `front`: the front matter between its fences ('' when none). A splice never touches it: an edit at or above the body
 *   start rebuilds. `carry[i]`: what unit `i` passes on, so a splice knows what the slides after it inherit.
 * @typedef {import('@laticent/lente').UnitSpan} UnitSpan
 * @typedef {import('@laticent/lente').EditSpan} EditSpan
 * @typedef {import('@laticent/lente').Doc<DeckState>} DeckDoc
 * @typedef {{ skipClosingCheck?: boolean, rebuild?: boolean, skipCarryWalk?: boolean, parseSlides?: boolean, trustEveryKey?: boolean }} TestSwitches
 */

/** A slide's text, which never starts the file, with a leading byte-order mark masked as `parsedBody` masks one. @param {string} t */
const markText = (t) => (t.charCodeAt(0) === 0xfeff ? `\u00A0${t.slice(1)}` : t);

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
  // A long chunk (a photo's data URI) is scanned, not remembered: the slide being typed is a new text on every key, so
  // remembering it would flat-copy megabytes per key for an entry the next key cannot hit.
  if (text.length > PARTS_KEY_MAX) return splitPoints(text, startRel);
  const key = `${boundaryRulesGeneration()}\u0000${startRel}\u0000${text}`;
  const known = memoGet(PARTS_MEMO, key, PARTS_MEMO_CHARS);
  if (known) return known.slice();
  const out = splitPoints(text, startRel);
  memoSet(PARTS_MEMO, key, out, PARTS_MEMO_CHARS);
  return out.slice();
}
/** Heading splits by chunk text (see `partsOf`): the shared bounded memo (meta-memo.mjs), whose keys are flat copies, so a
 *  remembered chunk never keeps the deck it was sliced from alive. Bounded by characters held. */
const PARTS_MEMO = new Map();
const PARTS_MEMO_CHARS = 2_000_000;
const PARTS_KEY_MAX = 64_000;

/** @param {string} text @param {number} startRel @returns {number[]} */
function splitPoints(text, startRel) {
  if (!mayHeadingSplit(text)) return [startRel];
  const tokens = /** @type {Array<{ map?: [number, number] | null }>} */ (boundaryParser.parse(normalizeSourceText(markText(text)), {}));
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

// ── Sections: a slide's class settings, and whether it opens a section ─────────────────────────────────────────────

const CLASS_ONLY = { known: new Set(['class']), flags: new Set() };
/** @typedef {{ spot: Carried, carry: Carried, hidden: boolean, lens: string | null }} Settings */
/** @type {Settings} */
const NO_SETTINGS = Object.freeze({ spot: null, carry: null, hidden: false, lens: null });
/** One slide's settings by its text: a keystroke re-reads only the slide it touched. Replaced when the host changes the
 *  parser's plugin rules, which can change what a slide's comments are (a `$$` block). The shared bounded memo
 *  (meta-memo.mjs): keyed by a FLAT COPY of the slide, because a slide sliced out of the deck is, in V8, a view that keeps
 *  the whole deck alive; keyed by the view, this memo held every revision's text, about 1 MB a key at 1,000 slides
 *  (test/unit/core/lente-host-memory.test.js). Bounded by characters held, and a slide over the bound is not kept. */
const SETTINGS_CHARS = 2_000_000;
/** @type {Map<string, Settings>} */
let settingsMemo = new Map();
let settingsGeneration = -1;
/**
 * THE SLIDE BEING TYPED: one entry beside the memo, never copied and never capped. A key's fast path (below) carries the
 * typed slide's settings from its old text to its new one; through the memo that meant a flat copy of the whole slide per
 * key, and a slide over the memo's bound (a phone photo's data URI, about 5 MB) lost the fast path and was parsed on every
 * key. The slot holds ONE slide's text, a view of the revision it came from: the latest fast-path key or over-cap read,
 * usually the current revision, which the host holds anyway. After a structural edit or a switch of decks it can keep one
 * older revision alive until the next such key; never more than one.
 * @type {{ text: string | null, s: Settings | null }}
 */
let typedSlide = { text: null, s: null };
function memoFresh() {
  const g = boundaryRulesGeneration();
  if (g !== settingsGeneration) {
    settingsMemo = new Map();
    typedSlide = { text: null, s: null };
    settingsGeneration = g;
  }
  return settingsMemo;
}
/** @param {string} text @returns {Settings | undefined} */
const memoSettings = (text) => {
  const memo = memoFresh();
  return typedSlide.text === text ? /** @type {Settings} */ (typedSlide.s) : memoGet(memo, text, SETTINGS_CHARS);
};

/**
 * What a slide's top-level comment blocks set, in order: its own class (`spot`), the last class it carries on (`carry`),
 * and its hide mark (the last one wins). Only a TOP-LEVEL comment block is a setting: the engine expands a record only
 * there and reads `hide` only there (lib/engine/slides.js, lib/core/hide-directive.mjs), so a fenced, indented or quoted
 * record is not one.
 * @param {Iterable<string>} comments @returns {Settings}
 */
function settingsFrom(comments) {
  /** @type {Carried} */
  let spot = null;
  /** @type {Carried} */
  let carry = null;
  let hidden = false;
  /** @type {string | null} */
  let lens = null;
  for (const raw of comments) {
    // ONE record per block, as the engine expands it (lib/engine/slides.js `WHOLE_RECORD`): two comments on one line
    // apply nothing. And `hide` from a record only: the engine no longer reads a bare `<!-- hide -->` (the cut), as
    // the lint's agenda count already says (lib/authoring/lint-core.js `agendaLintPlan`).
    const c = String(raw).trim();
    if (!isWholeRecordComment(c)) continue;
    for (const dir of readSettingEntries(c, CLASS_ONLY)) {
      const words = Object.freeze(String(dir.value).split(/\s+/).filter(Boolean));
      if (dir.spot) spot = words;
      else carry = words;
    }
    const h = hideOfComment(c);
    if (h) hidden = h === 'on';
    // The lens tag lives in the record's `lens` field (lib/core/lens-carrier.mjs); the last record that sets it wins.
    const rec = readRecord(c.slice(4, c.endsWith('-->') ? -3 : undefined));
    if (rec?.ok && rec.d.lens !== undefined) lens = String(rec.d.lens);
  }
  return spot || carry || hidden || lens !== null ? Object.freeze({ spot, carry, hidden, lens }) : NO_SETTINGS;
}

/** Memoize `s` as the settings of slide text `text`. */
function remember(/** @type {string} */ text, /** @type {Settings} */ s) {
  // A slide over the memo's bound goes to the one typed-slide slot instead, so the next key in it takes the fast path.
  if (text.length > SETTINGS_CHARS) {
    memoFresh();
    typedSlide = { text, s };
  } else memoSet(memoFresh(), text, s, SETTINGS_CHARS);
  return s;
}

/**
 * One slide's settings from its text, for a keystroke: the slide's block tokens from the shared boundary parser, which
 * the deck model is held to token for token (lib/core/deck-model.mjs). Opening a deck reads them off the model instead
 * (`modelSettings`), which has parsed every slide already.
 * `fresh` (the suite's `parseSlides`) parses even when the memo holds the slide, and memoizes what it read.
 * @param {string} text @param {boolean} [fresh] @returns {Settings}
 */
function settingsOf(text, fresh) {
  if (!text.includes('<!--')) return NO_SETTINGS;
  const s = fresh ? undefined : memoSettings(text);
  if (s) return s;
  /** @type {Array<{ type: string, level: number, content: string }>} */
  const tokens = [];
  deckSourceStats.settingsParses++;
  boundaryParser.block.parse(normalizeSource(markText(text)), boundaryParser, {}, tokens);
  return remember(text, settingsFrom(tokens.filter((t) => t.type === 'html_block' && !t.level).map((t) => t.content)));
}

// A line, and an edit, holding none of the characters that open or close a block another line could depend on: an HTML
// tag or comment (`<`, `>`, which also mark a quote), a table pipe, a code span or fence, a math block.
const QUIET = /^[^<>|`$\n\r]*$/;
const LETTER = /[A-Za-z]/;
// A line that can open a link reference definition (`[a]: /u`). Whether it is one depends on text AFTER its first
// letter, and a definition, unlike a paragraph, lets a type-7 HTML block start on the next line and swallow a record
// there (the S7 checker's repro on #4071). A slide holding such a line is always parsed.
const DEFINITION_LINE = /^ {0,3}\[/m;

/**
 * Does one keystroke leave a slide's settings as they were, provably and without a parse? Yes when the edit sits on one
 * line, after that line's first letter, outside every comment, and neither the line nor the edit holds a character that
 * opens or closes a block (`QUIET`). What kind of block a line is depends on what comes before its first letter (indent,
 * a list marker, `#`, a fence); the lines judged by their whole content (a thematic break, a setext underline, a fence
 * closer, a table's delimiter row) hold no letter at all. The one exception is a link reference definition, decided by
 * its `]:`, so a slide holding a line that could open one is never taken this way. So the line keeps its kind and stays
 * non-blank, and no comment
 * block around it starts, ends or moves into or out of a container. Anything else answers false, and the slide is
 * parsed (`settingsOf`).
 * @param {string} before @param {string} after the slide's text, old and new @param {number} from @param {number} toA
 * @param {number} toB the edit, relative to the slide
 */
function proseKeystroke(before, after, from, toA, toB) {
  if (!QUIET.test(before.slice(from, toA)) || !QUIET.test(after.slice(from, toB))) return false;
  if (DEFINITION_LINE.test(before) || DEFINITION_LINE.test(after)) return false;
  const start = before.lastIndexOf('\n', from - 1) + 1;
  const endA = before.indexOf('\n', toA);
  const endB = after.indexOf('\n', toB);
  const lineA = before.slice(start, endA < 0 ? before.length : endA);
  const lineB = after.slice(start, endB < 0 ? after.length : endB);
  if (!QUIET.test(lineA) || !QUIET.test(lineB)) return false;
  const letter = lineA.search(LETTER);
  if (letter < 0 || from <= start + letter) return false;
  // Outside every comment: the last `<!--` above the line is closed above it. A `<!--` in code reads as open here,
  // which only declines the shortcut.
  const open = before.lastIndexOf('<!--', start);
  if (open >= 0) {
    const close = before.indexOf('-->', open + 4);
    if (close < 0 || close >= start) return false;
  }
  return true;
}

/**
 * Every unit's settings off the body's deck model, in one pass over its comment blocks (about 2.7 ms for 960 slides,
 * where a block parse per slide costs several times that). Null when the model's slides do not line up with the units,
 * and the caller reads each slide itself.
 * @param {string} text @param {readonly UnitSpan[]} spans @param {BodyModel} model
 * @returns {Settings[] | null}
 */
function modelSettings(text, spans, model) {
  const m = /** @type {any} */ (model);
  if (!m.slides || !m.directives) return null;
  const offset = m.slides.length - spans.length;
  if (offset !== 0 && offset !== 1) return null;
  /** @type {string[][]} */
  const byUnit = spans.map(() => []);
  for (const r of m.directives) {
    if (r.level || r.type !== 'html_block') continue;
    const u = r.slide - offset;
    if (u < 0 || u >= spans.length) return null;
    byUnit[u].push(m.blockContent(r) ?? m.body.slice(m.lineStart(r.fromLine), m.lineEnd(r.toLine - 1)));
  }
  return spans.map((sp, i) => (byUnit[i].length ? remember(text.slice(sp.from, sp.end), settingsFrom(byUnit[i])) : NO_SETTINGS));
}

/** Does a slide whose effective class is `words` open a section? A shown divider, in any variant: the one rule
 *  (lib/core/section-boundary.mjs), which reads no color or variant word, and a hidden divider opens none. */
const opensSection = (/** @type {Carried} */ words, /** @type {boolean} */ hidden) => opensSectionRule(words, { hidden });
const sameCarried = (/** @type {Carried} */ a, /** @type {Carried} */ b) => a === b || (!!a && !!b && a.join(' ') === b.join(' '));

/**
 * `spans` with `opens` set, and what each passes on, given what the slide before the first passes on (`incoming`).
 * `known`: each span's settings when the caller has them (`modelSettings`).
 * @param {string} text @param {readonly UnitSpan[]} spans @param {Carried} incoming @param {Settings[] | null} [known]
 * @param {boolean} [fresh]
 * @returns {{ spans: UnitSpan[], carry: Carried[] }}
 */
function settle(text, spans, incoming, known, fresh) {
  let run = incoming;
  const carry = new Array(spans.length);
  const out = spans.map((u, i) => {
    const s = known ? known[i] : settingsOf(text.slice(u.from, u.end), fresh);
    if (s.carry) run = s.carry;
    carry[i] = run;
    return { ...u, opens: opensSection(s.spot ?? run, s.hidden) };
  });
  return { spans: out, carry };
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
 * The body as the boundary parser must read it. The engine drops ONE byte-order mark, at the very start of the file
 * (`deckBodyStart` skips it). A mark at the start of a body that begins later (after the front matter, or a second mark)
 * is text to markdown-it: `\uFEFF---` is a paragraph, not a break. The kernel's parser strips a leading mark from any
 * text it reads, so that one is masked with a no-break space, which markdown-it's block rules also read as text (neither
 * is a space or a tab to them) and which keeps every offset (followups.d/4433-p3, closed).
 * @param {string} body @param {number} bodyStart
 */
function parsedBody(body, bodyStart) {
  return bodyStart > 0 ? markText(body) : body;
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
export const deckSourceStats = { incremental: 0, full: 0, regionChars: 0, settingsParses: 0 };

/**
 * Cut `text` from nothing. `held`: a model of this body the caller already has. `parseSlides` (the suite's) reads each
 * slide's settings with its own parse instead of off the model, so the suite can hold the two readers equal.
 * @param {string} text @param {BodyModel} [held] @param {boolean} [parseSlides]
 * @returns {{ state: DeckState, units: UnitSpan[] }}
 */
function openDeckSource(text, held, parseSlides) {
  const bodyStart = deckBodyStart(text);
  const mode = resolveSourceSplitMode(text);
  const body = text.slice(bodyStart);
  const model = held ?? /** @type {BodyModel} */ (slideBoundaryModel(parsedBody(body, bodyStart)));
  const seps = separatorsOf(model, body, bodyStart);
  const front = frontMatterBlockMatch(text)?.[1] ?? '';
  const cut = chunks(text, bodyStart, seps, mode);
  const { spans, carry } = settle(text, cut, null, parseSlides ? null : modelSettings(text, cut, model), parseSlides);
  return { state: { bodyStart, mode, seps, rulesGeneration: boundaryRulesGeneration(), model, front, carry }, units: spans };
}

/**
 * The cut of `text`, the old text changed over `span`. Two switches exist for the deck-outline suite alone, through
 * `makeLatticeDocAdapter`: `skipClosingCheck` is its failing arm (it switches off the check that every separator
 * outside the region survived, and the incremental-equals-full property must then go red; a property that cannot fail
 * is not evidence), `rebuild` takes the rebuild path for any edit, so the suite holds Lente's id passes on both, and
 * `skipCarryWalk` is the sections' failing arm (it stops re-reading the slides past the region whose inherited class
 * changed), `parseSlides` reads every slide's settings by its own parse, the keystroke's reader, on open too, and
 * `trustEveryKey` takes the prose-keystroke shortcut on any one-slide edit (its failing arm).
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
    const { state, units } = openDeckSource(text, held, hint?.parseSlides);
    return /** @type {const} */ ({ state, kind: 'rebuild', units });
  };
  // Front-matter edits can change the split mode and the body start; plugin admission changes the parser itself. All
  // rebuild. The split mode is read by its own front-matter regex: an edit just past a broken block can change one
  // and not the other, and both are cheap anchored reads.
  if (hint?.rebuild || from < st.bodyStart || st.rulesGeneration !== boundaryRulesGeneration()) return rebuild();
  if (deckBodyStart(text) !== st.bodyStart || resolveSourceSplitMode(text) !== st.mode) return rebuild();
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
  const norm = normalizeSourceText(parsedBody(body, st.bodyStart));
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
  // ONE SLIDE RETYPED IN ITS TEXT: its settings are the old text's, so the keystroke parses nothing for sections
  // (`proseKeystroke` says when that is provable). The common key, typing a word, takes this path.
  if (after - first === 1 && found.length === 0) {
    const old = units[first];
    const was = prev.text.slice(old.from, old.end);
    const known = was.includes('<!--') ? memoSettings(was) : NO_SETTINGS;
    const end = old.end + delta;
    if (known && from >= old.from && toA <= old.end && (hint?.trustEveryKey || proseKeystroke(was, text.slice(old.from, end), from - old.from, toA - old.from, toB - old.from))) {
      const now = text.slice(old.from, end);
      if (now.includes('<!--')) {
        memoFresh();
        typedSlide = { text: now, s: known };
      }
    }
  }
  // SECTIONS. The region's slides take what the slide before it passes on. Past the region, a slide is re-read only while
  // what it inherits differs from before (a carried class added, changed or removed), and joins the splice with its
  // `opens` new; the first slide that inherits what it did before ends it, since everything after it is as it was.
  const settled = settle(text, chunks(text, st.bodyStart, found, st.mode, 0, found.length, regionStart, regionEndNewBody), first > 0 ? st.carry[first - 1] : null);
  const fresh = settled.spans;
  const carry = settled.carry;
  let run = carry.length ? carry[carry.length - 1] : first > 0 ? st.carry[first - 1] : null;
  let end = after;
  while (!hint?.skipCarryWalk && end < units.length && !sameCarried(run, end > 0 ? st.carry[end - 1] : null)) {
    const u = units[end];
    const moved = { from: u.from + delta, start: u.start + delta, end: u.end + delta, parts: u.parts };
    const s = settingsOf(text.slice(moved.from, moved.end));
    if (s.carry) run = s.carry;
    fresh.push({ ...moved, opens: opensSection(s.spot ?? run, s.hidden) });
    carry.push(run);
    end++;
  }
  // What each unit passes on. When the splice replaced its run one for one and every value is the same (typing that
  // changes no carried class, the common key), the old array is shared: it is never written after it is made.
  let nextCarry = st.carry;
  if (carry.length !== end - first || carry.some((c, i) => !sameCarried(c, st.carry[first + i]))) nextCarry = [...st.carry.slice(0, first), ...carry, ...st.carry.slice(end)];
  return { state: { bodyStart: st.bodyStart, mode: st.mode, seps: newSeps, rulesGeneration: st.rulesGeneration, model, front: st.front, carry: nextCarry }, kind: 'splice', lo: first, hi: end, fresh, delta };
}

/**
 * What the outline shows of one slide (Lente §2.1): its title, its hide mark, and its panes' titles.
 * @param {string} text @returns {import('@laticent/lente').UnitOutline}
 */
function unitOutline(text) {
  const { title, panes } = slideTitles(text);
  return { title, hidden: settingsOf(text).hidden, pieces: panes };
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
  const sw = switches && (switches.skipClosingCheck || switches.rebuild || switches.skipCarryWalk || switches.parseSlides || switches.trustEveryKey) ? { ...switches } : undefined;
  return Object.freeze({
    kinds: Object.freeze({ group: 'section', unit: 'slide', part: 'part', piece: 'pane' }),
    source: Object.freeze({
      open: (/** @type {string} */ text) => openDeckSource(text, undefined, sw?.parseSlides),
      update: (/** @type {Parameters<typeof updateDeckSource>[0]} */ prev, /** @type {string} */ text, /** @type {EditSpan} */ span) => updateDeckSource(prev, text, span, sw),
      stale: (/** @type {DeckState} */ state) => state.rulesGeneration !== boundaryRulesGeneration(),
      frontMatter: (/** @type {DeckState} */ state) => state.front,
      bodyStart: (/** @type {DeckState} */ state) => state.bodyStart,
      // A first unit that starts the body and holds no tokens (only a link reference definition) is source an edit must
      // keep, and the engine renders no page for it (`leadingEmpty`, lib/core/slide-boundaries.mjs).
      renders: (/** @type {DeckState} */ state, /** @type {number} */ i) => i !== 0 || !leadingSilent(state),
    }),
    // One hide reader for the Doc: `hidden` (pages) and the outline's `hidden` both read the memoized settings. The facts
    // hooks delegate to the readers lib/core/deck-facts.mjs installs when it loads (`setDeckFactsRules`).
    rules: Object.freeze({
      tags: recordLensCarrier,
      hidden: (/** @type {string} */ t) => settingsOf(t).hidden,
      outline: unitOutline,
      piece: paneSource,
      inputs: (/** @type {number} */ i, /** @type {(j: number) => string} */ unitText) => factsRules?.inputs(i, unitText) ?? '',
      facts: (/** @type {string} */ t, /** @type {{ context: string, inputs: string }} */ from) => factsRules?.facts(t, from) ?? NO_FACTS,
      deckFacts: (/** @type {string} */ context) => factsRules?.deckFacts(context) ?? NO_FACTS,
    }),
  });
}

const NO_FACTS = Object.freeze({});
/** @typedef {{ inputs(i: number, unitText: (j: number) => string): string, facts(unitText: string, from: { context: string, inputs: string }): Readonly<Record<string, unknown>>, deckFacts(context: string): Readonly<Record<string, unknown>> }} DeckFactsRules */
/** @type {DeckFactsRules | null} */
let factsRules = null;
/**
 * THE DECK FACTS READERS, installed by lib/core/deck-facts.mjs when it loads (engineering/decisions/
 * 2026-12-12-lente-deck-facts.md §4). They stay out of this module so the hosts that load it at startup (the Studio's
 * outline) carry none of them; `doc.facts()` is read only through deck-facts, which installs them first.
 * @param {DeckFactsRules} rules
 */
export function setDeckFactsRules(rules) {
  factsRules = rules;
}

/**
 * One slide's settings from its text (memoized): its own class (`spot`), the class it carries on (`carry`), its hide
 * mark and its lens tag. The reader the adapter splits sections and carries classes with, for deck-facts.
 * @param {string} text @returns {Readonly<{ spot: readonly string[] | null, carry: readonly string[] | null, hidden: boolean, lens: string | null }>}
 */
export function slideSettings(text) {
  return settingsOf(String(text ?? ''));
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
 * Every PART of every written slide, hidden ones included, each trimmed: the sections the engine renders, in order,
 * before the render's own splits (panes, the measured and structural splits) and before hidden ones drop. A slide the
 * engine splits on its headings gives one text per part; an empty slide gives ''. The CLI's chart narration reads it
 * (lattice.js), and so does `partSlides` in tools/lib/lente-views.mjs. It replaced lib/core/section-source-split.js
 * on 2026-12-21; equal to it on every committed deck (engineering/decisions/2026-12-21-lente-code-complete-plan.md, PR 2).
 * @param {string} text @returns {string[]}
 */
export function partTexts(text) {
  const doc = openDeck(text);
  return doc.units.flatMap((u, i) => {
    const t = doc.unitText(i);
    return u.parts.map((at, k) => t.slice(at, u.parts[k + 1]).trim());
  });
}

/**
 * Where each WRITTEN slide sits in `text`, hidden ones included: Lente's units, cut by this adapter's own `chunks`, without
 * opening a Doc (no ids, no sections, no settings). `from`..`end` is the whole chunk between two separators, `start` where
 * its text begins, and `to` where its trimmed text ends, so `text.slice(start, to)` is the slide's text trimmed. A
 * blank first chunk is no slide (the engine drops it); a first chunk holding only a link reference definition is one,
 * as in `openDeck`, because an edit must keep it. The Studio's written view reads this (docs/src/lib/deck-lint.ts
 * `splitSlides` and `slideRanges`, the chat's splice in docs/src/components/studio/ai/mastro-edits.js), so the rail,
 * the lint, the coach and the chat count the slides Lente counts (engineering/decisions/2026-12-21-lente-code-complete-plan.md, PR 3).
 *
 * `body`: `text` is a deck body, its front matter already stripped by the caller, so nothing is skipped. A leading
 * byte-order mark is read as the file's own, though after front matter the engine reads it as text: a body cannot say
 * which it was (followups.d/4448-p3-body-readers-miss-bom-after-front-matter.md).
 * @param {string} text @param {{ body?: boolean }} [o]
 * @returns {Array<{ from: number, start: number, end: number, to: number }>}
 */
export function writtenSlideSpans(text, o = {}) {
  const src = String(text ?? '');
  const bodyStart = o.body ? 0 : deckBodyStart(src);
  const body = src.slice(bodyStart);
  const model = /** @type {BodyModel} */ (slideBoundaryModel(parsedBody(body, bodyStart)));
  return chunks(src, bodyStart, separatorsOf(model, body, bodyStart), 'rule').map((u) => ({
    from: u.from,
    start: u.start,
    end: u.end,
    to: u.start + src.slice(u.start, u.end).trimEnd().length,
  }));
}

/**
 * Which written slide a render's page comes from (spine §7, option D; the state machine note §6). Two renders stamp
 * differently, and `shown` says which one `stamp` came from:
 *
 * - The Studio preview keeps a hidden slide in its document (marked), so the engine stamps each top-level section
 *   `data-lattice-slide="N"` over Lente's `rendered` order, hidden ones included. This is the default.
 * - Every export (the CLI's slide list, the Studio's `buildDeckRender`) drops hidden slides BEFORE it renders, so its
 *   stamps run 1..N over Lente's `pages` view. Pass `shown: true` for one of those.
 *
 * Either way the structural auto-split adds `.k` to each page it cuts from one (lib/engine/split-gate.js,
 * lib/core/auto-split.js); `.k` is the render's own page of that slide (`run`, 0-based), which the source cannot predict.
 * Null for a stamp the deck does not have. `pieces` is the pane rule the render was made under (a panes slide the engine
 * split at its size).
 * @param {DeckDoc} doc @param {string} stamp
 * @param {{ pieces?: (unitText: string) => number, shown?: boolean }} [o]
 * @returns {(import('@laticent/lente').PageRef & { run: number }) | null}
 */
export function pageOf(doc, stamp, o = {}) {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(stamp ?? ''));
  if (!m) return null;
  const at = Number(m[1]) - 1;
  const page = o.shown ? pages(doc, { pieces: o.pieces })[at] : rendered(doc, o)[at];
  if (!page) return null;
  const ref = 'hidden' in page ? page : { slide: page.slide, part: page.part, piece: page.piece, hidden: false };
  return { ...ref, run: m[2] ? Math.max(0, Number(m[2]) - 1) : 0 };
}

/**
 * How many pages each WRITTEN slide makes, index-aligned with `doc.units` (and so with the Studio's slide list, which
 * reads `writtenSlideSpans`): its parts, with its last part split into `pieces`. A unit that renders nothing (a leading
 * chunk holding only a link definition) makes 0.
 *
 * Default: the render's own order (`rendered`), what the Studio preview renders, hidden slides included. `shown: true`:
 * Lente's `pages` view, what an export and the narration render, so a hidden slide makes 0. A page only a render makes
 * (the measured split, the structural auto-split) is not counted; a caller holding a render reads it through `pageOf`.
 *
 * No pane rule is loaded here: the caller passes `pieces`, so the lint core stays out of the Studio's startup.
 * @param {DeckDoc} doc
 * @param {{ pieces?: (unitText: string) => number, shown?: boolean }} [o]
 * @returns {number[]}
 */
export function pageRuns(doc, o = {}) {
  const runs = new Array(doc.units.length).fill(0);
  const list = o.shown ? pages(doc, { pieces: o.pieces }) : rendered(doc, { pieces: o.pieces });
  for (const p of list) runs[doc.indexOf(p.slide)] += 1;
  return runs;
}


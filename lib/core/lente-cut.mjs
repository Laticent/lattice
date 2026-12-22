/**
 * lib/core/lente-cut.mjs
 *
 * THE LATTICE HALF OF `materialize` (engineering/decisions/2026-12-11-lente-deck-state-machine.md §5.2): given a deck
 * open as a Lente Doc and the slides one lens keeps, write the source of a deck that holds those slides and nothing a
 * reader of the lens was not meant to have. Lente picks the slides and re-parses what this writes
 * (docs/src/lib/lente/materialize.ts); this file knows Lattice's Markdown. It is apart from lib/core/lente-host.mjs so
 * the Studio's outline, which opens a Doc on every keystroke, does not carry it; the CLI's `--lens` and the Lenses
 * panel's preview import `latticeCutAdapter` from here (HARD RULE #1: one cut for both).
 *
 * WHAT IT DOES, row by row of §5.2's table:
 *   · slides not in the lens go. A `carry` record in a removed slide (`<!-- @meta{class=dark, carry} -->`) still reaches
 *     the kept slides after it, so every such record between two kept slides is written, in order, at the top of the
 *     next kept slide: the engine meets the same settings in the same order, and the kept slide's own records still come
 *     after them and win. Verbatim, except that `header`, `footer` and `lens` come out of it: they never run on, so on
 *     the kept slide they would act as its own. A carry record after the last kept slide reaches nothing and goes.
 *   · a link reference definition a kept slide uses is kept, wherever it was: one from a removed slide is written at the
 *     end of the last kept slide. Definitions are read off the parser's own `env.references`, so a definition-shaped
 *     line inside a code fence is never one. "Uses" is read wide (the label in brackets anywhere in a kept slide), so a
 *     doubtful definition is kept rather than leave a link dead.
 *   · a slide the lens composes (§3.4) is written after the unit its record names, or after the last: an ordinary
 *     `columns` slide under the composed title, holding its two panes as their sources wrote them (`composedSlide`). It
 *     takes the carry records before it like a kept slide, and a definition its panes use is kept like a kept slide's.
 *   · a `<style>` block in a removed slide goes with it. Its effect on kept slides is what the #2053 check measures.
 *   · the `lenses:` block, `lens-default:` and `lens-defaults:` go, and every kept slide's `lens` field: they describe
 *     other lenses.
 *   · front matter: a key stays only if it is a deck setting (lib/core/deck-settings.js, plugin registers, and
 *     `plugin.key` settings), which is what the engine reads to render; Marp's document metadata that renders nothing
 *     (`author`, `description`, `keywords`, `url`, `image`) and any custom key go.
 *   · speaker notes and narration are NOT this file's: lib/core reads no notes kernel, so the caller strips them with the
 *     one audited strip (`stripChannelsFromSource`, lib/authoring/notes-core.js), as `--lens` does.
 *
 * Pure and fs-free.
 */

import { openDoc, rendered } from '@laticent/lente';
import { paneSplitLine } from '../authoring/pane-split.mjs';
import { boundaryParser } from './boundary-parser.mjs';
import deckSettings from './deck-settings.js';
import deckStyles from './deck-styles.js';
import frontMatterKey from './front-matter-key.js';
import { latticeDocAdapter } from './lente-host.mjs';
import { metaComment } from './meta-comment.mjs';
import { readRecord } from './meta-door.mjs';
import { readMetaField, writeMeta } from './meta-edit.mjs';
import { UNSAFE_CHARS } from './meta-internal.mjs';
import { SLIDE_ONLY_KEYS } from './meta-keys.mjs';
import { flatCopy } from './meta-memo.mjs';
import positionalGate from './positional-gate.js';
import loadPositional from './positional-load.js';
import { normalizeSourceText } from './slide-boundaries.mjs';
import { paneSource } from './slide-title.mjs';

/** Deck settings that describe other lenses, or document metadata no export reads: never in a materialized deck.
 *  `author:` stays: every export writes it to its metadata (lib/core/deck-author.js, #4148). */
const DROPPED_KEYS = new Set(['lenses', 'lens-default', 'lens-defaults', 'description', 'keywords', 'url', 'image']);
const PREFIXED = new RegExp(deckSettings.PREFIXED_KEY);
/** @type {Set<string> | null} */
let renderKeys = null;
/** Is `key` a front-matter key a materialized deck keeps? */
export function keepsFrontMatterKey(key) {
  renderKeys ??= new Set(deckSettings.withPluginRegisters(deckSettings.DECK_SETTINGS).map((r) => r.key));
  if (DROPPED_KEYS.has(key)) return false;
  return renderKeys.has(key) || PREFIXED.test(key);
}

const KEY_LINE = /^([\w$][\w$.-]*)[ \t]*:/;

/** Front matter with a lens's own layout as the deck's `size:` and `split:` (note §3.3): the cut renders at it. */
function withLayout(front, layout) {
  if (!layout) return front;
  const set = { size: layout.size, split: layout.split };
  const lines = front ? front.split('\n').filter((l) => {
    const m = KEY_LINE.exec(l);
    return !(m && set[m[1]]);
  }) : [];
  for (const k of ['size', 'split']) if (set[k]) lines.push(`${k}: ${set[k]}`);
  return lines.join('\n');
}
/**
 * The front matter's text with every top-level key the cut drops removed, with its block: a key's lines run until the
 * next line at column 0 that is not blank. A column-0 line that is not a plain key the engine reads goes too, comments
 * and quoted keys included: an allowlist keeps only what it recognizes (`"author": …` or `# board-only numbers` would
 * otherwise travel).
 * @param {string} front the text between the fences
 */
export function cutFrontMatter(front) {
  const out = [];
  let keep = true;
  for (const line of front.split('\n')) {
    if (line && !/^[ \t]/.test(line)) {
      // A comment goes, and leaves the key it sits in alone; a column-0 `- item` is a block list's item, so it follows
      // its key (`plugins:` then `- mermaid`, as lib/core/deck-plugins.mjs reads it).
      if (line.startsWith('#')) continue;
      if (!line.startsWith('-')) {
        const m = KEY_LINE.exec(line);
        keep = !!m && keepsFrontMatterKey(m[1]);
      }
    }
    if (keep) out.push(line);
  }
  return out.join('\n');
}

/** Each `<!-- … -->` in a top-level HTML block of `text`, as written. */
function topLevelComments(text) {
  const out = [];
  for (const t of boundaryParser.parse(normalizeSourceText(text), {})) {
    if (t.type !== 'html_block' || t.level) continue;
    // A scan, not a lazy regex (HARD RULE #32: `<!--([\s\S]*?)-->` is polynomial on an unclosed comment).
    const c = t.content;
    for (let at = c.indexOf('<!--'); at !== -1; ) {
      const end = c.indexOf('-->', at + 4);
      if (end === -1) break;
      out.push({ whole: c.slice(at, end + 3), inner: c.slice(at + 4, end) });
      at = c.indexOf('<!--', end + 3);
    }
  }
  return out;
}

/** Record keys a `carry` record never runs on to later slides: the slide-scope keys (`header`, `footer`, `hide`,
 *  `focusSteps`, `title`; the meta manifest's `scope: slide`, read from lib/core/meta-keys.mjs, HARD RULE #1), and the
 *  lens tag, which describes the slide it is on. On a kept slide any of them would act as that slide's own setting. */
const NOT_CARRIED = [...SLIDE_ONLY_KEYS, 'lens'];

/**
 * What a slide passes on to the slides after it: its `carry` records, in order, each verbatim, except that a record that
 * also sets a key that does not run on (`NOT_CARRIED`) is written again without it, since on the kept slide it would
 * act as that slide's own setting. A pane marker is never carried.
 */
export function carryRecords(text) {
  // Only a record holding the word `carry` runs on (lib/core/meta-door.mjs `readRecord`: no escape, case or line break
  // spells it), once the characters `readRecord` drops from a value are dropped (`UNSAFE_CHARS`: `car\u202Ery` reads as
  // `carry`; the checker on #4429). A slide without it has none, read without a parse (test/unit/core/lente-speed.test.js).
  if (!text.includes('<!--') || !text.replace(UNSAFE_CHARS, '').includes('carry')) return [];
  const out = [];
  for (const { whole, inner } of topLevelComments(text)) {
    const rec = readRecord(inner.trim());
    if (!rec?.ok || !rec.carry || Object.hasOwn(rec.d, 'pane') || Object.hasOwn(rec.d, 'panes')) continue;
    if (!NOT_CARRIED.some((k) => Object.hasOwn(rec.d, k))) {
      out.push(whole);
      continue;
    }
    const runs = Object.entries(rec.d).filter(([k]) => !NOT_CARRIED.includes(k));
    if (runs.length) out.push(metaComment(runs, { carry: true }));
  }
  return out;
}

/** The link reference definitions `text` makes, by normalized label (markdown-it's `env.references`). */
function definitionsOf(text) {
  const env = {};
  // A definition is a label then a colon, with nothing between (CommonMark §4.7), so a slide without `]:` makes none.
  if (text.includes(']:') && /^ {0,3}\[/m.test(text)) boundaryParser.parse(normalizeSourceText(text), env);
  return /** @type {Record<string, { href: string, title?: string }>} */ (env.references ?? {});
}

/** One definition written back. The href is the parser's normalized one, in angle brackets so a space survives. */
function definitionLine(label, { href, title }) {
  // The title is the parser's UNESCAPED text, so every backslash and quote is escaped again (backslash first), or a title
  // `a\" b` would close at its quote. The label is the parser's key, which keeps the source's escapes (`a\]b`), so it is
  // written as it is: escaping it again would name another label.
  const t = title ? ` "${title.replace(/[\\"]/g, '\\$&')}"` : '';
  return `[${label}]: <${href.replace(/[<>]/g, encodeURIComponent)}>${t}`;
}

/** A slide's text with its `lens` field gone, from every record that sets it. */
function withoutLensTag(text) {
  let t = text;
  for (let n = 0; n < 8 && readMetaField(t, 'lens').present; n++) {
    const next = writeMeta(t, { lens: '' });
    if (next === t) break;
    t = next;
  }
  return t;
}

/** A title as Markdown that reads exactly as written: one line, every ASCII punctuation mark escaped (CommonMark lets any
 *  be), so a composed title never opens a link, a code span, a record or an emphasis. */
const plainHeading = (/** @type {string} */ t) => String(t).replace(/[\r\n\f]+/g, ' ').trim().replace(/[!-/:-@[-`{-~]/g, '\\$&');

/**
 * A pane's source as a composed slide holds it: what it shows, and nothing that reaches past it. A `carry` record keeps
 * its settings for this slide but no longer runs on (in the source it starts after the pane's slide; here it would start
 * earlier, on kept slides). A link reference definition goes: copied earlier in the deck it would win its label over the
 * one the source uses, and the cut keeps the winning definition wherever a slide uses it.
 * @param {string} src
 */
export function paneCopy(src) {
  let out = src;
  for (const { whole, inner } of topLevelComments(src)) {
    const rec = readRecord(inner.trim());
    if (!rec?.ok || !rec.carry || Object.hasOwn(rec.d, 'pane') || Object.hasOwn(rec.d, 'panes')) continue;
    out = out.replace(whole, () => metaComment(Object.entries(rec.d)));
  }
  if (!Object.keys(definitionsOf(out)).length) return out;
  // A definition is the only block the parser maps to no token, so every non-blank line outside a token's lines is one.
  const lines = normalizeSourceText(out).split('\n');
  const covered = new Array(lines.length).fill(false);
  for (const t of boundaryParser.parse(lines.join('\n'), {})) if (t.map && !t.level) for (let l = t.map[0]; l < t.map[1]; l++) covered[l] = true;
  return lines.filter((line, l) => covered[l] || !line.trim()).join('\n');
}

/**
 * One slide a lens composes (the Lente note §3.4): an ordinary panes slide, `columns`, under the composed title, holding
 * the two panes the lens's addresses name, each as its source wrote it (marker record and body, lib/core/slide-title.mjs
 * `paneSource`). It is written into the lens's deck only, never the source.
 * @param {import('./lente-host.mjs').DeckDoc} doc
 * @param {{ title: string, pieces: readonly { unit: number, piece: number }[] }} c
 */
export function composedSlide(doc, c) {
  const panes = c.pieces.map((p) => paneCopy(paneSource(doc.unitText(p.unit), p.piece) ?? ''));
  return `<!-- @meta{columns} -->\n\n## ${plainHeading(c.title)}\n\n${panes.map((x) => x.trimEnd()).join('\n\n')}\n\n`;
}

/**
 * The Lattice cut (Lente's `DocCut`): the source of a deck holding only units `keep` of `doc`, in author order.
 * @param {import('./lente-host.mjs').DeckDoc} doc @param {readonly number[]} keep
 * @param {{ layout?: { size?: string, split?: string }, compose?: readonly { title: string, pieces: readonly { unit: number, piece: number }[], after: number | null }[] }} [o]
 *   the lens's own layout, written as the deck's `size:`/`split:`; the slides it composes (`composedSlide`)
 * @returns {string}
 */
export function cutDeck(doc, keep, o = {}) {
  const text = doc.text;
  const state = doc.state;
  const keepSet = new Set(keep);
  const prefix = text.slice(0, state.bodyStart);
  const front = state.front;
  let head = prefix;
  const layout = o.layout && (o.layout.size || o.layout.split) ? o.layout : null;
  if (front) {
    const at = prefix.indexOf(front);
    if (at >= 0) head = prefix.slice(0, at) + withLayout(cutFrontMatter(front), layout) + prefix.slice(at + front.length);
  } else if (layout) {
    head = `---\n${withLayout('', layout)}\n---\n\n${prefix}`;
  }
  const slides = [];
  // Each slide's place in the full deck (1-based), or 0 for a slide the lens composes: the cut's CSS keeps its places.
  /** @type {number[]} */
  const places = [];
  /** @type {string[]} */
  let carried = [];
  // The definition that WINS each label in the full deck: markdown-it keeps the first in document order.
  /** @type {Map<string, { def: { href: string, title?: string }, kept: boolean }>} */
  const winner = new Map();
  // A kept slide, or a composed one, takes every carry record a left-out slide before it passed on.
  const push = (/** @type {string} */ body, /** @type {number} */ place) => {
    places.push(place);
    if (carried.length) {
      const lead = body.length - body.trimStart().length;
      body = `${body.slice(0, lead)}${carried.join('\n')}\n\n${body.slice(lead)}`;
      carried = [];
    }
    slides.push(body);
  };
  const composed = o.compose ?? [];
  const pushComposed = (/** @type {number | null} */ after) => {
    for (const c of composed) {
      if (c.after !== after) continue;
      // The document's last slide ends without a blank line; a `---` right under a line of text would read as that
      // text's underline (a setext heading), not a slide break. Only a composed slide can follow it, so only it pads.
      const prev = slides.length - 1;
      if (prev >= 0 && !/\n[ \t]*\n$/.test(slides[prev])) slides[prev] = `${slides[prev].trimEnd()}\n\n`;
      push(composedSlide(doc, c), 0);
    }
  };
  for (let i = 0; i < doc.units.length; i++) {
    const unit = doc.unitText(i);
    for (const [label, def] of Object.entries(definitionsOf(unit))) if (!winner.has(label)) winner.set(label, { def, kept: keepSet.has(i) });
    if (!keepSet.has(i)) carried.push(...carryRecords(unit));
    else push(withoutLensTag(unit), i + 1);
    pushComposed(i);
  }
  pushComposed(null);
  if (slides.length) slides[0] = withLeftOutDefinitions(slides, winner);
  return withFullDeckPlaces(head + slides.join('---\n\n'), places, doc);
}

/**
 * The cut with every rule that picks a slide by its place (`section:nth-of-type(4)`) rewritten to the places its slides
 * take in the cut: a slide keeps the look its place in the full deck gave it (the plan on #4461, S2). A place is a page
 * as the engine counts it: hidden slides, and a heading split's and a pane split's pages, included (Lente's `rendered`,
 * with the pane rule the CLI's page check uses). The full deck's page 4, the lens's second, takes `section:is(:nth-of-type(2))`; a rule whose
 * pages the lens leaves out takes `section:not(*)`, which picks none. The engine then stamps the cut's places
 * (lib/engine/positional.js).
 *
 * Left as it is: a cut that keeps every slide in place, a deck with no such rule, a build that has not loaded the
 * rewrite, and a cut where the lens's own size or split pages a kept slide differently from the full deck (which page
 * would a rule on its second page mean?). A rule the rewrite refuses is left as written too. Whatever is left as
 * written, the #2053 check compares what it does.
 * @param {string} cut @param {readonly number[]} places each cut slide's full-deck slide (1-based), 0 when composed
 * @param {import('./lente-host.mjs').DeckDoc} doc the full deck
 */
function withFullDeckPlaces(cut, places, doc) {
  if (places.length === doc.units.length && places.every((p, k) => p === k + 1)) return cut;
  const kernel = positionalGate.wantsPositional(cut) && loadPositional();
  if (!kernel) return cut;
  const full = pagesBySlide(doc);
  const lens = pagesBySlide(openDoc(latticeCutAdapter, cut));
  if (!full || !lens || lens.length !== places.length) return cut;
  const total = full.flat().length;
  /** @type {Array<[number, number]>} each cut page's full-deck page (0 when composed), with the cut page's number */
  const pairs = [];
  for (let k = 0; k < places.length; k++) {
    const from = places[k] ? full[places[k] - 1] : [];
    if (places[k] && from.length !== lens[k].length) return cut;
    for (let j = 0; j < lens[k].length; j++) pairs.push([places[k] ? from[j] : 0, lens[k][j]]);
  }
  const replace = (/** @type {[boolean, number, number]} */ pred) => {
    const qs = pairs.filter(([p]) => p && kernel.matches(pred, p, total)).map(([, q]) => `:nth-of-type(${q})`);
    return qs.length ? `:is(${qs.join(',')})` : ':not(*)';
  };
  return deckStyles.rewriteDeckStyles(cut, () => (css) => kernel.rewritePositional(css, { replace }).css);
}

/** Each slide's page numbers in `doc`, in order, as the engine numbers its sections: hidden slides count (Lente's
 *  `rendered`, not `pages`, which leaves them out). Null when a page names a slide `doc` does not hold: no page is
 *  booked to another slide, and the caller leaves the cut as written. */
function pagesBySlide(doc) {
  const text = doc.text;
  const index = new Map(doc.units.map((u, i) => [u.id, i]));
  /** @type {number[][]} */
  const out = doc.units.map(() => []);
  const list = rendered(doc, { pieces: (u) => (paneSplitLine(u, text) >= 0 ? 2 : 1) });
  for (let n = 0; n < list.length; n++) {
    const at = index.get(list[n].slide);
    if (at === undefined) return null;
    out[at].push(n + 1);
  }
  return out;
}

/**
 * The first kept slide with each winning definition from a left-out slide that a kept slide uses written at its top, so
 * it still wins over any later definition of the same label a kept slide makes; definitions render nothing. Only a
 * definition from a left-out slide can be missing, so with none there is nothing to look for.
 * @param {string[]} slides @param {Map<string, { def: { href: string, title?: string }, kept: boolean }>} winner
 */
function withLeftOutDefinitions(slides, winner) {
  if (![...winner.values()].some((w) => !w.kept)) return slides[0];
  const haystack = slides.join('\n').toUpperCase().replace(/\s+/g, ' ');
  const used = [...winner].filter(([label, w]) => !w.kept && haystack.includes(`[${label}]`));
  if (!used.length) return slides[0];
  const lead = slides[0].length - slides[0].trimStart().length;
  return `${slides[0].slice(0, lead)}${used.map(([l, w]) => definitionLine(l, w.def)).join('\n')}\n\n${slides[0].slice(lead)}`;
}

// ── Approval v2's inputs (note §4.1) ────────────────────────────────────────────────────────────────────────────────

/** Each `<style>…</style>` block of `text`, in order: every one reaches every slide, wherever it is written. A scan
 *  (HARD RULE #32): no regex backtracks on an unclosed tag. */
export function styleBlocks(text) {
  const out = [];
  const low = text.toLowerCase();
  for (let at = low.indexOf('<style'); at !== -1; ) {
    const end = low.indexOf('</style>', at);
    if (end === -1) break;
    out.push(text.slice(at, end + 8));
    at = low.indexOf('<style', end + 8);
  }
  return out;
}

/** What one slide passes on, read from its text alone: its carry records as one block (or '') and each definition it
 *  makes, `[label, line]`. Remembered on the slide's memo (Lente's `UnitReader`) when there is one, as flat copies, so a
 *  keystroke re-reads one slide and no memo keeps a revision's deck text alive. */
function passedOn(j, unitText, units) {
  const memo = units?.memo(j);
  const hit = memo?.get('cut:passed');
  if (hit) return hit;
  const text = unitText(j);
  const records = carryRecords(text);
  const out = {
    carry: records.length ? flatCopy(`${records.join('\n')}\n`) : '',
    defs: Object.entries(definitionsOf(text)).map(([label, def]) => [flatCopy(label), flatCopy(definitionLine(label, def))]),
  };
  memo?.set('cut:passed', out);
  return out;
}

/** One approval's view of the deck, built once per `unitText` reader (one `approvalHashV2` call hands every member the
 *  same reader): each slide's carry records as a running prefix, and the definition that wins each label. So hashing a
 *  lens reads every slide once, not once per member (it was O(n²): about 1.3 s for a 120-slide lens, the checker). */
const INPUT_TABLES = new WeakMap();
function inputTables(unitText, count, units) {
  let t = INPUT_TABLES.get(unitText);
  if (t && t.count === count) return t;
  t = units ? /** @type {any} */ (units.revision().get('cut:tables')) : undefined;
  if (!t || t.count !== count) {
    // After a key inside slides, the tables stand unless a slide the key re-read now passes on something else.
    const lin = units?.previous();
    const was = /** @type {any} */ (lin?.memo.get('cut:tables'));
    const same = (/** @type {{ carry: string, defs: string[][] }} */ a, /** @type {{ carry: string, defs: string[][] }} */ b) =>
      a.carry === b.carry && a.defs.length === b.defs.length && a.defs.every((d, k) => d[0] === b.defs[k][0] && d[1] === b.defs[k][1]);
    if (was && was.count === count && lin && lin.edited.every((j) => same(was.passed[j], passedOn(j, unitText, units)))) t = was;
    else {
      const carriedBefore = new Array(count);
      const passed = new Array(count);
      const winner = new Map();
      let run = '';
      for (let j = 0; j < count; j++) {
        carriedBefore[j] = run;
        const p = passedOn(j, unitText, units);
        passed[j] = p;
        run += p.carry;
        for (const [label, line] of p.defs) if (!winner.has(label)) winner.set(label, { line, unit: j });
      }
      t = { count, carriedBefore, winner, carriedAll: run, passed };
    }
    units?.revision().set('cut:tables', t);
  }
  INPUT_TABLES.set(unitText, t);
  return t;
}

/**
 * What earlier slides pass into slide `i`, as text an approval hashes (Lente's `rules.inputs`): every `carry` record
 * before it, in order (what runs on, as the cut writes it), and, for each label it uses, the definition that wins it
 * when another slide makes it. So a slide outside the lens that carries a setting, or redefines a link a member uses,
 * drifts the lens; a plain slide does not. `composed`: the text of a slide a lens composes at position `i` (before unit
 * `i`, or after the last when `i` is `count`), which takes what a kept slide there would.
 * @param {number} i @param {(j: number) => string} unitText @param {number} count how many slides the deck has
 * @param {string} [composed] @param {import('@laticent/lente').UnitReader} [units] the Doc's per-slide memos
 */
function slideInputs(i, unitText, count, composed, units) {
  const tables = inputTables(unitText, count, units);
  const { carriedBefore, winner, carriedAll } = tables;
  // A slide's inputs follow from the tables, its place and its own text: remembered on its memo while all three hold.
  const memo = composed == null ? units?.memo(i) : undefined;
  const hit = /** @type {any} */ (memo?.get('cut:in'));
  if (hit && hit.tables === tables && hit.i === i) return hit.value;
  const defs = [];
  const own = composed ?? unitText(i);
  if (winner.size && own.includes('[')) {
    const haystack = own.toUpperCase().replace(/\s+/g, ' ');
    // A composed slide holds no definition of its own (`paneCopy`): every one it uses comes from a slide.
    for (const [label, w] of winner) if ((composed != null || w.unit !== i) && haystack.includes(`[${label}]`)) defs.push(w.line);
  }
  const value = JSON.stringify([i < count ? carriedBefore[i] : carriedAll, defs]);
  memo?.set('cut:in', { tables, i, value });
  return value;
}

const STYLE_OPEN = /<style/i;

/** Whether any slide, or the text between them, holds `<style` (any case), each slide's answer remembered on its memo. */
function mayHoldStyle(units) {
  const rev = units.revision();
  let any = /** @type {boolean | undefined} */ (rev.get('cut:style'));
  if (any !== undefined) return any;
  const slide = (/** @type {number} */ j) => {
    const memo = units.memo(j);
    let has = memo.get('cut:style');
    if (has === undefined) {
      has = STYLE_OPEN.test(units.text(j));
      memo.set('cut:style', has);
    }
    return has;
  };
  // After a key inside slides, nothing outside them changed: the answer stands unless a slide the key re-read has one.
  const lin = units.previous();
  const was = lin?.memo.get('cut:style');
  if (lin && was === false) any = lin.edited.some(slide);
  else {
    any = STYLE_OPEN.test(units.outside());
    for (let j = 0; !any && j < units.count; j++) any = slide(j);
  }
  rev.set('cut:style', any);
  return any;
}

/** The Lattice adapter with its cut and approval v2's rules: what `materialize` and `approvalHashV2`
 *  (`@laticent/lente`) need. The CLI's `--lens` and the Studio's Lenses panel and Present both use it (HARD RULE #1). */
export const latticeCutAdapter = Object.freeze({
  ...latticeDocAdapter,
  rules: Object.freeze({
    ...latticeDocAdapter.rules,
    inputs: slideInputs,
    // The deck's settings and every `<style>` block: a style added anywhere reaches the lens's slides. With the Doc's
    // per-slide memos, a deck where no slide and nothing between them holds `<style` has none, read without a pass over
    // the whole text; any `<style` anywhere takes the full scan, so the answer is the same either way.
    context: (/** @type {string} */ settings, /** @type {string} */ text, /** @type {import('@laticent/lente').UnitReader | undefined} */ units) =>
      JSON.stringify([settings, units && !mayHoldStyle(units) ? [] : styleBlocks(text)]),
    // After a key inside slides: when the tables are the last revision's (no slide the key re-read passes on anything
    // new), every other slide's inputs, a function of the tables, its place and its own text, are the same.
    inputsStable: (/** @type {import('@laticent/lente').UnitReader} */ units) => {
      const lin = units.previous();
      return !!lin && lin.memo.get('cut:tables') === inputTables(units.text, units.count, units);
    },
    // The deck's own size and split, which a lens with no `layout` resolves to (the engine's defaults when unset).
    layout: (/** @type {string} */ front) => ({ size: frontMatterKey.topLevelFrontMatterValue(front, 'size') || 'default', split: frontMatterKey.topLevelFrontMatterValue(front, 'split') || 'headings' }),
  }),
  cut: Object.freeze({ cut: cutDeck }),
});

/**
 * What a reader of a lens will get, for the author to look at BEFORE approving it (the state machine note §4.3): the cut
 * of `text` to the units `keep`, with no eligibility check, because approval is what this preview leads to. The
 * Studio's Lenses panel previews this, so the deck the author approves is the deck `--lens` ships. Null when `text`
 * does not cut into `units` slides (the caller's slide list and this cut disagree), so the caller keeps its own view.
 * @param {string} text the deck @param {readonly number[]} keep @param {number} units how many slides the caller sees
 */
export function lensPreviewDeck(text, keep, units) {
  const doc = openDoc(latticeCutAdapter, text);
  if (doc.units.length !== units || keep.some((i) => i < 0 || i >= units)) return null;
  return cutDeck(doc, keep);
}

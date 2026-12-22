// THE LENTE GROUP of `npm run bench` (engineering/decisions/2026-12-11-lente-deck-state-machine.md §7; HARD RULE #19).
//
// One keystroke through the deck's Lente Doc, as the Studio pays it: `doc.type(text, span)` (the deck model updated over
// the edited slide, the slide records, Lente's id passes), the change record read whole (`change.lenses`,
// `change.sections`), and the Fuoco outline the deck outliner builds from the Doc (a `partBase` prefix sum over the
// units, docs/src/lib/deck-outline/deck-outline.ts `view`). The deck is the gallery baseline deck tiled to size, a third
// of its slides tagged into a lens through Lattice's carrier, with an approved `brief` lens in the front matter: §7's
// workload (Appendix A), now on the Doc.
//
// THE GATE (§7): `type()` per key, p95, at most 2 ms at 100 slides and 4.5 ms at 1,000, set above today's outline at its
// worst observed run, so it fails on a regression and never on noise (HARD RULES #32, #34). One run is 1,000 keys
// (500 at the deck's middle, 500 at its first slide, after 40 to warm); its p95 is the worse of the two positions. The
// gate reads the MEDIAN of five runs' p95. The work count beside the time, deck models parsed from nothing per key, is
// deterministic: it must stay 0 (spine slice 1).
//
// THE APPLY GATE (§7, slice 2): `applyOps` through the Lattice writer (docs/src/lib/lente-write.mjs `applyDeck`), one op
// per call, timed whole: the plan, the writer, the re-cut, the result check, the change record read whole and the
// receipts. At most 2 ms at 100 slides and 8 ms at 1,000, p95, the median of five runs of 200 ops (after 40 to warm): a
// cycle of a move from the middle to the front, a move back, a replace, a copy and a delete, so the long moves are in
// the p95. Measured 0.41 and 5.15 ms here on 2026-12-12.
//
// THE LENS GATES (§7, the four rows the Lente plan's PR 5 adds): `eligible(lens)` after a key, `lens(id)` after a key,
// `pages(lens)` and `materialize(id)`, at 100 and 1,000 slides, gated at §7's numbers. As built (§8.1), `eligible` is
// `docLensEligibility`, `lens(id)` the reader path `lensKeep` (eligibility, then hidden units out; it fails closed),
// `pages` the free `pages(doc, { lens })` and `materialize` the free `materialize(doc, id)`, render excluded. They run on
// the deck as every reader gate opens it, the cut adapter (lib/core/lente-cut.mjs `latticeCutAdapter`: approval v2's
// `inputs` and `context`), with `brief` APPROVED under v2, so each row times the success path a reader takes. "After a
// key": each sample follows one `type()` (untimed), alternating a key in the middle non-member slide (the lens stays
// current) with a key typed into the first slide, a member, and removed on the next (so every other revision is the
// approved one and the rest have drifted). Each key lands at the end of its slide's last line of text, in the slide's
// own words: a key in a record that flips a slide in or out of the lens is rarer, and re-reads the lens (§7).
// `eligible` and `lens(id)` each get their own keys, so neither reads a revision the other already read. `materialize`
// opens the Doc untimed and times the call (`materializeRun`). Each gate reads the median of five runs' p95, except
// `materialize`, which reads the median of five runs' medians (the owner's answer on #4429).
//
// On 2026-12-21, before the speed work these rows were 3 to 70 times over (`eligible` 72 ms at 1,000 slides, the
// approval's per-slide tables rebuilt on every call); after it, every row is inside its gate (the PR's Performance
// section). The speed is approval v2's own (docs/src/lib/lente/approve.ts, FAST), and changes no byte of any hash.
//
// TWO ROWS ARE REPORTED, NOT GATED. §7's 8,000-unclosed-`<div>` row (target ≤ 3 ms): its cost is the deck model
// re-reading one 8,000-block slide per key, Segno's work, and it measured 2.4 to 4.0 ms here, so a gate at 3 ms would
// fail on noise (HARD RULE #32); the owner's gate for this slice is the two `type()` rows. And a STRUCTURAL key (a
// separator typed and removed, alternately, at the deck's middle), which takes the adapter's rebuild path: the cost a
// split or merge pays, recorded so a regression there is visible.
//
// THE SECTION AND PANE OP ROWS (§2.3; the plan's PR 6): `apply()` per new op, gated as §7's `apply()` one op, 2 ms at 100
// slides and 8 ms at 1,000, p95, the median of five runs of 200 ops after 40 to warm, each op timed whole as the slide
// rows are. Each row cycles so the deck keeps its shape: the middle section moved to the first section place and back;
// a copy of it, then a delete of that copy (the two timed apart, as two rows); a two-pane slide inserted at the middle
// (untimed) swapped again and again; and its second pane replaced with one of three bodies in turn.
//
// The three SECTION rows are REPORTED, not gated: they run past §7's "one region re-read", and why is not known yet
// (followups.d/4436-p2-section-op-cost.md). It is not carried settings (the gallery has no `carry` record), not the
// deck's repeats (distinct slides are as slow), and not the re-cut (two local edits, measured); a profile puts the time in
// the adapter's settings re-read (lib/core/lente-host.mjs `settingsFrom`, `modelSettings`) and the record memo. Five runs
// here on 2026-12-21: `section.move` 1.1 to 3.6 ms at 100 slides and 24 to 31 at 1,000 (moving toward the end is about
// three times moving toward the front); `section.copy` 0.8 to 3.5 and 4.7 to 6.1. The row's `section.delete` read at most
// 0.5 and 4.8 ms, but it deletes a fresh copy; the checker deleted a deck's FIRST section in 6.2 to 18.3 ms at about 1,000
// slides, so a gate on the easy case would pass while the hard one fails. The two pane rows are gated: at most 0.7 and
// 4.5 ms across the five runs.
//
//   node test/benchmark/lente-bench.mjs            # the group alone, with its verdict (exit 1 over budget)
//   node test/benchmark/lente-bench.mjs --json     # the same, plus a LENTE-TIER result line; the caller gives the verdict
//   npm run bench / bench:check                    # the group in its own process, its verdict read by the bench
//
// ITS OWN PROCESS. The gates were set from this group run alone, and inside the bench's long-lived process, after twenty
// other tiers, its rows read 20 to 60% higher (the cold row 3.6 to 5.0 ms against 3.0 alone, 2026-12-20): the earlier
// tiers' heap and compiled code, not the code these rows time. So `npm run bench` runs it in a fresh process, as it runs
// the slide-facts timer, and reads the result from the `LENTE-TIER` line (`--json`).

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** §7's gates, in ms. */
export const LENTE_BUDGETS = Object.freeze({
  'lente · type() · 100 slides': 2,
  'lente · type() · 1,000 slides': 4.5,
  'lente · apply() one op · 100 slides': 2,
  'lente · apply() one op · 1,000 slides': 8,
  // The section and pane ops (§2.3), each held to §7's `apply()` one-op gate.
  'lente · apply() pane.swap · 100 slides': 2,
  'lente · apply() pane.swap · 1,000 slides': 8,
  'lente · apply() pane.replace · 100 slides': 2,
  'lente · apply() pane.replace · 1,000 slides': 8,
  // The lens rows (§7; the Lente plan's PR 5, the owner's answer on #4429, 2026-12-21: "Fix it now"): gated at §7's
  // targets, which are its gates.
  'lente · eligible(lens) after a key · 100 slides': 0.2,
  'lente · eligible(lens) after a key · 1,000 slides': 1,
  'lente · lens(id) after a key · 100 slides': 0.2,
  'lente · lens(id) after a key · 1,000 slides': 0.5,
  'lente · pages(lens) · 100 slides': 0.2,
  'lente · pages(lens) · 1,000 slides': 1,
  // The deck facts gates (engineering/decisions/2026-12-12-lente-deck-facts.md §6): all facts cold at the median, the rest
  // at p95, each the median of five runs.
  'facts · all cold (p50) · 100 slides': 5,
  'facts · all cold (p50) · 1,000 slides': 40,
  'facts · one slide recomputed · 100 slides': 0.2,
  'facts · one slide recomputed · 1,000 slides': 0.2,
  'facts · a fold · 100 slides': 0.1,
  'facts · a fold · 1,000 slides': 0.2,
  'facts · watch dispatch, 20 watchers · 100 slides': 0.1,
  'facts · watch dispatch, 20 watchers · 1,000 slides': 0.2,
  // The owner's answer on #4141 (2026-12-14, through the command center): the keystroke keeps its own §7 gate (the
  // `lente · type()` rows), and the facts' share of a watched key gets its own, 0.6 ms.
  'facts · a watched key, the facts share · 100 slides': 0.6,
  'facts · a watched key, the facts share · 1,000 slides': 0.6,
  'facts · cssModules on request (p50) · 100 slides': 15,
  'facts · cssModules on request (p50) · 1,000 slides': 120,
  // The owner's answer on #4429 (2026-12-21, through the command center, event 54d88b5b): `materialize` keeps §7's
  // numbers, read at the median. At the p95 its 1.6 ms median at 100 slides rode on collector pauses that put the p95 at
  // 4.6 to 5.5 ms, around the gate; the deck facts note reads its cold rows the same way.
  'lente · materialize(id) (p50) · 100 slides': 5,
  'lente · materialize(id) (p50) · 1,000 slides': 30,
});

const RUNS = 5;
const KEYS = 500; // per position, per run
const WARM = 40;

const pct = (a, p) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};

async function load() {
  try {
    const [host, sb, segno, write] = await Promise.all([import('../../lib/core/lente-host.mjs'), import('../../lib/core/slide-boundaries.mjs'), import('@laticent/segno-languages/markdown'), import('../../docs/src/lib/lente-write.mjs')]);
    return { openDeck: host.openDeck, sb, stats: segno.deckModelStats, applyDeck: write.applyDeck };
  } catch (e) {
    return { error: e };
  }
}

/** The gallery tiled to `n` slides, every third tagged into `brief`, with `brief` approved in the front matter. */
function tiled(sb, src, n) {
  const fm = sb.frontMatterBlockOf(src);
  const chunks = sb
    .splitSlideChunks(src.slice(fm.length))
    .chunks.map((c) => c.trim())
    .filter(Boolean);
  const slides = Array.from({ length: n }, (_, i) => (i % 3 === 0 ? '<!-- @meta{lens=brief} -->\n' : '') + chunks[i % chunks.length]);
  const lenses = 'lenses:\n  brief: { label: Brief, base: none, approved: "sha256:0000" }\n';
  const front = fm ? fm.replace(/^(﻿?---\r?\n)/, `$1${lenses}`) : `---\n${lenses}---\n\n`;
  return `${front}${slides.join('\n\n---\n\n')}\n`;
}

/** One run: `KEYS` keystrokes at the middle and `KEYS` at the first slide, each timed whole. */
function run(openDeck, stats, text0) {
  let doc = openDeck(text0);
  const mid = [];
  const top = [];
  let deckParses = 0;
  const key = (at, ch, out) => {
    const text = doc.text.slice(0, at) + ch + doc.text.slice(at);
    const before = stats.fullDecks ?? 0;
    const t = performance.now();
    const { doc: next, change } = doc.type(text, { from: at, toA: at, toB: at + 1 });
    void change.lenses;
    void change.sections;
    const units = next.units;
    const base = new Array(units.length + 1);
    let n = 0;
    for (let i = 0; i < units.length; i++) {
      base[i] = n;
      n += units[i].parts.length;
    }
    base[units.length] = n;
    const ms = performance.now() - t;
    if (out) out.push(ms);
    if (out) deckParses += (stats.fullDecks ?? 0) - before;
    doc = next;
  };
  const midAt = () => doc.text.indexOf('\n', doc.text.length >> 1);
  const topAt = () => doc.text.indexOf('\n', doc.units[0].start + 1);
  for (let k = 0; k < WARM; k++) key(midAt(), 'x', null);
  for (let k = 0; k < KEYS; k++) key(midAt(), 'x', mid);
  for (let k = 0; k < KEYS; k++) key(topAt(), 'y', top);
  return { mid: pct(mid, 0.95), top: pct(top, 0.95), deckParses: deckParses / (2 * KEYS) };
}

/** One run of structural keys: a separator typed at the deck's middle, then removed, `KEYS` times each. */
function structural(openDeck, text0) {
  let doc = openDeck(text0);
  const out = [];
  const SEP = '\n\n---\n\n';
  for (let k = 0; k < WARM + 2 * KEYS; k++) {
    const t0 = doc.text;
    const at = k % 2 === 0 ? t0.indexOf('\n', t0.length >> 1) : t0.lastIndexOf(SEP, t0.length >> 1);
    if (at < 0) break;
    const text = k % 2 === 0 ? t0.slice(0, at) + SEP + t0.slice(at) : t0.slice(0, at) + t0.slice(at + SEP.length);
    const span = k % 2 === 0 ? { from: at, toA: at, toB: at + SEP.length } : { from: at, toA: at + SEP.length, toB: at };
    const t = performance.now();
    const r = doc.type(text, span);
    void r.change.lenses;
    if (k >= WARM) out.push(performance.now() - t);
    doc = r.doc;
  }
  return pct(out, 0.95);
}

const OPS = 200; // per run, after the warm-up

/** One run of `applyDeck`, one op each, timed whole (plan, write, re-cut, check, change record, receipts): a cycle of
 *  a move to the front, a move back, a replace, a copy and a delete of the copy, at the deck's middle. */
function applyRun(openDeck, applyDeck, text0) {
  let doc = openDeck(text0);
  const out = [];
  for (let k = 0; k < WARM + OPS; k++) {
    const mid = doc.units[doc.units.length >> 1].id;
    const step = k % 5;
    let op;
    if (step === 0) op = { kind: 'slide.move', target: { slide: mid }, after: null };
    else if (step === 1) op = { kind: 'slide.move', target: { slide: doc.units[0].id }, after: { slide: doc.units[doc.units.length >> 1].id } };
    else if (step === 2) op = { kind: 'slide.replace', target: { slide: mid }, body: `## Replaced ${k}\n\nA line.` };
    else if (step === 3) op = { kind: 'slide.copy', target: { slide: mid } };
    else op = { kind: 'slide.delete', target: { slide: doc.units[(doc.units.length >> 1) + 1].id } };
    const t = performance.now();
    const r = applyDeck(doc, [op]);
    if (r.ok) void r.change.lenses;
    const ms = performance.now() - t;
    if (!r.ok) throw new Error(`bench op ${op.kind} refused: ${r.reason}`);
    if (k >= WARM) out.push(ms);
    doc = r.doc;
  }
  return pct(out, 0.95);
}

const PANES = '<!-- @meta{columns} -->\n\n## Two panes\n\n<!-- @meta{pane=list} -->\n### Left\n- one\n- two\n\n<!-- @meta{pane=list} -->\n### Right\n- three\n';

/** One run of the section and pane ops (see THE SECTION AND PANE OP ROWS): each op's p95, by kind. */
function opRuns(openDeck, applyDeck, text0) {
  const timed = (doc, ops, out) => {
    const t = performance.now();
    const r = applyDeck(doc, ops);
    if (r.ok) void r.change.lenses;
    const ms = performance.now() - t;
    if (!r.ok) throw new Error(`bench op ${ops[0].kind} refused: ${r.reason}`);
    if (out) out.push(ms);
    return r;
  };
  const out = { 'section.move': [], 'section.copy': [], 'section.delete': [], 'pane.swap': [], 'pane.replace': [] };
  // Sections: the middle one, moved to the first section place and back after the one before it.
  let doc = openDeck(text0);
  const openers = doc.units.filter((u) => u.opens).map((u) => u.id);
  if (openers.length < 3) throw new Error('bench deck: fewer than three sections');
  const mid = openers[openers.length >> 1];
  const before = openers[(openers.length >> 1) - 1];
  for (let k = 0; k < WARM + OPS; k++) {
    const keep = k >= WARM;
    doc = timed(doc, [{ kind: 'section.move', target: { section: mid }, after: k % 2 ? { section: before } : null }], keep ? out['section.move'] : null).doc;
    const c = timed(doc, [{ kind: 'section.copy', target: { section: mid } }], keep ? out['section.copy'] : null);
    doc = timed(c.doc, [{ kind: 'section.delete', target: { section: c.receipts[0].made.slide } }], keep ? out['section.delete'] : null).doc;
  }
  // Panes: a two-pane slide at the middle of the deck.
  doc = openDeck(text0);
  const ins = applyDeck(doc, [{ kind: 'slide.insert', after: { slide: doc.units[doc.units.length >> 1].id }, body: PANES }]);
  doc = ins.doc;
  const pane = ins.receipts[0].made.slide;
  for (let k = 0; k < WARM + OPS; k++) {
    const keep = k >= WARM;
    doc = timed(doc, [{ kind: 'pane.swap', target: { slide: pane } }], keep ? out['pane.swap'] : null).doc;
    doc = timed(doc, [{ kind: 'pane.replace', target: { slide: pane }, pane: 1, body: `<!-- @meta{pane=list} -->\n### Next\n- item ${k % 3}` }], keep ? out['pane.replace'] : null).doc;
  }
  return Object.fromEntries(Object.entries(out).map(([kind, xs]) => [kind, pct(xs, 0.95)]));
}

const LENS_KEYS = 500; // per position, per run: 1,000 samples after the warm-up, as §7's gates read

/** `text` with lens `brief` approved under v2 over the deck as `adapter` reads it. */
function approved(L, adapter, text) {
  const hash = L.approvalHashV2(L.openDoc(adapter, text), 'brief');
  const out = text.replace('approved: "sha256:0000"', `approved: "${hash}"`);
  if (L.docLensEligibility(L.openDoc(adapter, out), 'brief').status !== 'ok') throw new Error('bench deck: brief does not read eligible');
  return out;
}

/** Where a key lands in unit `i`'s own words: the end of its last line that holds text. Not its first line, which on these
 *  slides is a record (`<!-- @meta{lens=brief} -->`): a key there breaks the record and flips the slide out of the lens. */
function bodyEnd(doc, i) {
  const u = doc.units[i];
  let at = u.end;
  while (at > u.start && /\s/.test(doc.text[at - 1])) at--;
  return at;
}

/** One run of `measure(doc)` after each of `LENS_KEYS` keys at each position (see THE LENS ROWS): its p95. */
function lensRun(L, adapter, text0, measure) {
  let doc = L.openDoc(adapter, text0);
  const members = new Set(L.lensMembers(doc, 'brief'));
  let mid = doc.units.length >> 1;
  while (members.has(mid)) mid++;
  if (!members.has(0)) throw new Error('bench deck: the first slide is not a brief member');
  const out = [];
  let typed = false; // the first slide holds the extra character
  const count = doc.units.length;
  for (let k = 0; k < WARM + 2 * LENS_KEYS; k++) {
    let span;
    let text;
    if (k % 2 === 0) {
      const at = bodyEnd(doc, mid);
      text = `${doc.text.slice(0, at)}x${doc.text.slice(at)}`;
      span = { from: at, toA: at, toB: at + 1 };
    } else {
      const at = bodyEnd(doc, 0);
      text = typed ? doc.text.slice(0, at - 1) + doc.text.slice(at) : `${doc.text.slice(0, at)}y${doc.text.slice(at)}`;
      span = typed ? { from: at - 1, toA: at, toB: at - 1 } : { from: at, toA: at, toB: at + 1 };
      typed = !typed;
    }
    doc = doc.type(text, span).doc;
    if (doc.units.length !== count) throw new Error('bench deck: a key changed the slide count, so the rows would time a different deck');
    const t = performance.now();
    measure(doc);
    if (k >= WARM) out.push(performance.now() - t);
  }
  return pct(out, 0.95);
}

/** One run of `materialize`: the Doc opened untimed, the call timed; its median over 30 samples after 2 to warm (the
 *  owner's answer on #4429: this row reads the typical call, not its slowest). */
function materializeRun(L, adapter, text) {
  const out = [];
  for (let k = 0; k < 32; k++) {
    const doc = L.openDoc(adapter, text);
    const t = performance.now();
    const r = L.materialize(doc, 'brief');
    const ms = performance.now() - t;
    if (!r.ok) throw new Error(`bench materialize refused: ${r.reason}`);
    if (k >= 2) out.push(ms);
  }
  return pct(out, 0.5);
}

/** One gated row: `RUNS` runs of `sample(run)`, gated at the median against its `LENTE_BUDGETS` entry. */
function gatedRow(dataset, slides, sample) {
  const runs = [];
  for (let r = 0; r < RUNS; r++) runs.push(sample(r));
  const p95 = pct(runs, 0.5);
  const budget = LENTE_BUDGETS[dataset];
  return { dataset, slides, work: { deckParsesPerKey: null }, p95, mid: p95, top: p95, runs, budget, verdict: p95 <= budget ? 'within' : 'OVER' };
}

/** THE LENS ROWS. Loaded here, after the keystroke and apply rows, so those time the startup path without the cut. */
async function lensTier(decks) {
  const [L, cut] = await Promise.all([import('@laticent/lente'), import('../../lib/core/lente-cut.mjs')]);
  const adapter = cut.latticeCutAdapter;
  const rows = [
    ['eligible(lens) after a key', (text) => lensRun(L, adapter, text, (d) => L.docLensEligibility(d, 'brief'))],
    ['lens(id) after a key', (text) => lensRun(L, adapter, text, (d) => L.lensKeep(d, 'brief'))],
    ['pages(lens)', (text) => lensRun(L, adapter, text, (d) => L.pages(d, { lens: 'brief' }))],
    ['materialize(id) (p50)', (text) => materializeRun(L, adapter, text)],
  ];
  const summary = [];
  for (const [i, n] of [[0, 100], [1, 1000]]) {
    const text = approved(L, adapter, decks[i][1]);
    const slides = L.openDoc(adapter, text).units.length;
    for (const [row, fn] of rows) {
      summary.push(gatedRow(`lente · ${row} · ${n === 100 ? '100' : '1,000'} slides`, slides, () => fn(text)));
    }
  }
  return summary;
}

/** The style index a host serves (tools/style-needs-lattice.js), built once. */
let builtIndex = null;
function styleIndex() {
  builtIndex ??= createRequire(import.meta.url)('../../tools/style-needs-lattice.js').buildLatticeIndex({ verified: false }).index;
  return builtIndex;
}

/** A one-character edit at the middle slide of `doc`: the next Doc and its change. */
function nudge(doc, k) {
  const u = doc.units[Math.floor(doc.units.length / 2)];
  const at = u.end - 1;
  return doc.type(`${doc.text.slice(0, at)}${k % 2 ? 'y' : 'x'}${doc.text.slice(at)}`, { from: at, toA: at, toB: at + 1 });
}

/** The facts rows: [name, one run's samples (run index → ms[]), the percentile gated]. Each run warms, then samples. */
function factsRows(facts, openDeck, text) {
  const N = 200;
  // Every slide's facts, as the host API reads them (`recordsFor`: the folds, `slide()`, the watchers), not the Doc's raw
  // hook, which also fingerprints each slide for its own cache. A cold read needs slide texts no earlier read cached,
  // so each sample retitles every slide; identical slides still share one entry, as the note's bench counted them.
  // Fifteen samples a run after two to warm: the median of five read one GC pause as the row's cost (followup 4351-p1).
  const cold = (r) => {
    const out = [];
    for (let k = 0; k < 17; k++) {
      const doc = openDeck(text.replace(/^(#{1,2} .*)$/gm, `$1 c${r}k${k}`));
      const t = performance.now();
      facts.recordsFor(doc);
      out.push(performance.now() - t);
    }
    return out.slice(2);
  };
  const keyed = (measure) => (_r) => {
    let doc = openDeck(text);
    doc.facts();
    const out = [];
    for (let k = 0; k < N + 20; k++) {
      const { doc: next, change } = nudge(doc, k);
      const ms = measure(doc, next, change);
      if (k >= 20) out.push(ms);
      doc = next;
    }
    return out;
  };
  const time = (fn) => {
    const t = performance.now();
    fn();
    return performance.now() - t;
  };
  const NAMES = ['slides.shown', 'words.shown', 'components', 'deck.size'];
  return [
    ['all cold (p50)', cold, 0.5],
    // The slide the edit touched: its own facts and its resolved ones, read once (the Doc caches the record).
    ['one slide recomputed', keyed((_d, next) => {
      const i = Math.floor(next.units.length / 2);
      const t = next.unitText(i);
      const carried = next.state.carry[i - 1];
      return time(() => facts.slideFacts(t, { context: next.frontMatter().text, inputs: carried ? carried.join(' ') : '' }));
    }), 0.95],
    // A fold over a revision whose slide records are already read.
    ['a fold', keyed((_d, next) => {
      facts.recordsFor(next);
      return time(() => facts.derivedFact(next, 'words.shown'));
    }), 0.95],
    // 20 watchers of four facts each: the folds, the diffs and the calls. The edited slide's record is read first, by a
    // host with no watchers on the same chain (that is the row above), as §6 counts them apart.
    ['watch dispatch, 20 watchers', (r) => {
      const doc0 = openDeck(text);
      const host = facts.createDeckFacts(doc0);
      const reader = facts.createDeckFacts(doc0);
      for (let w = 0; w < 20; w++) host.watch(NAMES, {}, () => {});
      return keyed((_d, next, change) => {
        reader.advance(next, change);
        facts.recordsFor(next);
        return time(() => host.advance(next, change));
      })(r);
    }, 0.95],
    // The CSS estimate, asked once per revision as a host asks it (on request, never per key), records already read.
    ['cssModules on request (p50)', (_r) => {
      const index = styleIndex();
      const out = [];
      let doc = openDeck(text);
      for (let k = 0; k < 7; k++) {
        const { doc: next } = nudge(doc, k);
        facts.recordsFor(next);
        out.push(time(() => facts.cssModulesEstimate(next, { index })));
        doc = next;
      }
      return out.slice(2);
    }, 0.5],
    // The facts' share of one key, as a host with four watched facts pays it: `advance()` after the key's `type()`
    // (untimed: that is the keystroke's own row). The edited slide's record, the folds, the diffs and the call.
    ['a watched key, the facts share', (_r) => {
      const host = facts.createDeckFacts(openDeck(text));
      host.watch(NAMES, {}, () => {});
      const out = [];
      for (let k = 0; k < N + 20; k++) {
        const { doc: next, change } = nudge(host.doc, k);
        const ms = time(() => host.advance(next, change));
        if (k >= 20) out.push(ms);
      }
      return out;
    }, 0.95],
  ];
}

/** The group: rows `{ dataset, slides, work, p95, runs, budget, verdict }`. */
/**
 * THE DECK FACTS ROWS (2026-12-12 §6). Loaded here, not in `load()`: deck-facts installs its readers into the adapter
 * as it loads, and the keystroke rows measure the adapter as the Studio's startup path runs it, without them.
 */
async function factsTier(openDeck, decks) {
  const facts = await import('../../lib/core/deck-facts.mjs').catch(() => null);
  if (!facts) return [];
  const summary = [];
  for (const [i, n] of [[0, 100], [1, 1000]]) {
    const label = n === 100 ? '100' : '1,000';
    const text = decks[i][1];
    const slides = openDeck(text).units.length;
    for (const [row, fn, p] of factsRows(facts, openDeck, text)) {
      summary.push(gatedRow(`facts · ${row} · ${label} slides`, slides, (r) => pct(fn(r), p)));
    }
  }
  return summary;
}

/** The apply() rows: one op of each kind, at 100 and 1,000 slides. */
function applyRows(openDeck, applyDeck, decks) {
  const summary = [];
  for (const [i, n] of [[0, 100], [1, 1000]]) {
    const dataset = `lente · apply() one op · ${n === 100 ? '100' : '1,000'} slides`;
    const text = decks[i][1];
    const runs = [];
    for (let r = 0; r < RUNS; r++) runs.push(applyRun(openDeck, applyDeck, text));
    const p95 = pct(runs, 0.5);
    const budget = LENTE_BUDGETS[dataset];
    summary.push({ dataset, slides: openDeck(text).units.length, work: { deckParsesPerKey: null }, p95, mid: p95, top: p95, runs, budget, verdict: p95 <= budget ? 'within' : 'OVER' });
  }
  for (const [i, n] of [[0, 100], [1, 1000]]) {
    const text = decks[i][1];
    const runs = [];
    for (let r = 0; r < RUNS; r++) runs.push(opRuns(openDeck, applyDeck, text));
    for (const kind of Object.keys(runs[0])) {
      const dataset = `lente · apply() ${kind} · ${n === 100 ? '100' : '1,000'} slides`;
      const xs = runs.map((x) => x[kind]);
      const p95 = pct(xs, 0.5);
      const budget = LENTE_BUDGETS[dataset];
      const verdict = budget === undefined ? 'reported' : p95 <= budget ? 'within' : 'OVER';
      summary.push({ dataset, slides: openDeck(text).units.length, work: { deckParsesPerKey: null }, p95, mid: p95, top: p95, runs: xs, budget: budget ?? null, verdict });
    }
  }
  return summary;
}

export async function lenteTier({ quiet = false } = {}) {
  const m = await load();
  if (m.error) {
    if (!quiet) console.log(`\n(lente rows skipped: ${m.error.message})`);
    return { summary: [], skipped: String(m.error.message) };
  }
  const { openDeck, sb, stats, applyDeck } = m;
  const gallery = readFileSync(join(ROOT, 'test/integration/baseline-decks/gallery.md'), 'utf8');
  const decks = [
    ['lente · type() · 100 slides', tiled(sb, gallery, 100)],
    ['lente · type() · 1,000 slides', tiled(sb, gallery, 1000)],
    ['lente · type() · 8,000 unclosed <div>s', `# Hostile\n\n${'<div>\n\n'.repeat(8000)}\n\n---\n\n# After\n`],
  ];
  const summary = [];
  for (const [dataset, text] of decks) {
    const runs = [];
    for (let r = 0; r < RUNS; r++) runs.push(run(openDeck, stats, text));
    const p95s = runs.map((x) => Math.max(x.mid, x.top));
    const p95 = pct(p95s, 0.5);
    const budget = LENTE_BUDGETS[dataset];
    const deckParses = Math.max(...runs.map((x) => x.deckParses));
    const slides = openDeck(text).units.length;
    const verdict = budget === undefined ? 'reported' : p95 <= budget && deckParses === 0 ? 'within' : 'OVER';
    summary.push({ dataset, slides, work: { deckParsesPerKey: deckParses }, p95, mid: pct(runs.map((x) => x.mid), 0.5), top: pct(runs.map((x) => x.top), 0.5), runs: p95s, budget: budget ?? null, verdict });
  }
  {
    const text = decks[1][1];
    const runs = [];
    for (let r = 0; r < RUNS; r++) runs.push(structural(openDeck, text));
    const p95 = pct(runs, 0.5);
    summary.push({ dataset: 'lente · structural key · 1,000 slides', slides: openDeck(text).units.length, work: { deckParsesPerKey: null }, p95, mid: p95, top: p95, runs, budget: null, verdict: 'reported' });
  }
  summary.push(...applyRows(openDeck, applyDeck, decks));
  summary.push(...(await lensTier(decks)));
  summary.push(...(await factsTier(openDeck, decks)));
  if (!quiet) {
    console.log("\n=== LENTE · one keystroke through the deck's Doc (median of 5 runs' p95, 1,000 keys each) ===");
    console.log(`${'dataset'.padEnd(40)}${'slides'.padStart(7)}${'mid p95'.padStart(9)}${'top p95'.padStart(9)}${'gate p95'.padStart(10)}${'budget'.padStart(8)}${'parses/key'.padStart(12)}  verdict`);
    for (const r of summary) console.log(`${r.dataset.padEnd(40)}${String(r.slides).padStart(7)}${r.mid.toFixed(3).padStart(9)}${r.top.toFixed(3).padStart(9)}${r.p95.toFixed(3).padStart(10)}${(r.budget === null ? '—' : r.budget.toFixed(1)).padStart(8)}${String(r.work.deckParsesPerKey ?? '—').padStart(12)}  ${r.verdict}`);
  }
  return { summary };
}

/** The datasets over budget (an empty list is a pass). */
export function lenteOverBudget(tier) {
  return (tier?.summary ?? []).filter((r) => r.verdict === 'OVER').map((r) => r.dataset);
}

/** The line `npm run bench` reads this group's result from, when it runs the group in its own process (`--json`).
 *  engine-bench.mjs spells the same tag. */
export const LENTE_TIER_TAG = 'LENTE-TIER ';

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const tier = await lenteTier();
  const over = lenteOverBudget(tier);
  if (process.argv.includes('--json')) console.log(LENTE_TIER_TAG + JSON.stringify(tier));
  else if (tier.skipped) process.exitCode = 1;
  else if (over.length) {
    console.error(`\nLente over its §7 budget: ${over.join(', ')}.`);
    process.exitCode = 1;
  } else console.log('\nWithin every §7 gate: type(), apply(), eligible, lens(id) and pages (the reported rows are not gated).');
}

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
// TWO ROWS ARE REPORTED, NOT GATED. §7's 8,000-unclosed-`<div>` row (target ≤ 3 ms): its cost is the deck model
// re-reading one 8,000-block slide per key, Segno's work, and it measured 2.4 to 4.0 ms here, so a gate at 3 ms would
// fail on noise (HARD RULE #32); the owner's gate for this slice is the two `type()` rows. And a STRUCTURAL key (a
// separator typed and removed, alternately, at the deck's middle), which takes the adapter's rebuild path: the cost a
// split or merge pays, recorded so a regression there is visible.
//
//   node test/benchmark/lente-bench.mjs            # the group alone, with its verdict (exit 1 over budget)
//   npm run bench / bench:check                    # the group inside the whole bench

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** §7's gates, in ms. */
export const LENTE_BUDGETS = Object.freeze({ 'lente · type() · 100 slides': 2, 'lente · type() · 1,000 slides': 4.5, 'lente · apply() one op · 100 slides': 2, 'lente · apply() one op · 1,000 slides': 8 });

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

/** The group: rows `{ dataset, slides, work, p95, runs, budget, verdict }`. */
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
  for (const [i, n] of [[0, 100], [1, 1000]]) {
    const dataset = `lente · apply() one op · ${n === 100 ? '100' : '1,000'} slides`;
    const text = decks[i][1];
    const runs = [];
    for (let r = 0; r < RUNS; r++) runs.push(applyRun(openDeck, applyDeck, text));
    const p95 = pct(runs, 0.5);
    const budget = LENTE_BUDGETS[dataset];
    summary.push({ dataset, slides: openDeck(text).units.length, work: { deckParsesPerKey: null }, p95, mid: p95, top: p95, runs, budget, verdict: p95 <= budget ? 'within' : 'OVER' });
  }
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

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const tier = await lenteTier();
  const over = lenteOverBudget(tier);
  if (tier.skipped) process.exitCode = 1;
  else if (over.length) {
    console.error(`\nLente over its §7 budget: ${over.join(', ')}.`);
    process.exitCode = 1;
  } else console.log('\nWithin every §7 gate: type() and apply() (the reported rows are not gated).');
}

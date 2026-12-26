// Lente's lens reads are fast and change nothing (the state machine note §7; the owner's answer on #4429, 2026-12-21:
// "Fix it now"). The speed work remembers per slide and per revision what approval v2 reads (docs/src/lib/lente/approve.ts
// FAST, lib/core/lente-cut.mjs `passedOn`, `inputsStable`), derives a revision's answers from the last one's after a key
// inside slides, and skips two parses where a precondition proves them empty. This file holds what must not change:
//   · every answer a remembered or derived read gives equals the answer a fresh Doc gives, on any edit sequence;
//   · the approval hash of a fixed deck is the byte-for-byte hash the code gave before the work (no approved deck changes
//     state);
//   · the `carry` precondition is exact: no other spelling sets a carry;
//   · reading the lens on every key keeps no old revision alive.
// It times nothing (HARD RULE #32); the speed itself is test/benchmark/lente-bench.mjs's lens gates.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import v8 from 'node:v8';
import vm from 'node:vm';
import { approvalHashV2, docLensEligibility, lensKeep, lensMembers, materialize, openDoc, pages } from '@laticent/lente';
import { carryRecords, cutDeck, feybonCutAdapter } from '../../../lib/core/lente-cut.mjs';
import { readRecord } from '../../../lib/core/meta-door.mjs';
import { frontMatterBlockOf, splitSlideChunks } from '../../../lib/core/slide-boundaries.mjs';

const gallery = readFileSync(new URL('../../integration/baseline-decks/gallery.md', import.meta.url), 'utf8');
const front = frontMatterBlockOf(gallery);
const chunks = splitSlideChunks(gallery.slice(front.length))
  .chunks.map((c) => c.trim())
  .filter(Boolean);
const LENSES = 'lenses:\n  brief: { label: Brief, base: none, approved: "A" }\n  all: { label: All, base: all, approved: "B" }\n  one: { label: One, base: none, single: true, approved: "C" }\n';

/** The gallery tiled to `n` slides, every third tagged into `brief` and `one`, its three lenses approved under v2. */
function deck(n) {
  const slides = Array.from({ length: n }, (_, i) => (i % 3 === 0 ? '<!-- @meta{lens=brief one} -->\n' : '') + chunks[i % chunks.length]);
  const text = front.replace(/^(\uFEFF?---\r?\n)/, `$1${LENSES}`) + slides.join('\n\n---\n\n') + '\n';
  return approveAll(text);
}

/** `text` with each lens's approval written fresh. */
function approveAll(text) {
  let t = text;
  for (const id of ['brief', 'all', 'one']) {
    const doc = openDoc(feybonCutAdapter, t);
    const old = doc.registry.lenses.find((l) => l.id === id)?.approved;
    if (old) t = t.replace(`approved: ${JSON.stringify(old)}`, `approved: ${JSON.stringify(approvalHashV2(doc, id))}`).replace(`approved: ${old}`, `approved: ${JSON.stringify(approvalHashV2(doc, id))}`);
  }
  return t;
}

/** Everything a reader reads of lens `id`, with ids replaced by places so two Docs compare. */
function reading(doc, id) {
  const place = (s) => doc.indexOf(s);
  const elig = docLensEligibility(doc, id);
  const keep = lensKeep(doc, id);
  const mat = materialize(doc, id);
  return JSON.stringify({
    hash: approvalHashV2(doc, id),
    elig: elig.status === 'ok' ? { ok: elig.pairs.map((p) => [p.index, p.slide]) } : elig,
    members: lensMembers(doc, id),
    pages: pages(doc, { lens: id }).map((p) => [place(p.slide), p.part, p.piece]),
    keep,
    mat: mat.ok ? mat.text : mat.reason,
  });
}

// A seeded generator (HARD RULE #32: the same edits on every run).
function rng(seed) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
}

// Edits that move what approval v2 binds: a key, a carried setting, a style, a link definition and a use of it, a lens
// tag, a hide, a new slide.
const EDITS = ['x', 'x', 'x', '\n<!-- @meta{class=dark, carry} -->\n', '\n<style>section{color:red}</style>\n', '\n[ref]: https://example.com/a\n', ' [ref] ', '\n<!-- @meta{lens=brief} -->\n', '\n<!-- @meta{hide} -->\n', '\n\n---\n\n## New slide\n'];

describe('lente speed: a remembered or derived read is the read a fresh Doc gives', () => {
  for (const [n, seed] of [
    [24, 5],
    [90, 17],
  ]) {
    it(`${n} slides, 160 seeded edits typed through one Doc line, every lens compared with a fresh Doc after each`, () => {
      const rnd = rng(seed);
      let doc = openDoc(feybonCutAdapter, deck(n));
      let eligibleSeen = 0;
      const undo = [];
      for (let k = 0; k < 160; k++) {
        const r = rnd();
        if (r < 0.15 && undo.length) {
          // Back to an earlier text, as an undo: the lens is approved again, read through the lineage.
          const text = undo.pop();
          doc = doc.type(text).doc;
        } else {
          undo.push(doc.text);
          const at = doc.text.indexOf('\n', Math.floor(rnd() * doc.text.length));
          const pos = at < 0 ? doc.text.length : at;
          let next;
          let span;
          if (r < 0.3) {
            // A deletion, sometimes across a separator.
            const len = 1 + Math.floor(rnd() * 40);
            const from = Math.max(0, pos - len);
            next = doc.text.slice(0, from) + doc.text.slice(pos);
            span = { from, toA: pos, toB: from };
          } else if (r < 0.4) {
            // A replacement of a few characters.
            const from = Math.max(0, pos - 3);
            next = `${doc.text.slice(0, from)}zz${doc.text.slice(pos)}`;
            span = { from, toA: pos, toB: from + 2 };
          } else {
            const ins = EDITS[Math.floor(rnd() * EDITS.length)];
            next = doc.text.slice(0, pos) + ins + doc.text.slice(pos);
            span = { from: pos, toA: pos, toB: pos + ins.length };
          }
          doc = doc.type(next, span).doc;
        }
        const fresh = openDoc(feybonCutAdapter, doc.text);
        for (const id of ['brief', 'all', 'one']) {
          const warm = reading(doc, id);
          assert.equal(warm, reading(fresh, id), `edit ${k}, lens ${id}`);
          if (warm.includes('"ok"')) eligibleSeen++;
        }
        // Approve again now and then, so the next keys meet eligible lenses too.
        if (k % 20 === 19) {
          doc = openDoc(feybonCutAdapter, approveAll(doc.text));
          undo.length = 0;
        }
      }
      assert.ok(eligibleSeen > 30, `only ${eligibleSeen} eligible reads: the run never exercised the success path`);
    });
  }
});

describe('lente speed: no approved deck changes state', () => {
  it('a fixed deck hashes to the bytes the code gave before the speed work (2026-12-21, main at 4afa8067)', () => {
    const slides = Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? '<!-- @meta{lens=brief} -->\n' : '') + chunks[i % chunks.length]);
    const text = `${front.replace(/^(\uFEFF?---\r?\n)/, '$1lenses:\n  brief: { label: Brief, base: none }\n')}${slides.join('\n\n---\n\n')}\n<style>section { letter-spacing: 0 }</style>\n\n[ref]: https://example.com\n`;
    const doc = openDoc(feybonCutAdapter, text);
    assert.equal(approvalHashV2(doc, 'brief'), PINNED_BRIEF);
    assert.equal(approvalHashV2(doc, 'full'), PINNED_FULL);
  });
});

describe('lente speed: the `carry` precondition is exact', () => {
  it('only the word `carry` sets a carry, once the characters a value drops are dropped; an escape, a case or a break does not', () => {
    assert.equal(readRecord('@meta{class=dark, carry}').carry, true);
    assert.equal(readRecord('@meta{class=dark, "carry"}').carry, true);
    for (const body of ['@meta{class=dark, "c\\u0061rry"}', '@meta{class=dark, c\\arry}', '@meta{class=dark, "c\\arry"}', '@meta{class=dark, CARRY}', '@meta{class=dark, Carry}', '@meta{class=dark, car\nry}', '@meta{class=dark, car\\\nry}']) {
      assert.equal(readRecord(body).carry, false, body);
    }
  });
  it('a control or bidi character inside the word still carries, and the precondition sees it (the checker on #4429)', () => {
    for (const c of ['\u202e', '\u2066', '\u0001', '\u007f']) {
      const record = `<!-- @meta{class=dark, car${c}ry} -->`;
      assert.equal(readRecord(record.slice(4, -3)).carry, true, JSON.stringify(c));
      assert.deepEqual(carryRecords(`${record}\n\n# A`), [record], JSON.stringify(c));
    }
  });
  it('so a slide without the word passes nothing on, and one with it does (the failing arm)', () => {
    assert.deepEqual(carryRecords('<!-- @meta{class=dark} -->\n\n# A'), []);
    assert.deepEqual(carryRecords('<!-- @meta{class=dark, carry} -->\n\n# A'), ['<!-- @meta{class=dark, carry} -->']);
  });
  it('a lens tag in any case leaves the cut (the checker on #4429: `LENS=` was kept)', () => {
    for (const key of ['lens', 'LENS', 'Lens']) {
      const text = `---\nlenses:\n  brief: { label: Brief, base: none }\n---\n\n<!-- @meta{${key}=brief} -->\n\n# One\n\n---\n\n# Two\n`;
      const doc = openDoc(feybonCutAdapter, text);
      assert.deepEqual(lensMembers(doc, 'brief'), [0], key);
      assert.doesNotMatch(cutDeck(doc, [0]), /brief/i, key);
    }
  });
});

describe('lente speed: reading the lens on every key keeps no old revision alive', () => {
  v8.setFlagsFromString('--expose_gc');
  const gc = vm.runInNewContext('gc');
  const live = () => {
    gc();
    gc();
    return process.memoryUsage().heapUsed / 1e6;
  };
  it('120 keys on a 300-slide deck, each followed by every lens read, leave under 8 MB more reachable', () => {
    // Each revision's text is about 0.3 MB; a memo that kept a view of it would leave about 36 MB.
    let doc = openDoc(feybonCutAdapter, deck(300));
    for (const id of ['brief', 'all', 'one']) docLensEligibility(doc, id);
    const base = live();
    // A key at the end of a slide whose last line closes a fence, a table or an HTML block would merge slides: not those.
    const plain = (i) => !/^\s*(```|~~~|\||<|[-*_]{3,}\s*$)/.test(doc.unitText(i).trimEnd().split('\n').at(-1));
    for (let k = 0; k < 120; k++) {
      let i = (k * 37) % doc.units.length;
      while (!plain(i)) i = (i + 1) % doc.units.length;
      const u = doc.units[i];
      let at = u.end;
      while (at > u.start && /\s/.test(doc.text[at - 1])) at--;
      doc = doc.type(`${doc.text.slice(0, at)}x${doc.text.slice(at)}`, { from: at, toA: at, toB: at + 1 }).doc;
      for (const id of ['brief', 'all', 'one']) {
        docLensEligibility(doc, id);
        lensKeep(doc, id);
        pages(doc, { lens: id });
      }
    }
    const grown = live() - base;
    assert.ok(doc.units.length > 250);
    assert.ok(grown < 8, `${grown.toFixed(1)} MB more reachable after 120 keys: a memo keeps old revisions alive`);
  });
});

// Re-pinned 2026-12-22 (#4403, the vocabulary rename): the gallery deck these hash says `palette: mustard` where it
// used the retired key. Main's code (62a965d3) on the same renamed deck gives these same two hashes, so no code moved.
// Re-pinned 2026-12-25 (#4223, the product rename): the gallery deck now names the product Feybon. The pre-rename code
// (3895f381) on the renamed deck gives these same two hashes, so again no code moved.
const PINNED_BRIEF = 'sha256v2:bf2b81db41f5399f119285e74832bfc7b228984a572e3b2de441ac51dd6a2f6f';
const PINNED_FULL = 'sha256v2:f229ed4e62b46472d635297bda650dae14f3eeaaaf69399f025d3b134d1fb515';

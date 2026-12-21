/**
 * Unit: `applyDeck` (docs/src/lib/lente-write.mjs), Lente's `applyOps` through the Lattice writer, in Node as the CLI loads
 * it (engineering/decisions/2026-11-28-slide-spine-on-segno.md §5, §6, §10; the state machine note, slice 2).
 *
 * The generic planner on a host with no Lattice code is held by docs/src/lib/lente/apply.test.ts; the Studio's ops over
 * this writer by docs/src/components/studio/deck-ops.test.ts. This file holds the writer on the spine's fixture decks
 * F6, F9 and F10, and the properties the spine names: an op then its inverse is the identity, and a refused changeset
 * leaves the text as it was.
 */

import assert from 'node:assert/strict';
import type { Applied, Op, Refusal } from '@laticent/lente';
import fc from 'fast-check';
import { describe, it } from 'vitest';
import { openDeck } from '../../../lib/core/lente-host.mjs';
import { applyDeck, paneCount, replacePane, slideHidden, swapPanes, withHidden } from './lente-write.mjs';

// The spine's fixtures (§10), inline for the reason test/unit/core/lente-host.test.js gives.
const F6 = '# Same\n\nBody.\n\n---\n\n# Same\n\nBody.\n\n---\n\n# Other\n';
const F9_DECK = '---\ntitle: Gate\nlenses:\n  brief: { label: Brief, base: none }\n---\n\n# One\n\n---\n\n# Two\n\n---\n\n# Three\n';
const F9_SMUGGLE = '# Two, again\n\n---\n\n# A slide nobody named\n';
const F9_FRONT = '---\nlenses:\n  brief: { label: Brief, approved: "deadbeef" }\n---\n\n# Two\n';
const F10 = '# One\n\n---\n\n# Two\n\n---\n\n# Three\n\n---\n\n# Four\n';

type D = ReturnType<typeof openDeck>;
const texts = (doc: D) => doc.units.map((_, i) => doc.unitText(i).trim());
const ids = (doc: D) => doc.units.map((u) => u.id);
/** The refusal's code, or undefined when the changeset landed. */
const code = (r: Applied<unknown> | Refusal) => (r.ok ? undefined : r.code);
function ok<S>(r: Applied<S> | Refusal): Applied<S> {
  if (!r.ok) assert.fail(`refused ${r.code}: ${r.reason}`);
  return r;
}

describe('applyDeck: F6, two byte-identical slides', () => {
  const doc = openDeck(F6);
  const fp = doc.fingerprint(0);
  it('a fingerprint with no ordinal is AMBIGUOUS; with one, it names that slide', () => {
    assert.equal(doc.fingerprint(1), fp);
    const r = applyDeck(doc, [{ kind: 'slide.delete', target: { fingerprint: fp } }], { base: doc.revision });
    assert.equal(r.ok, false);
    assert.equal(code(r), 'AMBIGUOUS');
    const d = ok(applyDeck(doc, [{ kind: 'slide.replace', target: { fingerprint: fp, ordinal: 1 }, body: '# Changed\n\nBody.' }], { base: doc.revision }));
    assert.deepEqual(texts(d.doc), ['# Same\n\nBody.', '# Changed\n\nBody.', '# Other']);
    assert.equal(d.doc.units[1].id, doc.units[1].id);
  });
  it('a copy placed before its source gets a new id; moving one keeps each id', () => {
    const c = ok(applyDeck(doc, [{ kind: 'slide.copy', target: { slide: doc.units[1].id }, after: null }]));
    assert.notEqual(c.doc.units[0].id, doc.units[1].id);
    assert.deepEqual(ids(c.doc).slice(1), ids(doc));
    const m = ok(applyDeck(doc, [{ kind: 'slide.move', target: { slide: doc.units[1].id }, after: null }]));
    assert.deepEqual(ids(m.doc), [doc.units[1].id, doc.units[0].id, doc.units[2].id]);
  });
});

describe('applyDeck: F9, one slide per body, and the settings held', () => {
  const doc = openDeck(F9_DECK);
  const two = doc.units[1].id;
  it('a body holding a separator and a second slide is INVALID, and so is one holding front matter', () => {
    for (const body of [F9_SMUGGLE, F9_FRONT]) {
      for (const op of [{ kind: 'slide.replace', target: { slide: two }, body }, { kind: 'slide.insert', after: { slide: two }, body }] as Op[]) {
        const r = applyDeck(doc, [op]);
        assert.equal(r.ok, false, `${op.kind} ${JSON.stringify(body)}`);
        assert.equal(code(r), 'INVALID');
      }
    }
  });
  it('every op keeps the front matter byte for byte', () => {
    const head = F9_DECK.slice(0, F9_DECK.indexOf('# One'));
    const u = ids(doc);
    for (const op of [
      { kind: 'slide.insert', after: null, body: '# Zero' },
      { kind: 'slide.delete', target: { slide: u[0] } },
      { kind: 'slide.move', target: { slide: u[2] }, after: null },
      { kind: 'slide.copy', target: { slide: u[0] }, after: null },
      { kind: 'slide.replace', target: { slide: u[0] }, body: '# Uno' },
      { kind: 'slide.hide', target: { slide: u[0] } },
    ] as Op[]) {
      const r = ok(applyDeck(doc, [op]));
      assert.ok(r.doc.text.startsWith(head), op.kind);
    }
  });
  it('a deck whose front matter has no final line end keeps it, and its first slide lands below it', () => {
    const bare = openDeck('---\ntitle: T\n---');
    const r = ok(applyDeck(bare, [{ kind: 'slide.insert', after: null, body: '# First' }]));
    assert.equal(r.doc.text, '---\ntitle: T\n---\n# First');
    assert.deepEqual(texts(r.doc), ['# First']);
  });
});

describe('applyDeck: F10, a comment on slide 3, then slide 3 moved to the front', () => {
  it('the comment keeps its slide, and the receipt says it moved', () => {
    const doc = openDeck(F10);
    const third = doc.units[2].id;
    const r = ok(applyDeck(doc, [{ kind: 'slide.move', target: { slide: third }, after: null }], { anchors: [third] }));
    assert.deepEqual(r.anchors, [third]);
    assert.equal(r.doc.indexOf(third), 0);
    assert.deepEqual(r.receipts[0].comments, { moved: 1, orphaned: 0 });
    assert.equal(r.doc.unitText(0).trim(), '# Three');
  });
});

describe('applyDeck: exact, and touching only what it names', () => {
  it('a move keeps every other byte, an author`s `***` and trailing spaces included', () => {
    const src = '# A  \n\n***\n\n# B\n\n***\n\n# C\n';
    const doc = openDeck(src);
    const r = ok(applyDeck(doc, [{ kind: 'slide.move', target: { slide: doc.units[2].id }, after: { slide: doc.units[0].id } }]));
    assert.equal(r.doc.text, '# A  \n\n***\n\n# C\n\n***\n\n# B\n');
  });
  it('an indented first line (a code block) survives a replace and a move: the red team`s trimmed indent', () => {
    const doc = openDeck('# A\n\n---\n\n    code first\n\n---\n\n# C\n');
    const rep = ok(applyDeck(doc, [{ kind: 'slide.replace', target: { slide: doc.units[1].id }, body: '    still code\n' }]));
    assert.equal(rep.doc.unitText(1).replace(/^\n+|\n+$/g, ''), '    still code');
    const mv = ok(applyDeck(doc, [{ kind: 'slide.move', target: { slide: doc.units[1].id }, after: { slide: doc.units[2].id } }]));
    assert.equal(mv.doc.unitText(2).replace(/^\n+|\n+$/g, ''), '    code first');
  });
  it('the red team`s clamps are refusals: a number past the end, a delete of the only slide', () => {
    const doc = openDeck('# A\n\n---\n\n# B\n');
    const past = applyDeck(doc, [{ kind: 'slide.replace', target: { number: 3 }, body: '# X' }], { base: doc.revision });
    assert.equal(code(past), 'NOT_FOUND');
    const one = openDeck('# Only\n');
    assert.equal(code(applyDeck(one, [{ kind: 'slide.delete', target: { slide: one.units[0].id } }])), 'INVALID');
  });
  it('a body written under a paragraph never becomes its heading underline', () => {
    const doc = openDeck('# A\n\ntext\n---\n# B\n');
    const r = ok(applyDeck(doc, [{ kind: 'slide.insert', after: null, body: 'Plain paragraph' }]));
    assert.equal(r.doc.units.length, doc.units.length + 1);
  });
});

describe('applyDeck: hide and show', () => {
  it('Hide then Show gives the slide back byte for byte, and keeps its id', () => {
    const src = '# A\n\n---\n\n# B\n\nBody.\n\n---\n\n# C\n';
    const doc = openDeck(src);
    const h = ok(applyDeck(doc, [{ kind: 'slide.hide', target: { slide: doc.units[1].id } }]));
    assert.ok(slideHidden(h.doc.unitText(1)));
    assert.equal(h.doc.units[1].id, doc.units[1].id);
    const s = ok(applyDeck(h.doc, [{ kind: 'slide.show', target: { slide: doc.units[1].id } }]));
    assert.equal(s.doc.text, src);
  });
  it('two records on one line set nothing, so Hide then Show leaves that line as written, either order', () => {
    for (const line of ['<!-- @meta{hide} --><!-- @meta{class=divider} -->', '<!-- @meta{class=divider} --><!-- @meta{hide} -->']) {
      const src = `# A\n\n---\n\n${line}\n\n# B\n\n---\n\n# C\n`;
      const doc = openDeck(src);
      assert.equal(slideHidden(doc.unitText(1)), false);
      const h = ok(applyDeck(doc, [{ kind: 'slide.hide', target: { slide: doc.units[1].id } }]));
      assert.ok(slideHidden(h.doc.unitText(1)));
      assert.ok(h.doc.text.includes(line));
      const s = ok(applyDeck(h.doc, [{ kind: 'slide.show', target: { slide: doc.units[1].id } }]));
      assert.equal(s.doc.text, src);
    }
  });
  it('Hide on a hidden slide is INVALID; a hide shown in a fence does not hide', () => {
    const doc = openDeck('<!-- @meta{hide} -->\n\n# A\n\n---\n\n```\n<!-- @meta{hide} -->\n```\n');
    assert.equal(code(applyDeck(doc, [{ kind: 'slide.hide', target: { slide: doc.units[0].id } }])), 'INVALID');
    assert.equal(slideHidden(doc.unitText(1)), false);
    assert.equal(withHidden('# A', false), '# A');
  });
});

// A seeded generator, so a failure names its seed and replays.
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return (n: number) => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return s % n;
  };
}
const SEPS = ['\n\n---\n\n', '\n---\n\n', '\n\n***\n\n', '\n\n---   \n\n'];
const BODIES = ['# Title\n\nA line.', '## Two\n\n- a\n- b', '<!-- @meta{layout=kpi} -->\n\n## KPI', '    indented code', '> quote', 'Plain paragraph', '# Head\n\n## Split'];
function deck(r: (n: number) => number) {
  const n = 2 + r(6);
  const fm = r(2) ? '---\ntitle: P\n---\n\n' : '';
  const sep = SEPS[r(SEPS.length)];
  return fm + Array.from({ length: n }, () => BODIES[r(BODIES.length)]).join(sep) + (r(2) ? '\n' : '');
}

describe('applyDeck: properties (spine §9, slice 5)', () => {
  // The same TEXT where every separator already sits on its own blank lines; elsewhere the same slides: a slide an op
  // writes right above a compact separator (`text\n---`) gets a blank line above the `---`, so it can never read as that
  // text's heading underline, and the inverse does not take the blank line back.
  it('an op then its inverse gives the deck back: the same text for move, replace and hide on spaced separators; the same slides always', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const r = rng(seed);
      const doc = openDeck(deck(r));
      const n = doc.units.length;
      const i = r(n);
      const j = r(n);
      const id = doc.units[i].id;
      const kind = ['move', 'replace', 'hide', 'insert', 'delete'][r(5)];
      const prev = i === 0 ? null : { slide: doc.units[i - 1].id };
      let fwd: Op;
      if (kind === 'move') fwd = { kind: 'slide.move', target: { slide: id }, after: j === i ? null : { slide: doc.units[j].id } };
      else if (kind === 'replace') fwd = { kind: 'slide.replace', target: { slide: id }, body: `${BODIES[r(BODIES.length)]}\n\nEdited ${seed}.` };
      else if (kind === 'hide') fwd = { kind: slideHidden(doc.unitText(i)) ? 'slide.show' : 'slide.hide', target: { slide: id } };
      else if (kind === 'insert') fwd = { kind: 'slide.insert', after: { slide: id }, body: BODIES[r(BODIES.length)] };
      else fwd = { kind: 'slide.delete', target: { slide: id } };
      const a = applyDeck(doc, [fwd]);
      if (!a.ok) {
        assert.equal(a.code, 'INVALID', `seed ${seed}: ${a.reason}`);
        continue;
      }
      let back: Op;
      if (kind === 'move') back = { kind: 'slide.move', target: { slide: id }, after: prev };
      else if (kind === 'replace') back = { kind: 'slide.replace', target: { slide: id }, body: doc.unitText(i) };
      else if (kind === 'hide') back = { kind: fwd.kind === 'slide.hide' ? 'slide.show' : 'slide.hide', target: { slide: id } };
      else if (kind === 'insert') back = { kind: 'slide.delete', target: { slide: a.receipts[0].made?.slide as string } };
      else back = { kind: 'slide.insert', after: prev, body: doc.unitText(i) };
      const z = ok(applyDeck(a.doc, [back]));
      assert.deepEqual(texts(z.doc), texts(doc), `seed ${seed} ${kind}`);
      const spaced = doc.units.slice(0, -1).every((u, k) => /\n[ \t]*\n$/.test(doc.text.slice(doc.units[k].start, u.end)));
      if (spaced && (kind === 'move' || kind === 'replace' || kind === 'hide')) assert.equal(z.doc.text, doc.text, `seed ${seed} ${kind}`);
      if (kind !== 'delete') assert.deepEqual(ids(z.doc), ids(doc), `seed ${seed} ${kind}`);
    }
  });
  it('a refused changeset leaves the text as it was, whatever op came before the one that failed', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      const doc = openDeck(deck(r));
      const text = doc.text;
      const id = doc.units[r(doc.units.length)].id;
      const res = applyDeck(doc, [{ kind: 'slide.insert', after: { slide: id }, body: '# New' }, { kind: 'slide.replace', target: { slide: id }, body: F9_SMUGGLE }]);
      assert.equal(res.ok, false, `seed ${seed}`);
      assert.equal(res.receipts[0].blocked_by, 1);
      assert.equal(doc.text, text);
    }
  });
});

// ── Section and pane ops (the state machine note §2.3) ─────────────────────────────────────────────────────────────

const SECTIONS = '---\ntitle: Sections\n---\n\n# Lead\n\n---\n\n<!-- @meta{divider} -->\n\n# Part one\n\n---\n\n## One a\n\n---\n\n<!-- @meta{divider} -->\n\n# Part two\n\n---\n\n## Two a\n\n---\n\n## Two b\n';

// A two-pane slide in each written form: markers with headings, the outline form (each `###` a pane), and a mixed one
// whose second pane is `###`-started with an eyebrow pill above it.
const MARKERS = '<!-- @meta{columns, class=ratio-60-40} -->\n\n`Q3 review`\n## Services outgrew licenses.\n\n<!-- @meta{pane=bar} -->\n### Revenue by line\n`$M, trailing four quarters`\n\n- Licenses `42`\n- Services `47`\n\n<!-- @meta{pane=list} -->\n### What changed\n\n- Services crossed licenses in March\n\n> The mix shift is structural.\n';
const OUTLINE = '<!-- @meta{columns} -->\n\n## The migration halved support tickets.\n\n### Before\n- 1,240 tickets a month\n\n### After\n- 610 tickets a month\n';
const PILLED = '<!-- @meta{columns} -->\n\n## Vendors\n\n<!-- @meta{pane=list} -->\n### Findings\n- one\n\n`Shortlist`\n### Cleared\n- two\n';
const paneDeck = (slide: string) => `# Before\n\n---\n\n${slide}\n---\n\n# After\n`;

describe('applyDeck: section ops on dividers', () => {
  const doc = openDeck(SECTIONS);
  const [lead, one, oneA, two, twoA, twoB] = ids(doc);
  it('a divider opens a section; move puts its whole run after the lead slide, ids carried', () => {
    const r = ok(applyDeck(doc, [{ kind: 'section.move', target: { section: two }, after: null }]));
    assert.deepEqual(ids(r.doc), [lead, two, twoA, twoB, one, oneA]);
    assert.deepEqual(texts(r.doc), ['# Lead', '<!-- @meta{divider} -->\n\n# Part two', '## Two a', '## Two b', '<!-- @meta{divider} -->\n\n# Part one', '## One a']);
    assert.ok(r.doc.text.startsWith('---\ntitle: Sections\n---\n'));
  });
  it('copy and delete', () => {
    const c = ok(applyDeck(doc, [{ kind: 'section.copy', target: { section: one } }]));
    assert.deepEqual(texts(c.doc).slice(1, 5), ['<!-- @meta{divider} -->\n\n# Part one', '## One a', '<!-- @meta{divider} -->\n\n# Part one', '## One a']);
    assert.equal(c.doc.groups.length, 4);
    const x = ok(applyDeck(doc, [{ kind: 'section.delete', target: { section: two } }]));
    assert.deepEqual(ids(x.doc), [lead, one, oneA]);
  });
  it('a slide that is not a divider names no section', () => {
    assert.equal(code(applyDeck(doc, [{ kind: 'section.delete', target: { section: oneA } }])), 'INVALID');
  });
  it('a section op then its inverse gives the deck back, byte for byte', () => {
    const r = ok(applyDeck(doc, [{ kind: 'section.move', target: { section: one }, after: { section: two } }]));
    const z = ok(applyDeck(r.doc, [{ kind: 'section.move', target: { section: one }, after: null }]));
    assert.equal(z.doc.text, doc.text);
    const c = ok(applyDeck(doc, [{ kind: 'section.copy', target: { section: two } }]));
    const made = c.receipts[0].made?.slide as string;
    assert.equal(ok(applyDeck(c.doc, [{ kind: 'section.delete', target: { section: made } }])).doc.text, doc.text);
  });
});

describe('applyDeck: pane ops, the engine\'s own pane split', () => {
  it('swap moves each pane whole, marker, heading, pills and trailing insight with it, and leaves the title', () => {
    const swapped = swapPanes(MARKERS);
    assert.equal(swapped, '<!-- @meta{columns, class=ratio-60-40} -->\n\n`Q3 review`\n## Services outgrew licenses.\n\n<!-- @meta{pane=list} -->\n### What changed\n\n- Services crossed licenses in March\n\n> The mix shift is structural.\n\n<!-- @meta{pane=bar} -->\n### Revenue by line\n`$M, trailing four quarters`\n\n- Licenses `42`\n- Services `47`\n');
    assert.equal(swapPanes(OUTLINE), '<!-- @meta{columns} -->\n\n## The migration halved support tickets.\n\n### After\n- 610 tickets a month\n\n### Before\n- 1,240 tickets a month\n');
  });
  it('refused: a pill-labeled `###` pane cannot go first, where its pill would read as the slide\'s subtitle', () => {
    assert.equal(swapPanes(PILLED), null);
    const doc = openDeck(paneDeck(PILLED));
    assert.equal(code(applyDeck(doc, [{ kind: 'pane.swap', target: { slide: doc.units[1].id } }])), 'INVALID');
    // The failing arm: with a marker over it, the pill is inside the pane and goes with it.
    const marked = PILLED.replace('`Shortlist`\n### Cleared', '<!-- @meta{pane=list} -->\n`Shortlist`\n### Cleared');
    assert.equal(swapPanes(marked), '<!-- @meta{columns} -->\n\n## Vendors\n\n<!-- @meta{pane=list} -->\n`Shortlist`\n### Cleared\n- two\n\n<!-- @meta{pane=list} -->\n### Findings\n- one\n');
  });
  it('swap is its own inverse in every form, byte for byte', () => {
    for (const s of [MARKERS, OUTLINE]) assert.equal(swapPanes(swapPanes(s) as string), s);
  });
  it('through applyDeck: the slide keeps its id, its neighbors are untouched, and a second swap gives the deck back', () => {
    for (const s of [MARKERS, OUTLINE]) {
      const doc = openDeck(paneDeck(s));
      const r = ok(applyDeck(doc, [{ kind: 'pane.swap', target: { slide: doc.units[1].id } }]));
      assert.deepEqual(ids(r.doc), ids(doc));
      assert.equal(r.doc.unitText(0), doc.unitText(0));
      assert.equal(r.doc.unitText(2), doc.unitText(2));
      assert.equal(ok(applyDeck(r.doc, [{ kind: 'pane.swap', target: { slide: doc.units[1].id } }])).doc.text, doc.text);
    }
  });
  it('replace writes one pane and leaves the title and the other pane byte for byte', () => {
    const doc = openDeck(paneDeck(MARKERS));
    const r = ok(applyDeck(doc, [{ kind: 'pane.replace', target: { slide: doc.units[1].id }, pane: 0, body: '<!-- @meta{pane=list} -->\n### Revenue\n\n- Up\n' }]));
    const t = r.doc.unitText(1);
    assert.ok(t.includes('<!-- @meta{pane=list} -->\n### Revenue\n\n- Up\n\n<!-- @meta{pane=list} -->\n### What changed'));
    assert.ok(t.trimStart().startsWith('<!-- @meta{columns, class=ratio-60-40} -->\n\n`Q3 review`\n## Services outgrew licenses.\n\n'));
    assert.equal(paneCount(t), 2);
  });
  it('refused: a slide with no panes, a third pane, a body that adds a pane, starts none, or cuts a new slide', () => {
    const plain = openDeck(F10);
    assert.equal(code(applyDeck(plain, [{ kind: 'pane.swap', target: { slide: plain.units[0].id } }])), 'INVALID');
    const three = openDeck(paneDeck('<!-- @meta{columns} -->\n\n## Three\n\n### A\n- a\n\n### B\n- b\n\n### C\n- c\n'));
    assert.equal(paneCount(three.unitText(1)), 3);
    assert.match(String(applyDeck(three, [{ kind: 'pane.swap', target: { slide: three.units[1].id } }]).ok ? '' : (applyDeck(three, [{ kind: 'pane.swap', target: { slide: three.units[1].id } }]) as Refusal).reason), /3 panes/);
    const doc = openDeck(paneDeck(OUTLINE));
    const u = doc.units[1].id;
    const replace = (pane: number, body: string) => applyDeck(doc, [{ kind: 'pane.replace', target: { slide: u }, pane, body }]);
    assert.equal(code(replace(1, '### After\n- 610\n\n### Later\n- 300\n')), 'INVALID');
    assert.equal(code(replace(1, 'Just a line, no heading.\n')), 'INVALID');
    assert.equal(code(replace(1, '### After\n- 610\n\n---\n\n# Smuggled\n')), 'INVALID');
    assert.equal(code(replace(1, '   \n')), 'INVALID');
    assert.equal(code(replace(1, '### After\n- 610 tickets a month\n')), 'INVALID'); // the pane as it already is
    assert.equal(code(replace(2, '### X\n- x\n')), 'NOT_FOUND');
  });
  it('the failing arm: the bodies above that hold one pane land', () => {
    const doc = openDeck(paneDeck(OUTLINE));
    assert.equal(code(applyDeck(doc, [{ kind: 'pane.replace', target: { slide: doc.units[1].id }, pane: 1, body: '### After\n- 300 tickets a month\n' }])), undefined);
  });
  it('replace then replace with the old pane gives the deck back, byte for byte', () => {
    const doc = openDeck(paneDeck(MARKERS));
    const u = doc.units[1].id;
    const old = '<!-- @meta{pane=list} -->\n### What changed\n\n- Services crossed licenses in March\n\n> The mix shift is structural.';
    const r = ok(applyDeck(doc, [{ kind: 'pane.replace', target: { slide: u }, pane: 1, body: '<!-- @meta{pane=list} -->\n### New\n- n' }]));
    assert.equal(ok(applyDeck(r.doc, [{ kind: 'pane.replace', target: { slide: u }, pane: 1, body: old }])).doc.text, doc.text);
  });
  it('replacePane refuses a body that would shift the other pane or the title', () => {
    assert.equal(replacePane(OUTLINE, 0, 'A paragraph only.'), null);
    assert.equal(replacePane(OUTLINE, 5, '### X'), null);
  });
});

describe('applyDeck: pane edits the engine would read differently are refused (the checker, 2026-12-21)', () => {
  it('a layout that keeps its own `###`s is one pane: a lone team-profile is no panes slide, and next to a list it swaps whole', () => {
    const lone = '<!-- @meta{columns} -->\n\n## T\n\n<!-- @meta{pane=team-profile} -->\n### Alice\n- a\n\n### Bob\n- b\n';
    assert.equal(paneCount(lone), 0);
    const doc = openDeck(paneDeck(lone));
    assert.equal(code(applyDeck(doc, [{ kind: 'pane.swap', target: { slide: doc.units[1].id } }])), 'INVALID');
    const mixed = '<!-- @meta{columns} -->\n\n## T\n\n<!-- @meta{pane=list} -->\n### Findings\n- one\n\n<!-- @meta{pane=team-profile} -->\n### Alice\n- a\n\n### Bob\n- b\n';
    assert.equal(paneCount(mixed), 2);
    assert.equal(swapPanes(mixed), '<!-- @meta{columns} -->\n\n## T\n\n<!-- @meta{pane=team-profile} -->\n### Alice\n- a\n\n### Bob\n- b\n\n<!-- @meta{pane=list} -->\n### Findings\n- one\n');
  });
  it('the older `panes:` alias is never edited: only its second pane\'s insight is the slide\'s', () => {
    const legacy = '<!-- panes: columns -->\n\n## Legacy\n\n<!-- pane: list -->\n- a\n\n<!-- pane: list -->\n- b\n\n> **Key insight:** slide wide.\n';
    assert.equal(paneCount(legacy), 2);
    assert.equal(swapPanes(legacy), null);
    assert.equal(replacePane(legacy, 0, '<!-- pane: list -->\n- z'), null);
    const doc = openDeck(paneDeck(legacy));
    const r = applyDeck(doc, [{ kind: 'pane.swap', target: { slide: doc.units[1].id } }]);
    assert.equal(code(r), 'INVALID');
    assert.match((r as Refusal).reason, /cannot write that swap exactly/);
  });
  it('a CRLF deck keeps CRLF: the new pane takes the deck\'s line ending, whatever the body used', () => {
    const crlf = '# Before\r\n\r\n---\r\n\r\n<!-- @meta{columns} -->\r\n\r\n## T\r\n\r\n### A\r\n- a\r\n\r\n### B\r\n- b\r\n\r\n---\r\n\r\n# After\r\n';
    const doc = openDeck(crlf);
    for (const body of ['### B2\n- c', '### B2\r\n- c\r\n']) {
      const r = ok(applyDeck(doc, [{ kind: 'pane.replace', target: { slide: doc.units[1].id }, pane: 1, body }]));
      assert.ok(r.doc.text.includes('### B2\r\n- c\r\n'), JSON.stringify(r.doc.text));
      assert.equal(/[^\r]\n/.test(r.doc.text), false, 'no bare LF');
    }
  });
  it('a body holding a `\\r` that ends no line is refused: the parser reads it as a break this writer does not see', () => {
    const doc = openDeck(paneDeck(OUTLINE));
    const r = applyDeck(doc, [{ kind: 'pane.replace', target: { slide: doc.units[1].id }, pane: 1, body: '### R2\n- c\r\r### Third\r- x' }]);
    assert.equal(code(r), 'INVALID');
    assert.equal(replacePane(OUTLINE, 1, '### R2\r- c'), null);
    // The failing arm: the same body with real line breaks lands.
    assert.notEqual(replacePane(OUTLINE, 1, '### R2\n- c'), null);
  });
  it('a CRLF slide that ends without a newline keeps no stray `\\r` at its end', () => {
    const s = '<!-- @meta{columns} -->\r\n\r\n## T\r\n\r\n### A\r\n- a\r\n\r\n### B\r\n- b';
    assert.equal(replacePane(s, 1, '### B2\n- c'), '<!-- @meta{columns} -->\r\n\r\n## T\r\n\r\n### A\r\n- a\r\n\r\n### B2\r\n- c');
  });
});

describe('applyDeck: pane properties', () => {
  const word = fc.stringMatching(/^[A-Za-z][a-z]{0,7}$/);
  const lines = fc.array(word.map((w) => `- ${w}`), { minLength: 1, maxLength: 3 });
  const pane = fc.record({ marker: fc.boolean(), head: word, body: lines, pill: fc.option(word, { nil: undefined }) });
  const write = (p: { marker: boolean; head: string; body: string[]; pill?: string }, second: boolean) =>
    [p.marker ? '<!-- @meta{pane=list} -->' : null, p.pill !== undefined && (p.marker || second) ? `\`${p.pill}\`` : null, `### ${p.head}`, ...p.body].filter((l) => l !== null).join('\n');
  it('every generated two-pane slide: swap twice is the identity, and the swap moves each pane whole', () => {
    fc.assert(
      fc.property(word, pane, pane, (title, a, b) => {
        const slide = `<!-- @meta{columns} -->\n\n## ${title}\n\n${write(a, false)}\n\n${write(b, true)}\n`;
        fc.pre(paneCount(slide) === 2);
        const s = swapPanes(slide);
        // A `###`-started second pane with a pill cannot go first (the test above): refused, never written.
        if (b.pill !== undefined && !b.marker) return s === null;
        assert.notEqual(s, null, slide);
        assert.equal(swapPanes(s as string), slide);
        assert.equal(s, `<!-- @meta{columns} -->\n\n## ${title}\n\n${write(b, true)}\n\n${write(a, false)}\n`);
        return true;
      }),
      { numRuns: 300 },
    );
  });
  it('a refused pane changeset leaves the deck text as it was', () => {
    fc.assert(
      fc.property(word, (w) => {
        const doc = openDeck(paneDeck(OUTLINE));
        const text = doc.text;
        const r = applyDeck(doc, [{ kind: 'pane.swap', target: { slide: doc.units[1].id } }, { kind: 'pane.replace', target: { slide: doc.units[1].id }, pane: 0, body: `${w} with no heading` }]);
        return !r.ok && r.code === 'INVALID' && r.receipts[0].blocked_by === 1 && doc.text === text;
      }),
    );
  });
});

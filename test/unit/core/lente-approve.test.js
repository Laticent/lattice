/**
 * Unit: approval v2, select and layout over a Lattice deck (engineering/decisions/2026-12-11-lente-deck-state-machine.md
 * §3.2, §3.3, §4; fixtures F14 and F15 of §11), through the adapter `--lens` and the Studio share (lib/core/lente-cut.mjs).
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { approvalHash, approvalHashV2, approvedUnderOldRule, docLensEligibility, emitRegistry, lensMembers, materialize, openDoc, parseLensRegistry } from '@laticent/lente';
import { latticeCutAdapter } from '../../../lib/core/lente-cut.mjs';

const open = (text) => openDoc(latticeCutAdapter, text);
const FRONT = (lens) => `---\npalette: indaco\nlenses:\n  brief: { ${lens} }\n---\n\n`;
const BODY = ['# Cover', '<!-- @meta{lens=brief} -->\n# Revenue\n\nUp 38%.', '# Backstage', '<!-- @meta{lens=brief} -->\n# The ask\n\nFund the pilot.'];
const deck = (lens, body = BODY) => FRONT(lens) + body.join('\n\n---\n\n') + '\n';

/** `lens` approved with v2 over `body`, as Approve writes it now. */
function v2(lens = 'label: Brief, base: none', body = BODY) {
  return deck(`${lens}, approved: "${approvalHashV2(open(deck(lens, body)), 'brief')}"`, body);
}
/** `lens` approved with the legacy hash over `body`, as a deck approved before v2 carries it. */
function legacy(lens = 'label: Brief, base: none', body = BODY) {
  const d = open(deck(lens, body));
  const h = approvalHash(d.units.map((_, i) => d.unitText(i).trim()), d.registry, 'brief', latticeCutAdapter.rules.tags);
  return deck(`${lens}, approved: "${h}"`, body);
}
const status = (text) => docLensEligibility(open(text), 'brief');
const insert = (text, at, slide) => {
  const parts = text.split('\n\n---\n\n');
  parts.splice(at, 0, slide);
  return parts.join('\n\n---\n\n');
};

describe('F14: what drifts a v2 approval, and what does not', () => {
  it('a v2 approval reads approved, and is versioned', () => {
    const text = v2();
    assert.match(text, /approved: "sha256v2:[0-9a-f]{64}"/);
    assert.equal(status(text).status, 'ok');
    assert.deepEqual(status(text).pairs.map((p) => p.index), [1, 3]);
  });

  it('a plain slide inserted ahead of the members keeps it approved (no author index in v2)', () => {
    assert.equal(status(insert(v2(), 1, '# A new plain slide')).status, 'ok');
  });

  it('a slide with `carry` inserted ahead drifts it: what the members inherit changed', () => {
    assert.deepEqual(status(insert(v2(), 1, '<!-- @meta{class=dark, carry} -->\n# Dark from here')), { status: 'unavailable', reason: 'drifted' });
  });

  it('a slide with a <style> block anywhere drifts it: a style reaches every slide', () => {
    assert.deepEqual(status(insert(v2(), 2, '# Styled\n\n<style>section h1 { color: var(--accent) }</style>')), { status: 'unavailable', reason: 'drifted' });
  });

  it('a reorder of members drifts it, and so does a deck setting', () => {
    const parts = v2().split('\n\n---\n\n');
    [parts[1], parts[3]] = [parts[3], parts[1]];
    assert.deepEqual(status(parts.join('\n\n---\n\n')), { status: 'unavailable', reason: 'drifted' });
    assert.deepEqual(status(v2().replace('palette: indaco', 'palette: cuoio')), { status: 'unavailable', reason: 'drifted' });
  });

  it('a link definition a member uses, redefined on another slide, drifts it', () => {
    const body = ['# Cover', '<!-- @meta{lens=brief} -->\n# Revenue\n\nSee [the report][q3].', '# Notes\n\n[q3]: https://example.com/a'];
    const text = v2('label: Brief, base: none', body);
    assert.equal(status(text).status, 'ok');
    assert.deepEqual(status(text.replace('https://example.com/a', 'https://example.com/b')), { status: 'unavailable', reason: 'drifted' });
  });

  it('a legacy approval keeps today\'s behavior: a plain slide inserted ahead drifts it (it binds the author index)', () => {
    const text = legacy();
    assert.equal(status(text).status, 'ok');
    assert.equal(approvedUnderOldRule(open(text), 'brief'), true);
    assert.deepEqual(status(insert(text, 1, '# A new plain slide')), { status: 'unavailable', reason: 'drifted' });
  });

  it('failing arm: a tampered legacy hash does not read approved', () => {
    const text = legacy().replace(/approved: "sha256:([0-9a-f])/, (_, c) => `approved: "sha256:${c === '0' ? '1' : '0'}`);
    assert.deepEqual(status(text), { status: 'unavailable', reason: 'drifted' });
  });
});

describe('F15: a legacy approval does not survive a new field (§4.2)', () => {
  it('select, layout or compose added to an old-approved lens leaves it unavailable until approved again', () => {
    const text = legacy();
    assert.deepEqual(status(text.replace('base: none,', 'base: none, layout: { size: portrait },')), { status: 'unavailable', reason: 'drifted' });
    // A compose names panes; one that names none here (an unreadable entry) is `broken` before the approval is read
    // (test/unit/core/lente-compose.test.js holds a compose that resolves and drifts).
    assert.deepEqual(status(text.replace('base: none,', 'base: none, compose: [x],')), { status: 'unavailable', reason: 'broken' });
    // This deck has no "Results" section, so a select there leaves the lens empty before the approval is read.
    assert.deepEqual(status(text.replace('base: none,', 'base: none, select: { sections: ["Results"] },')), { status: 'unavailable', reason: 'empty' });
  });

  it('approved again with v2, the same lens reads approved', () => {
    assert.equal(status(v2('label: Brief, base: none, layout: { size: portrait }')).status, 'ok');
  });
});

describe('select: sections (§3.2)', () => {
  const body = ['# Cover', '<!-- @meta{layout=divider} -->\n# Results', '# Revenue', '# Margin', '<!-- @meta{layout=divider} -->\n# Risks', '# Churn'];
  const lens = 'label: Results only, base: none, select: { sections: ["Results"] }';

  it('takes every slide of the named section, opener included, in author order', () => {
    assert.deepEqual(lensMembers(open(deck(lens, body)), 'brief'), [1, 2, 3]);
  });

  it('a section title that matches nothing selects nothing (empty, fail closed)', () => {
    assert.deepEqual(status(v2(lens.replace('Results"', 'Nope"'), body)), { status: 'unavailable', reason: 'empty' });
  });

  it('materializes the section alone', () => {
    const r = materialize(open(v2(lens, body)), 'brief');
    assert.equal(r.ok, true);
    assert.match(r.text, /# Results[\s\S]*# Revenue[\s\S]*# Margin/);
    assert.doesNotMatch(r.text, /Cover|Risks|Churn/);
  });
});

describe('layout (§3.3)', () => {
  it('is bound resolved: a lens with no layout of its own binds the deck\'s size, so changing it drifts the lens', () => {
    assert.deepEqual(status(v2().replace('palette: indaco', 'palette: indaco\nsize: portrait')), { status: 'unavailable', reason: 'drifted' });
    // Resolved, not as written: a lens that names the deck's own size hashes the same layout as one that names none.
    const named = open(deck('label: Brief, base: none, layout: { size: default, split: headings }'));
    assert.equal(approvalHashV2(named, 'brief'), approvalHashV2(open(deck('label: Brief, base: none')), 'brief'));
    const other = open(deck('label: Brief, base: none, layout: { size: square }'));
    assert.notEqual(approvalHashV2(other, 'brief'), approvalHashV2(open(deck('label: Brief, base: none')), 'brief'));
  });

  it('the lens deck renders at the lens\'s own size and split', () => {
    const r = materialize(open(v2('label: Brief, base: none, layout: { size: square, split: rule }')), 'brief');
    assert.equal(r.ok, true);
    assert.match(r.text, /^---\npalette: indaco\nsize: square\nsplit: rule\n---\n/);
  });

  it('the registry keeps select and layout through a round trip', () => {
    const reg = parseLensRegistry('lenses:\n  brief: { label: B, base: none, select: { sections: ["Results, Q3", Risks] }, layout: { size: square, split: rule } }');
    const lens = reg.lenses.find((l) => l.id === 'brief');
    assert.deepEqual(lens.select, { sections: ['Results, Q3', 'Risks'] });
    assert.deepEqual(lens.layout, { size: 'square', split: 'rule' });
    assert.deepEqual(parseLensRegistry(emitRegistry(reg)), reg);
  });
});

describe('the committed demo deck stays approved', () => {
  it('examples/lens-export.md: its `board` view verifies under v2, so a change to what v2 hashes must re-approve it', async () => {
    const fs = await import('node:fs');
    const text = fs.readFileSync(new URL('../../../examples/lens-export.md', import.meta.url), 'utf8');
    assert.match(text, /approved: "sha256v2:/);
    assert.equal(docLensEligibility(open(text), 'board').status, 'ok');
  });
});

describe('a section lens on a deck with a hidden divider (the owner, 2026-12-18, event 9c99e86f)', () => {
  // A hidden divider opens no section, so its slides belong to the section before, and a lens naming its title selects
  // nothing (lib/core/section-boundary.mjs; engineering/decisions/2026-12-11-lente-deck-state-machine.md §2.1).
  const front = '---\npalette: indaco\nlenses:\n  a: { label: A, base: none, select: { sections: ["Part 1"] } }\n  b: { label: B, base: none, select: { sections: ["Part 2"] } }\n---\n\n';
  const body = ['<!-- @meta{layout=divider} -->\n\n# Part 1', '## a', '<!-- @meta{layout=divider, hide} -->\n\n# Part 2', '## b', '<!-- @meta{layout=divider} -->\n\n# Part 3', '## c'];
  const d = open(front + body.join('\n\n---\n\n') + '\n');
  it('the section before takes the hidden divider and its slides; the hidden title selects nothing', () => {
    assert.deepEqual(lensMembers(d, 'a', d.registry.lenses.find((l) => l.id === 'a')), [0, 1, 2, 3]);
    assert.deepEqual(lensMembers(d, 'b', d.registry.lenses.find((l) => l.id === 'b')), []);
  });
});

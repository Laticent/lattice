/**
 * Unit: `materialize` through Lattice's cut (lib/core/lente-cut.mjs; docs/src/lib/lente/materialize.ts), the state
 * machine note's §5.2 table row by row, and each of #1853's refusal reasons.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { approvalHash, lensKeep, materialize, openDoc } from '@laticent/lente';
import { cutFrontMatter, keepsFrontMatterKey, latticeCutAdapter, lensPreviewDeck } from '../../../lib/core/lente-cut.mjs';
import { latticeDocAdapter } from '../../../lib/core/lente-host.mjs';

const FRONT = (lens) => `---\nmarp: true\npalette: indaco\nauthor: Ada Slide\ncustom-key: x\nlenses:\n  brief: { ${lens} }\nlens-default: brief\n---\n\n`;
const BODY = [
  '<!-- @meta{layout=title, lens=brief} -->\n# One\n\nSee [the report][q3] and [the plan][plan].\n',
  '<!-- @meta{class=invert, carry} -->\n# Two, out\n\n[q3]: https://example.com/q3 "Q3 report"\n[unused]: https://example.com/x\n\n<style>section { color: red }</style>\n',
  '<!-- @meta{lens=brief} -->\n# Three\n\n[plan]: https://example.com/plan\n',
  '<!-- @meta{lens=brief, hide} -->\n# Four, hidden\n',
  '<!-- @meta{lens=brief} -->\n# Five\n',
].join('\n---\n\n');

/** The deck with `brief` approved over its current content (as the Studio's Approve writes it). */
function approved(body = BODY, extra = 'label: Brief, base: none') {
  const draft = openDoc(latticeCutAdapter, FRONT(extra) + body);
  const slides = draft.units.map((_, i) => draft.unitText(i).trim());
  const h = approvalHash(slides, draft.registry, 'brief', latticeCutAdapter.rules.tags);
  return FRONT(`${extra}, approved: "${h}"`) + body;
}

describe('materialize: the refusal reasons (#1853), fail closed', () => {
  it('unknown, unapproved, drifted, hidden and empty each name themselves', () => {
    assert.deepEqual(materialize(openDoc(latticeCutAdapter, approved()), 'nope'), { ok: false, reason: 'unknown' });
    assert.deepEqual(materialize(openDoc(latticeCutAdapter, FRONT('label: Brief, base: none') + BODY), 'brief'), { ok: false, reason: 'unapproved' });
    const drifted = approved().replace('# Five', '# Five, edited');
    assert.deepEqual(materialize(openDoc(latticeCutAdapter, drifted), 'brief'), { ok: false, reason: 'drifted' });
    assert.deepEqual(materialize(openDoc(latticeCutAdapter, approved(BODY, 'label: Brief, base: none, hidden: true')), 'brief'), { ok: false, reason: 'hidden' });
    const none = BODY.replaceAll('lens=brief', 'lens=other');
    assert.deepEqual(materialize(openDoc(latticeCutAdapter, FRONT('label: Brief, base: none, approved: "sha256:x"') + none), 'brief'), { ok: false, reason: 'empty' });
  });

  it('a single lens whose first member is hidden is empty, not its second member', () => {
    const body = '<!-- @meta{lens=brief, hide} -->\n# A\n\n---\n\n<!-- @meta{lens=brief} -->\n# B\n';
    const deck = approved(body, 'label: Ask, base: none, single: true');
    assert.deepEqual(materialize(openDoc(latticeCutAdapter, deck), 'brief'), { ok: false, reason: 'empty' });
  });

  it('broken: a host without a cut, and a cut that does not re-parse into the lens', () => {
    const deck = approved();
    assert.equal(materialize(openDoc(latticeDocAdapter, deck), 'brief').reason, 'broken');
    const merging = { ...latticeCutAdapter, cut: { cut: (doc, keep) => keep.map((i) => doc.unitText(i)).join('\n') } };
    const r = materialize(openDoc(merging, deck), 'brief');
    assert.equal(r.reason, 'broken');
    assert.match(r.detail, /holds 1 units, the lens 3/);
  });

  it('an approval the Studio wrote (over its trimmed slides) verifies here', () => {
    const doc = openDoc(latticeCutAdapter, approved());
    assert.deepEqual(lensKeep(doc, 'brief'), { ok: true, keep: [0, 2, 4] });
  });
});

describe('materialize: what the lens deck holds (§5.2)', () => {
  const r = materialize(openDoc(latticeCutAdapter, approved()), 'brief');

  it('holds the members in author order, hidden ones out', () => {
    assert.equal(r.ok, true);
    const back = openDoc(latticeCutAdapter, r.text);
    assert.deepEqual(
      back.units.map((_, i) => back.unitText(i).match(/^# .*$/m)[0]),
      ['# One', '# Three', '# Five'],
    );
    assert.doesNotMatch(r.text, /Two, out|Four, hidden/);
  });

  it('writes a removed slide\'s carry record onto the next kept slide, verbatim, and drops its style block', () => {
    const three = r.text.split('\n---\n').find((part) => part.includes('# Three'));
    assert.match(three, /^\s*<!-- @meta\{class=invert, carry\} -->\n\n# Three/);
    assert.doesNotMatch(r.text, /<style>/);
  });

  it('keeps a definition a kept slide uses, wherever it was, and drops the rest', () => {
    assert.match(r.text, /^\[Q3\]: <https:\/\/example\.com\/q3> "Q3 report"$/m);
    assert.match(r.text, /^\[plan\]: https:\/\/example\.com\/plan$/m, 'a kept slide\'s own definition stays as written');
    assert.doesNotMatch(r.text, /unused/);
  });

  it('a carried definition keeps its exact title, backslashes and quotes included (the round trip)', async () => {
    const { boundaryParser } = await import('../../../lib/core/boundary-parser.mjs');
    const title = 'a \\" b \\\\ c (d)';
    const body = `<!-- @meta{lens=brief} -->\n# A\n\nSee [the doc][q].\n\n---\n\n# Out\n\n[q]: https://example.com/a "${title}"\n`;
    const original = {};
    boundaryParser.parse(body, original);
    const out = materialize(openDoc(latticeCutAdapter, approved(body)), 'brief');
    assert.equal(out.ok, true);
    const env = {};
    boundaryParser.parse(out.text.slice(out.text.indexOf('\n---\n', 4) + 5), env);
    assert.deepEqual(env.references.Q, original.references.Q);
  });

  it('a carry record that also hides its own slide carries its class, never the hide (slide-scope keys stay home)', () => {
    const body = '<!-- @meta{lens=brief} -->\n# A\n\n---\n\n<!-- @meta{hide, class=invert, carry} -->\n# Out\n\n---\n\n<!-- @meta{lens=brief} -->\n# C\n';
    const out = materialize(openDoc(latticeCutAdapter, approved(body)), 'brief');
    assert.equal(out.ok, true, out.detail);
    assert.match(out.text, /<!-- @meta\{class=invert, carry\} -->\n\n# C/);
    assert.doesNotMatch(out.text, /hide/);
  });

  it('a carried label keeps its escapes, so the link still finds it (the checker)', async () => {
    const { boundaryParser } = await import('../../../lib/core/boundary-parser.mjs');
    const body = '<!-- @meta{lens=brief} -->\n# A\n\nSee [the doc][a\\]b].\n\n---\n\n# Out\n\n[a\\]b]: https://example.com/x\n';
    const out = materialize(openDoc(latticeCutAdapter, approved(body)), 'brief');
    assert.equal(out.ok, true);
    const env = {};
    const html = boundaryParser.render(out.text.slice(out.text.indexOf('\n---\n', 4) + 5), env);
    assert.match(html, /<a href="https:\/\/example\.com\/x">the doc<\/a>/);
  });

  it('the definition that wins in the full deck wins in the cut: a left-out slide\'s earlier one beats a kept later one', async () => {
    const { boundaryParser } = await import('../../../lib/core/boundary-parser.mjs');
    const body = '# Out\n\n[q]: https://example.com/first\n\n---\n\n<!-- @meta{lens=brief} -->\n# A\n\nSee [it][q].\n\n[q]: https://example.com/second\n';
    const out = materialize(openDoc(latticeCutAdapter, approved(body)), 'brief');
    assert.equal(out.ok, true);
    const html = boundaryParser.render(out.text.slice(out.text.indexOf('\n---\n', 4) + 5), {});
    assert.match(html, /href="https:\/\/example\.com\/first"/);
  });

  it('removes the lens registry, the landing lens, every lens tag and the metadata no export reads; keeps author: (#4148)', () => {
    assert.doesNotMatch(r.text, /lenses:|lens-default|lens=|brief|custom-key/);
    assert.match(r.text, /^---\nmarp: true\npalette: indaco\nauthor: Ada Slide\n---\n/);
  });

  it('a carry record\'s header, footer and lens tag stay behind: they never run on, so they would restyle the kept slide', () => {
    const body = '<!-- @meta{lens=brief} -->\n# A\n\n---\n\n<!-- @meta{class=invert, footer="Out", lens=other, carry} -->\n# B\n\n---\n\n<!-- @meta{footer="Only", carry} -->\n# C\n\n---\n\n<!-- @meta{lens=brief} -->\n# D\n';
    const out = materialize(openDoc(latticeCutAdapter, approved(body)), 'brief');
    assert.equal(out.ok, true);
    assert.match(out.text, /<!-- @meta\{class=invert, carry\} -->\n\n# D/);
    assert.doesNotMatch(out.text, /Out|Only|other/);
  });

  it('a carry record after the last kept slide goes', () => {
    const body = '<!-- @meta{lens=brief} -->\n# A\n\n---\n\n<!-- @meta{class=invert, carry} -->\n# B\n';
    const out = materialize(openDoc(latticeCutAdapter, approved(body)), 'brief');
    assert.equal(out.ok, true);
    assert.doesNotMatch(out.text, /invert/);
  });

});

describe('the front-matter allowlist', () => {
  it('keeps what the engine reads, drops lens and document metadata and custom keys', () => {
    for (const k of ['palette', 'size', 'style', 'footer', 'typography', 'color-mode', 'title', 'math', 'author']) assert.equal(keepsFrontMatterKey(k), true, k);
    for (const k of ['lenses', 'lens-default', 'lens-defaults', 'description', 'keywords', 'url', 'image', 'my-key']) assert.equal(keepsFrontMatterKey(k), false, k);
  });

  it('drops a key with its whole block and keeps a block scalar of a kept key', () => {
    const front = 'palette: indaco\nlenses:\n  brief:\n    label: Brief\nstyle: |\n  section { color: var(--ink) }\nkeywords: board';
    assert.equal(cutFrontMatter(front), 'palette: indaco\nstyle: |\n  section { color: var(--ink) }');
  });

  it('a column-0 block list follows its key, across a comment: kept under plugins:, dropped under a dropped key', () => {
    const front = 'plugins:\n- mermaid\n# the charts too\n- chart-family\nkeywords:\n- secret\npalette: indaco';
    assert.equal(cutFrontMatter(front), 'plugins:\n- mermaid\n- chart-family\npalette: indaco');
  });

  it('keeps only what it recognizes: a quoted key, a comment or a quoted registry at column 0 goes (the checker)', () => {
    const front = 'marp: true\n"author": Ada Secret\n# internal: board-only numbers\ncustom: 1\n\'lenses\': {}';
    assert.equal(cutFrontMatter(front), 'marp: true');
  });
});

describe('the Lenses panel preview (§4.3): the deck --lens ships, before approval', () => {
  it('cuts an unapproved lens to the same text materialize writes once it is approved', () => {
    const shipped = materialize(openDoc(latticeCutAdapter, approved()), 'brief');
    const draft = FRONT('label: Brief, base: none') + BODY;
    const preview = lensPreviewDeck(draft, [0, 2, 4], 5);
    assert.equal(preview.slice(preview.indexOf('\n---\n', 4)), shipped.text.slice(shipped.text.indexOf('\n---\n', 4)));
  });

  it('declines when the caller\'s slides and the cut disagree', () => {
    assert.equal(lensPreviewDeck(FRONT('label: Brief, base: none') + BODY, [0], 4), null);
    assert.equal(lensPreviewDeck(FRONT('label: Brief, base: none') + BODY, [7], 5), null);
  });
});

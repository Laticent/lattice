/**
 * Unit: Compose with derived addresses over a Lattice deck (engineering/decisions/2026-12-11-lente-deck-state-machine.md
 * §3.4, §14 slice 9), through the adapter `--lens` and the Studio share (lib/core/lente-cut.mjs). The slice's proofs, one
 * block each: drift on a source pane edit; `broken` on an address that names no pane or two; the address survives a move
 * and is rewritten at re-approve after a retitle; the output re-parse holds.
 */

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import {
  addressOf,
  approvalHash,
  approvalHashV2,
  composePlan,
  docLensEligibility,
  emitCompose,
  followCompose,
  lensKind,
  materialize,
  openDoc,
  parseCompose,
  pinCompose,
  validateRegistry,
} from '@laticent/lente';
import { composedSlide, latticeCutAdapter } from '../../../lib/core/lente-cut.mjs';

const open = (text) => openDoc(latticeCutAdapter, text);
const REVENUE = '<!-- @meta{columns} -->\n## Q3 revenue\n\n### Revenue by line\n- Cloud 62%\n- Services 38%\n\n### Margin\n- 41%, up 3 points';
const CHURN = '<!-- @meta{columns} -->\n## Churn by cohort\n\n<!-- @meta{pane=list, title=Retention by month} -->\n\n- Month 1: 94%\n- Month 6: 81%\n\n### Cohorts\n- 2026 Q1 holds best';
const BODY = [
  '<!-- @meta{lens=recap} -->\n# Cover',
  '<!-- @meta{layout=divider} -->\n# Results',
  REVENUE,
  '<!-- @meta{layout=divider} -->\n# Risks',
  CHURN,
  '<!-- @meta{lens=recap} -->\n# The ask\n\nFund the pilot.',
];
const COMPOSE = (a = 'Q3 revenue › Revenue by line', b = 'Risks › Churn by cohort › Retention by month', at = 'end') =>
  `[{ title: "Where we landed", panes: [${JSON.stringify(a)}, ${JSON.stringify(b)}], at: ${at} }]`;
const deck = (lens, body = BODY) => `---\npalette: indaco\nlenses:\n  recap: { ${lens} }\n---\n\n${body.join('\n\n---\n\n')}\n`;
const LENS = (compose = COMPOSE(), extra = '') => `label: Recap, base: none${extra}, compose: ${compose}`;
/** `recap` approved with v2 over `body`, as Approve writes it. */
const approved = (lens = LENS(), body = BODY) => deck(`${lens}, approved: "${approvalHashV2(open(deck(lens, body)), 'recap')}"`, body);
const status = (text) => docLensEligibility(open(text), 'recap');
/** The slides of a deck's text, past its front matter. */
const slidesOf = (text) => text.slice(text.indexOf('\n---\n', 4) + 5).split(/\n---\n/);
const headings = (text) => slidesOf(text).map((s) => (/^#{1,2} (.+)$/m.exec(s) ?? [])[1]);

describe('parseCompose: the record as written', () => {
  it('reads the title, two pane addresses and `at`, and refuses what it cannot place', () => {
    const r = parseCompose(COMPOSE('A › B', 'C › D', '{ after: "Cover" }'));
    assert.deepEqual(r, { ok: true, slides: [{ title: 'Where we landed', panes: ['A › B', 'C › D'], at: { after: 'Cover' } }] });
    assert.deepEqual(parseCompose(emitCompose(r.slides)), r, 'emit then parse is the identity');
    assert.match(parseCompose('[{ title: "One", panes: ["A › B"] }]').detail, /names 1 panes; a composed slide holds two/);
    assert.match(parseCompose('[{ panes: ["A › B", "C › D"] }]').detail, /has no title/);
    assert.match(parseCompose('{ title: x }').detail, /not a list/);
    assert.deepEqual(parseCompose(undefined), { ok: true, slides: [] });
  });
});

describe('materialize: the composed slide is written, and the re-parse holds', () => {
  it('a `columns` slide under the composed title, with both panes as their sources wrote them, at the end', () => {
    const r = materialize(open(approved()), 'recap');
    assert.equal(r.ok, true, JSON.stringify(r));
    const slides = slidesOf(r.text);
    assert.equal(slides.length, 3, 'Cover, The ask, and the composed slide');
    const last = slides.at(-1);
    assert.match(last, /<!-- @meta\{columns\} -->\n\n## Where we landed/);
    assert.match(last, /### Revenue by line\n- Cloud 62%\n- Services 38%/);
    assert.match(last, /<!-- @meta\{pane=list, title=Retention by month\} -->\n\n- Month 1: 94%/);
    assert.doesNotMatch(last, /Margin|Cohorts/, 'only the two named panes');
    assert.doesNotMatch(r.text, /# Results|# Risks|Q3 revenue/, 'the source slides stay out');
  });

  it('`at: { after }` places it after that slide, whether the lens keeps the slide or not', () => {
    const r = materialize(open(approved(LENS(COMPOSE(undefined, undefined, '{ after: "Cover" }')))), 'recap');
    assert.equal(r.ok, true);
    assert.deepEqual(headings(r.text), ['Cover', 'Where we landed', 'The ask']);
    const gone = materialize(open(approved(LENS(COMPOSE(undefined, undefined, '{ after: "Q3 revenue" }')))), 'recap');
    assert.deepEqual(headings(gone.text), ['Cover', 'Where we landed', 'The ask']);
  });

  it('a title that looks like Markdown stays one line of plain text, so the re-parse still holds one slide', () => {
    const hostile = '[{ title: "x --> <!-- @meta{lens=recap} --> [a](b) `c` *d* ## e", panes: ["Q3 revenue › Revenue by line", "Risks › Churn by cohort › Retention by month"] }]';
    const r = materialize(open(approved(LENS(hostile))), 'recap');
    assert.equal(r.ok, true, JSON.stringify(r));
    const title = /^## (.+)$/m.exec(slidesOf(r.text).at(-1))[1];
    assert.equal(title, String.raw`x \-\-\> \<\!\-\- \@meta\{lens\=recap\} \-\-\> \[a\]\(b\) \`c\` \*d\* \#\# e`);
  });

  it('composedSlide is what the cut writes, so the Lenses preview and `--lens` show one slide', () => {
    const doc = open(approved());
    const plan = composePlan(doc, doc.registry.lenses.find((l) => l.id === 'recap'));
    assert.equal(plan.ok, true);
    assert.ok(materialize(doc, 'recap').text.includes(composedSlide(doc, plan.slides[0]).trim()));
  });
});

describe('drift: the approval binds what each address resolved to', () => {
  it('an edit to a source pane drifts the lens; an edit to the pane it did not take does not', () => {
    const text = approved();
    assert.equal(status(text).status, 'ok');
    assert.deepEqual(status(text.replace('Cloud 62%', 'Cloud 64%')), { status: 'unavailable', reason: 'drifted' });
    assert.equal(status(text.replace('41%, up 3 points', '42%, up 4 points')).status, 'ok', 'Margin is not composed');
  });

  it('a lens approved before it composed drifts once it composes (failing arm: the same record, no compose)', () => {
    const plain = approved('label: Recap, base: none');
    assert.equal(status(plain).status, 'ok');
    const composed = plain.replace('base: none,', `base: none, compose: ${COMPOSE()},`);
    assert.deepEqual(status(composed), { status: 'unavailable', reason: 'drifted' });
  });
});

describe('a composed slide reaches no further than its panes, and the approval binds what reaches it (the #4136 review)', () => {
  const CARRY = '<!-- @meta{class=dark, carry} -->\n# Appendix';
  it('a carry record outside the lens, before where it lands, drifts the lens (failing arm: a plain slide does not)', () => {
    const text = approved();
    assert.equal(status(text).status, 'ok');
    const add = (slide) => text.replace('# The ask\n\nFund the pilot.\n', `# The ask\n\nFund the pilot.\n\n---\n\n${slide}\n`);
    assert.equal(status(add('# Appendix')).status, 'ok');
    assert.deepEqual(status(add(CARRY)), { status: 'unavailable', reason: 'drifted' });
  });

  it('a move of the slide its `at` names, past a kept slide, reorders the lens and drifts it', () => {
    const lens = LENS(COMPOSE(undefined, undefined, '{ after: "Results" }'));
    const text = approved(lens);
    assert.equal(status(text).status, 'ok');
    const moved = [BODY[0], BODY[5], BODY[1], REVENUE, BODY[3], CHURN];
    assert.deepEqual(status(text.replace(BODY.join('\n\n---\n\n'), moved.join('\n\n---\n\n'))), { status: 'unavailable', reason: 'drifted' });
  });

  it('a carry record inside a pane holds on the composed slide but does not run on to kept slides', () => {
    const pane = '<!-- @meta{columns} -->\n## Q3\n\n### A\n- a1\n\n### B\n- b1\n\n<!-- @meta{columns, class=dark, carry} -->';
    const body = ['<!-- @meta{lens=recap} -->\n# Cover', '<!-- @meta{lens=recap} -->\n# Middle', pane, '<!-- @meta{lens=recap} -->\n# After'];
    const out = materialize(open(approved(LENS('[{ title: "C", panes: ["Q3 › A", "Q3 › B"], at: { after: "Cover" } }]'), body)), 'recap');
    assert.equal(out.ok, true);
    const slides = slidesOf(out.text);
    assert.doesNotMatch(slides.find((x) => x.includes('# Middle')), /dark/, 'Middle, before the source slide, stays as the source draws it');
    assert.match(slides.find((x) => x.includes('# After')), /class=dark, carry/, 'After, past it, still takes the carry, as in the source');
    assert.match(out.text, /<!-- @meta\{columns, class=dark\} -->/, 'the composed slide keeps the setting');
  });

  it('a link definition inside a pane is not copied, so a kept slide keeps the link its source resolves', () => {
    const pane = '<!-- @meta{columns} -->\n## Q3\n\n### A\n- a1\n\n### B\n- see [x]\n\n[x]: https://b.example/';
    const links = '<!-- @meta{lens=recap} -->\n# Links\n\nSee [the report][x].\n\n[x]: https://a.example/';
    const body = ['<!-- @meta{lens=recap} -->\n# Cover', links, pane];
    const out = materialize(open(approved(LENS('[{ title: "C", panes: ["Q3 › A", "Q3 › B"], at: { after: "Cover" } }]'), body)), 'recap');
    assert.equal(out.ok, true);
    assert.doesNotMatch(out.text, /b\.example/);
    assert.match(out.text, /\[x\]: https:\/\/a\.example\//);
  });

  it('a reference link in a composed pane binds its winning definition, and the reader file renders it as a link', () => {
    // The pane's link now renders (test/unit/core/panes.test.js, the reference-link tests), so what it points at is part of what the
    // owner approved: its definition lives on a slide outside the lens, and the cut carries it to the reader's file.
    const pane = '<!-- @meta{columns} -->\n## Q3\n\n### A\n- a1\n\n### B\n- See [the report][x].';
    const body = ['<!-- @meta{lens=recap} -->\n# Cover', pane, '# Notes\n\n[x]: https://a.example/report'];
    const lens = LENS('[{ title: "C", panes: ["Q3 › A", "Q3 › B"], at: { after: "Cover" } }]');
    const text = approved(lens, body);
    assert.equal(status(text).status, 'ok');
    assert.deepEqual(status(text.replace('https://a.example/report', 'https://b.example/report')), { status: 'unavailable', reason: 'drifted' }, 'a new target drifts it');
    assert.equal(status(text.replace('# Notes', '# Notes, renamed')).status, 'ok', 'failing arm: an edit beside the definition does not');
    const out = materialize(open(text), 'recap');
    assert.equal(out.ok, true);
    assert.match(out.text, /^\[x\]: <?https:\/\/a\.example\/report>?$/im, 'the cut carries the definition (its label as markdown-it normalizes it)');
    const { createEngine } = createRequire(import.meta.url)('../../../lib/engine');
    assert.match(createEngine().render(out.text).html, /<a href="https:\/\/a\.example\/report"[^>]*>the report<\/a>/);
  });

  it('an `at` address of three parts names no slide: never its first part', () => {
    const doc = open(deck(LENS(COMPOSE(undefined, undefined, '{ after: "Results › Nowhere › at all" }'))));
    assert.match(composePlan(doc, parseLensOf(deck(LENS(COMPOSE(undefined, undefined, '{ after: "Results › Nowhere › at all" }'))))).detail, /names no slide/);
  });

  it('a legacy approval on a lens that composes and resolves reads drifted: approve again', () => {
    const plain = 'label: Recap, base: none';
    const d = open(deck(plain));
    const h = approvalHash(d.units.map((_, i) => d.unitText(i).trim()), d.registry, 'recap', latticeCutAdapter.rules.tags);
    assert.equal(status(deck(`${plain}, approved: "${h}"`)).status, 'ok');
    assert.deepEqual(status(deck(`${plain}, compose: ${COMPOSE()}, approved: "${h}"`)), { status: 'unavailable', reason: 'drifted' });
  });
});

describe('broken: an address names exactly one pane, or the lens fails closed', () => {
  it('no pane: a typo, a deleted source, a renamed pane', () => {
    assert.deepEqual(status(approved(LENS(COMPOSE('Q3 revenue › Revenue by lin')))), { status: 'unavailable', reason: 'broken' });
    const gone = BODY.filter((s) => s !== REVENUE);
    assert.deepEqual(status(approved(LENS(), gone)), { status: 'unavailable', reason: 'broken' });
    assert.match(composePlan(open(deck(LENS(), gone)), parseLensOf(deck(LENS(), gone))).detail, /names no pane/);
  });

  it('two panes: the same slide title in two sections, until the section title is written in', () => {
    const twin = [...BODY, '<!-- @meta{layout=divider} -->\n# Appendix', REVENUE];
    const doc = open(deck(LENS(COMPOSE('Q3 revenue › Revenue by line')), twin));
    assert.match(composePlan(doc, parseLensOf(deck(LENS(COMPOSE('Q3 revenue › Revenue by line')), twin))).detail, /names 2 panes; add the section title/);
    assert.deepEqual(status(approved(LENS(COMPOSE('Q3 revenue › Revenue by line')), twin)), { status: 'unavailable', reason: 'broken' });
    assert.equal(status(approved(LENS(COMPOSE('Results › Q3 revenue › Revenue by line')), twin)).status, 'ok');
    assert.equal(addressOf(doc, 2, 0), 'Results › Q3 revenue › Revenue by line', 'the shortest address that is unique');
    assert.equal(addressOf(open(approved()), 2, 0), 'Q3 revenue › Revenue by line');
  });

  it('materialize refuses a broken lens rather than write a deck without the slide', () => {
    assert.deepEqual(materialize(open(approved(LENS(COMPOSE('Nowhere › At all')))), 'recap'), { ok: false, reason: 'broken' });
  });
});

describe('a move, a retitle, and the Approve that follows', () => {
  it('the address survives a move of its source slide: the lens stays approved', () => {
    const text = approved();
    const moved = [BODY[0], BODY[1], BODY[3], CHURN, REVENUE, BODY[5]];
    // REVENUE now sits in the Risks section: its address names no section, so it still names one pane.
    assert.equal(status(text.replace(BODY.join('\n\n---\n\n'), moved.join('\n\n---\n\n'))).status, 'ok');
  });

  it('a retitle breaks the pointer; the session follows the slide by id and Approve writes the new address', () => {
    const text = approved();
    const before = open(text);
    const pins = pinCompose(before, before.registry.lenses.find((l) => l.id === 'recap'));
    const retitled = text.replace('## Q3 revenue', '## Third-quarter revenue');
    // The Studio advances one Doc by typing, so ids carry across the edit.
    const after = before.type(retitled).doc;
    assert.deepEqual(docLensEligibility(after, 'recap'), { status: 'unavailable', reason: 'broken' });
    const lens = after.registry.lenses.find((l) => l.id === 'recap');
    const next = followCompose(after, lens, pins);
    assert.match(next, /"Third-quarter revenue › Revenue by line"/);
    assert.match(next, /"Risks › Churn by cohort › Retention by month"/, 'an address that still resolves is left as written');
    const rewritten = { ...lens, compose: next };
    assert.equal(composePlan(after, rewritten).ok, true);
    // Failing arm: without the pins (a hand edit outside the session) nothing can be followed.
    assert.equal(followCompose(after, lens, new Map()), null);
  });
});

describe('a rung cannot compose (§3.4)', () => {
  it('a lens written as a rung that composes is a cut, and validation says so', () => {
    const doc = open(deck(LENS(COMPOSE(), ', kind: rung')));
    const lens = doc.registry.lenses.find((l) => l.id === 'recap');
    assert.equal(lensKind(lens), 'cut');
    assert.equal(lensKind({ ...lens, compose: undefined }), 'rung', 'failing arm: the same rung without compose');
    const slides = doc.units.map((_, i) => doc.unitText(i));
    assert.ok(validateRegistry(slides, doc.registry).some((d) => d.code === 'rung-composes' && d.lensId === 'recap'));
  });
});

/** The `recap` lens record of `text`. */
function parseLensOf(text) {
  return open(text).registry.lenses.find((l) => l.id === 'recap');
}

describe('the committed demo deck stays approved', () => {
  it('examples/lens-compose.md: `recap` verifies and materializes with its composed slide after Cover', async () => {
    const fs = await import('node:fs');
    const text = fs.readFileSync(new URL('../../../examples/lens-compose.md', import.meta.url), 'utf8');
    assert.equal(docLensEligibility(open(text), 'recap').status, 'ok');
    const r = materialize(open(text), 'recap');
    assert.equal(r.ok, true);
    assert.equal(headings(r.text)[1], String.raw`Revenue grew\; month\-6 retention is the risk\.`);
  });
});

describe('previewLens: the reader file before approval (§4.3)', () => {
  it('an unapproved view that composes previews with its composed slide; materialize still refuses it', async () => {
    const { previewLens } = await import('@laticent/lente');
    const draft = open(deck(LENS()));
    assert.deepEqual(materialize(draft, 'recap'), { ok: false, reason: 'unapproved' });
    const r = previewLens(draft, 'recap');
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(headings(r.text), ['Cover', 'The ask', 'Where we landed']);
    assert.equal(r.text, materialize(open(approved()), 'recap').text, 'byte for byte the file Approve then ships (the cut drops the lenses block)');
  });

  it('a broken compose, an unknown view and an empty one have no file to show', async () => {
    const { previewLens } = await import('@laticent/lente');
    assert.deepEqual(previewLens(open(deck(LENS(COMPOSE('Nowhere › At all')))), 'recap'), { ok: false, reason: 'broken' });
    assert.deepEqual(previewLens(open(deck(LENS())), 'nope'), { ok: false, reason: 'unknown' });
    assert.deepEqual(previewLens(open(deck(LENS(), BODY.map((s) => s.replace('lens=recap', 'lens=other')))), 'recap'), { ok: false, reason: 'empty' });
  });
});

/**
 * Lint, render, narration and export agree on a deck's pages (#3528 acceptance item 2; F11 of
 * engineering/decisions/2026-12-11-lente-deck-state-machine.md §11, the deck of §6; the plan's PR 1,
 * engineering/decisions/2026-12-21-lente-code-complete-plan.md §2).
 *
 * THE DECK. Six written slides: a heading split (slide 2 has two `##`), two hidden slides (4 and 5), and a panes slide
 * (6) whose pair fits side by side at 16:9 and splits on a portrait deck. Lente's `pages` view, with the pane rule the
 * Studio and the CLI pass as `pieces`, counts 5 pages at 16:9 and 6 at portrait.
 *
 * WHAT HOLDS. At both sizes, through the real CLI: the PDF has that many pages; `--captions` writes that many per-page
 * tracks; the exported HTML shows that many sections. The linter names a slide by Lente's written number.
 *
 * KNOWN, one disagreement the plan's PR 4 fixes: `pageOf` reads a stamp as the engine's (hidden slides counted), but the
 * exported HTML drops hidden slides and stamps the rest 1..N, so a stamp after a hidden slide maps to the wrong page.
 * The test fails when it STOPS disagreeing, so PR 4 turns this arm into an equality and deletes this note.
 *
 * Integration tier: four CLI runs, a browser for the PDF. No clock, no network, no randomness (HARD RULE #32).
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const TIMEOUT = 900000;
const lintCore = require(path.join(ROOT, 'lib/authoring/lint-core.js'));
const vocab = require(path.join(ROOT, 'lib/authoring/lint.js')).buildVocab();

const deck = (size) => `---
size: ${size}
---

# One

Opening line for the room.

---

## Two, part A

First half of the second slide.

## Two, part B

Second half of the second slide.

---

# Three

The middle of the story.

---

<!-- @meta{hide} -->

# Four

Hidden from the room.

---

<!-- @meta{hide} -->

# Five

Also hidden.

---

## Q3 pipeline by region

<!-- @meta{pane=list} -->

- EMEA leads the quarter
- APAC holds steady

<!-- @meta{pane=table} -->

| Region | Q2 | Q3 |
|---|---|---|
| EMEA | 4.1 | 4.8 |
| APAC | 3.0 | 3.1 |
`;

/** The pane rule as the Studio and the CLI pass it: a panes slide the engine splits at this deck's size is two pieces. */
const piecesFor = (text) => (unit) => (lintCore.paneSplitLine(unit, text) >= 0 ? 2 : 1);
const ref = (p) => `${p.slide}/${p.part}/${p.piece}`;

let lente;
let dir;
before(async () => {
  lente = { ...(await import(path.join(ROOT, 'lib/core/lente-host.mjs'))), ...(await import('@laticent/lente')) };
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-lente-agree-'));
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

function cli(src, out, ...args) {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'lattice.js'), src, out, '-q', ...args], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT });
  assert.equal(res.status, 0, `lattice ${path.basename(out)} failed:\n${res.stderr}`);
}

for (const [size, slug, want] of [['16:9', 'wide', 5], ['portrait', 'portrait', 6]]) {
  describe(`the §6 deck at ${size}`, () => {
    const text = deck(size);
    const src = () => path.join(dir, `${slug}.md`);
    let doc;
    let ps;
    before(() => {
      fs.writeFileSync(src(), text);
      doc = lente.openDeck(text);
      ps = lente.pages(doc, { pieces: piecesFor(text) });
    });

    test(`Lente counts ${want} pages`, () => {
      assert.equal(doc.units.length, 6);
      assert.equal(ps.length, want);
    });

    test('the PDF has as many pages, and the captions as many tracks', { timeout: TIMEOUT }, async () => {
      const pdf = path.join(dir, `${slug}.pdf`);
      cli(src(), pdf, '--captions');
      const { PDFDocument } = require('pdf-lib');
      assert.equal((await PDFDocument.load(fs.readFileSync(pdf))).getPageCount(), ps.length);
      const tracks = fs.readdirSync(dir).filter((f) => new RegExp(`^${slug}\\.\\d+\\.vtt$`).test(f));
      assert.equal(tracks.length, ps.length);
    });

    test('the exported HTML shows as many sections; KNOWN: pageOf misreads its stamps after a hidden slide', { timeout: TIMEOUT }, () => {
      const html = path.join(dir, `${slug}.html`);
      cli(src(), html);
      const sections = (fs.readFileSync(html, 'utf8').match(/<section\b[^>]*\bdata-lattice-slide="[^"]*"[^>]*>/g) || []).filter((s) => !/\sdata-lattice-hidden\b/.test(s));
      assert.equal(sections.length, ps.length);
      const stamps = sections.map((s) => /data-lattice-slide="([^"]*)"/.exec(s)[1]);
      const mapped = stamps.map((st) => lente.pageOf(doc, st, { pieces: piecesFor(text) }));
      // The pages before the first hidden slide agree.
      assert.deepEqual(mapped.slice(0, 4).map(ref), ps.slice(0, 4).map(ref));
      // KNOWN (the plan's PR 4): the export stamps shown pages 1..N, and pageOf reads stamp N as the engine's Nth slide,
      // hidden ones counted, so each page after the hidden slides maps onto a hidden slide ("Four", then "Five"). This
      // pins the diagnosis: a partial fix or a null breaks it. Fixed, these refs equal `ps.slice(4)`.
      const titleOf = (m) => /# (\w+)/.exec(doc.unitText(doc.indexOf(m.slide)))[1];
      assert.deepEqual(mapped.slice(4).map((m) => m && m.hidden && titleOf(m)), ['Four', 'Five'].slice(0, ps.length - 4), 'pageOf changed: if it now reads the export, make this an equality with ps.slice(4) and delete the KNOWN note');
    });

    test("the linter names a slide by Lente's written number", () => {
      const marked = text.replace('## Q3 pipeline by region', '## Q3 pipeline by region\n\n<!-- @meta{nonsense-field=1} -->');
      const findings = lintCore.lintTextWith(marked, vocab).filter((f) => f.classToken === 'meta-unknown-key');
      assert.equal(findings.length, 1);
      const panes = lente.openDeck(marked).units.findIndex((u) => /Q3 pipeline/.test(marked.slice(u.from, u.end)));
      assert.equal(findings[0].slide, panes + 1);
    });

    // The failing arm (HARD RULE #34): without the pane rule, Lente counts the panes slide whole, which the portrait
    // export does not; the agreement above depends on the rule, not on luck.
    test('failing arm: with no pane rule, Lente differs from the export where the panes split', () => {
      const whole = lente.pages(doc).length;
      if (size === 'portrait') assert.equal(whole, ps.length - 1);
      else assert.equal(whole, ps.length);
    });
  });
}

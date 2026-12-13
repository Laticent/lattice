/**
 * The export to Marp's bridge (engineering/decisions/2026-10-17-meta-record.md §7, step 4):
 *   · `withMarpDirectivesOnly` removes a comment of Lattice-only directives, which Marp would show as a speaker note;
 *   · `recordsToComments` reports a record field it leaves out rather than truncate;
 *   · both producers run the one pass list (`MARP_PASSES`) in order.
 * The Marp behavior itself (which comments become notes) was measured with `@marp-team/marp-core` and marp-cli; the
 * PR body carries that run. These pins hold what this repo controls.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { MARP_DIRECTIVE_KEYS, MARP_PASSES, withMarpDirectivesOnly } = require('../../../lib/export/marp-directives.js');

const ROOT = path.join(__dirname, '..', '..', '..');

test('a comment of Lattice-only keys goes, its lines left blank; one with a Marp key, a note and code stay', () => {
  const deck = [
    '---', 'marp: true', '---', '',
    '<!-- _class: kpi -->', '<!-- _focusSteps: 3 -->', '', '<!-- _build -->', '', '# A', '',
    '<!-- _track: x', '_class: lead -->', '', '```', '<!-- _build -->', '```', '', '<!-- a note -->', '',
  ].join('\n');
  const { markdown, dropped } = withMarpDirectivesOnly(deck);
  assert.deepEqual(dropped, ['focusSteps', 'build']);
  assert.equal(markdown.split('\n').length, deck.split('\n').length, 'no line moves');
  assert.doesNotMatch(markdown, /^<!-- _focusSteps/m);
  assert.doesNotMatch(markdown.split('```')[0], /_build/);
  for (const kept of ['<!-- _class: kpi -->', '<!-- _track: x\n_class: lead -->', '```\n<!-- _build -->\n```', '<!-- a note -->']) assert.ok(markdown.includes(kept), kept);
});

test('a nested directive and a `hide:` note are left as written (the checker and the red team, 2026-11-11)', () => {
  const quote = '> a\n> <!-- _build -->\n> b\n';
  assert.equal(withMarpDirectivesOnly(quote).markdown, quote);
  const list = '- a\n- <!-- _build -->\n- c\n';
  assert.equal(withMarpDirectivesOnly(list).markdown, list);
  const note = '# A\n\n<!-- hide: when presenting to the board, skip -->\n';
  assert.equal(withMarpDirectivesOnly(note).markdown, note);
});

test('the bundle keeps the hide bake\'s `_hide`, so a @meta{hide} slide stays out of it, and an old `<!-- hide -->` hides nothing (#4137)', async () => {
  // The bundle's own hide reads `<!-- _hide: true -->` (lib/export/marp-bundle-html.js): dropping it here showed every
  // hidden slide in the bundle. Only `@meta{hide}` hides a slide, on every surface (the owner, command center events
  // 567efc2a and 8ea9c378): an old comment reaches Marp as nothing.
  for (const v of ['true', 'false']) assert.deepEqual(withMarpDirectivesOnly(`# A\n\n<!-- _hide: ${v} -->\n`), { markdown: `# A\n\n<!-- _hide: ${v} -->\n`, dropped: [] });
  const { recordsToComments } = await import('../../../lib/core/meta-door.mjs');
  const { withoutLegacySettings } = await import('../../../lib/core/without-legacy-settings.mjs');
  const { bakeHidden, bakeSplits, stripPaneMarkers } = require('../../../lib/core/bake-splits');
  const deck = '---\ntheme: indaco\n---\n\n# A\n\n---\n\n<!-- hide -->\n\n# B, old comment\n\n---\n\n<!-- @meta{hide} -->\n\n# C, record\n\n---\n\n# D\n';
  const out = withMarpDirectivesOnly(bakeHidden(stripPaneMarkers(bakeSplits(recordsToComments(withoutLegacySettings(deck), []))))).markdown;
  const slides = out.split('\n---\n');
  assert.match(slides.find((x) => x.includes('# C, record')), /<!-- _hide: true -->/);
  assert.doesNotMatch(slides.find((x) => x.includes('# B, old comment')), /hide/);
});

test('a deck with nothing to remove comes back byte for byte, and the front matter is never read', () => {
  const deck = '---\nmarp: true\nfocus: x\n---\n\n<!-- _class: kpi -->\n\n# A\n';
  assert.equal(withMarpDirectivesOnly(deck).markdown, deck);
  assert.ok(MARP_DIRECTIVE_KEYS.has('class') && !MARP_DIRECTIVE_KEYS.has('focusSteps'));
});

test('a record field holding `-->` is left out and reported with its line, never written truncated (§7 meta-comment-unsafe)', async () => {
  const { recordsToComments } = await import('../../../lib/core/meta-door.mjs');
  const report = [];
  // Written with the authored escape (`--\>`, record note §10): a raw `-->` would end the comment itself.
  const out = recordsToComments('# A\n\n<!-- @meta{layout=kpi, footer="a --\\> b"} -->\n', report);
  assert.equal(out, '# A\n\n<!-- _class: kpi -->\n');
  assert.deepEqual(report.map((d) => [d.code, d.line]), [['meta-comment-unsafe', 3]]);
  // A record holds no note (engineering/decisions/2026-11-20-four-notes.md N4): a retired `note=` field is reported and
  // dropped, never written to Marp as a speaker note.
  const noteReport = [];
  assert.equal(recordsToComments('<!-- @meta{note="a --\\> b"} -->\n', noteReport), '\n');
  assert.deepEqual(noteReport.map((d) => [d.code, d.line]), [['meta-note-field', 1]]);
  // A note may hold one: `notesToMarp` writes it `-- >`, which ends nothing.
  const { notesToMarp } = require('../../../lib/authoring/notes-core.js');
  assert.equal(notesToMarp('<!-- @note{a --\\> b} -->\n'), '<!-- a -- > b -->\n');
});

test('both Marp producers run the one pass list, in order (record note §7: one compile, first, in both producers)', () => {
  for (const rel of ['tools/export-marp.js', 'docs/src/components/studio/export/deck-export.js']) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    // The CALL sites (`name(`, `marp.name(`, the Studio's `nameOrSame(`), outside comments. Each producer writes one
    // pass per statement, so source order is run order; the last two nest (`withRuntimeScriptsReport(withSlideOnlySpotted(`).
    // A nested pass would read backward here, which is why the producers do not nest.
    const body = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const calls = MARP_PASSES.slice(0, -1).map((name) => {
      const m = [...body.matchAll(new RegExp(`(?<!\\w)${name}(?:OrSame)?\\(`, 'g'))];
      assert.ok(m.length, `${rel} never calls ${name}`);
      // The LAST call is the pass: an earlier one is a pre-check on a copy (`everySlideHidden(appendAutoGlossary(src))`).
      return m[m.length - 1].index;
    });
    for (let i = 1; i < calls.length; i++) assert.ok(calls[i] > calls[i - 1], `${rel}: ${MARP_PASSES[i]} must run after ${MARP_PASSES[i - 1]}`);
    assert.match(body, /withRuntimeScriptsReport\(\s*withSlideOnlySpotted\(/, `${rel}: withRuntimeScriptsReport takes what withSlideOnlySpotted wrote`);
  }
});

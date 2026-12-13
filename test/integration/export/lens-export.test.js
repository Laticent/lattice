/**
 * Integration: `lattice <deck> <out> --lens <id>` (#1853), through the real CLI, and #2053's two cases against the full
 * deck (engineering/decisions/2026-12-11-lente-deck-state-machine.md §5.2, §12).
 *
 * The deck has five slides; the lens `brief` drops slides 2 and 3 (`-brief` on a `base: all` lens). Slide 4 becomes
 * the lens deck's slide 2, so CSS counting to `section:nth-of-type(2)` lands on a different slide once they are gone.
 *   - case 1 (#2053): a sentence hidden in the deck the author previews would show in the sent file;
 *   - case 2 (#2053): a confidential mark drawn by `::after` would disappear from the sent file.
 * Each must refuse the export, naming the page; a deck whose CSS selects by class must export, with the dropped slides
 * absent from the file. Slow tier: it spawns the CLI and Chromium.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runNodeSync, EXPORT_WATCH } = require('../../helpers/spawn-progress');

const ROOT = path.join(__dirname, '..', '..', '..');
const CLI = path.join(ROOT, 'lattice.js');

const SLIDES = [
  '# Board summary\n\nWhere the quarter landed.',
  '<!-- @meta{lens=-brief} -->\n# Backstage\n\nNot for the board.',
  '<!-- @meta{lens=-brief} -->\n# Rehearsal\n\nAlso not for the board.',
  '<!-- @meta{class=hushed} -->\n# Revenue\n\nThe sentence the author keeps hidden.',
  '# Close\n\nNext steps.',
];

/** A deck with `css` in a style block and the lens `brief` approved over its content (v2), as the Studio's Approve writes it. */
async function deck(css) {
  const { approvalHashV2, openDoc } = await import('@laticent/lente');
  const { latticeCutAdapter } = await import('../../../lib/core/lente-cut.mjs');
  const body = `<style>\n${css}\n</style>\n\n${SLIDES.join('\n\n---\n\n')}\n`;
  const front = (extra) => `---\ntheme: indaco\nlenses:\n  brief: { label: For the board, base: all${extra} }\n---\n\n`;
  const draft = openDoc(latticeCutAdapter, front('') + body);
  // As the Studio's Approve writes it now: approval v2 (the state machine note §4.2).
  const h = approvalHashV2(draft, 'brief');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-lens-'));
  const file = path.join(dir, 'deck.md');
  fs.writeFileSync(file, front(`, approved: "${h}"`) + body);
  return { file, dir };
}

function exportLens(file, out, lens = 'brief') {
  return runNodeSync(CLI, [file, out, '--lens', lens], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...EXPORT_WATCH });
}

describe('--lens export (#1853) and the #2053 check', () => {
  test('a lens whose CSS selects by class exports, and the dropped slides are not in the file', async () => {
    const { file, dir } = await deck('section.hushed p { display: none }');
    const out = path.join(dir, 'deck.html');
    const r = exportLens(file, out);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /lens "brief": 3 slide\(s\) kept/);
    assert.match(r.stdout, /lens check: 3 slide\(s\) compared/);
    const html = fs.readFileSync(out, 'utf8');
    assert.match(html, /Board summary/);
    assert.match(html, /Revenue/);
    assert.doesNotMatch(html, /Backstage|Rehearsal|Not for the board/);
    assert.doesNotMatch(html, /lenses:|approved/);
  });

  test('case 1: a sentence hidden by position would show in the sent file, so the export refuses', async () => {
    // In the full deck nth-of-type(4) is "Revenue"; in the lens deck "Revenue" is the second slide and no slide is fourth.
    const { file, dir } = await deck('section:nth-of-type(4) p { display: none }');
    const out = path.join(dir, 'deck.html');
    const r = exportLens(file, out);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stderr, /nothing exported, because 1 slide\(s\) look different/);
    // #2053 measured the same sentence at 770×36 pixels in the sent file.
    assert.match(r.stderr, /page 2: p: display: none → block, size: 0x0 → 770x36/);
    assert.equal(fs.existsSync(out), false, 'no file is written');
  });

  test('case 2: a confidential mark drawn by position would disappear, so the export refuses', async () => {
    // On an element inside the slide: the engine's own `section::after` outranks deck CSS, so a mark there never shows.
    const { file, dir } = await deck('section:nth-of-type(4) h1::after { content: "CONFIDENTIAL - INTERNAL ONLY" }');
    const out = path.join(dir, 'deck.pdf');
    const r = exportLens(file, out);
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stderr, /page 2: h1: .*after: "CONFIDENTIAL - INTERNAL ONLY" → none/);
  });

  test('an unapproved lens refuses before anything renders', async () => {
    const { file, dir } = await deck('');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/, approved: "[^"]*"/, ''));
    const r = exportLens(file, path.join(dir, 'deck.pdf'));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /--lens brief: nothing exported, because the lens has never been approved/);
    assert.doesNotMatch(r.stdout, /lens check/);
  });
});

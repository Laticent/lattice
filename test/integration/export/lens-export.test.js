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

  test('the page rule (§9.5): a portrait lens with a heading split and a panes slide renders the pages its slides make', async () => {
    const { approvalHashV2, openDoc } = await import('@laticent/lente');
    const { latticeCutAdapter } = await import('../../../lib/core/lente-cut.mjs');
    const body = [
      '# One',
      '<!-- @meta{lens=-brief} -->\n# Left out',
      '## Two, part A\n\nx\n\n## Two, part B\n\ny',
      '## Q3 pipeline by region\n\n<!-- @meta{pane=list} -->\n\n- EMEA leads the quarter\n- APAC holds steady\n\n<!-- @meta{pane=table} -->\n\n| Region | Q2 | Q3 |\n|---|---|---|\n| EMEA | 4.1 | 4.8 |\n| APAC | 3.0 | 3.1 |',
    ].join('\n\n---\n\n');
    const front = (extra) => `---\nsize: portrait\nlenses:\n  brief: { label: Brief, base: all${extra} }\n---\n\n`;
    const h = approvalHashV2(openDoc(latticeCutAdapter, `${front('')}${body}\n`), 'brief');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-lens-'));
    const file = path.join(dir, 'deck.md');
    fs.writeFileSync(file, `${front(`, approved: "${h}"`)}${body}\n`);
    const r = exportLens(file, path.join(dir, 'deck.html'));
    assert.equal(r.status, 0, r.stderr);
    // One, the two heading parts, and the panes slide split in two at portrait: five pages.
    assert.match(r.stdout, /lens check: 5 slide\(s\) compared/);
  });

  test('--player --lenses all (#1854): one file, every approved view behind a picker, each its own deck', async () => {
    const { file, dir } = await deck('section.hushed p { display: none }');
    // A second view that is never approved: it must not be in the file at all.
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('lenses:\n', 'lenses:\n  draft: { label: Draft view, base: none }\n'));
    const out = path.join(dir, 'deck.html');
    const r = runNodeSync(CLI, [file, out, '--player', '--lenses', 'all'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...EXPORT_WATCH });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /left out: view "draft" \(unapproved\)/);
    assert.match(r.stdout, /1 view\(s\)/);
    const html = fs.readFileSync(out, 'utf8');
    // `all` is the approved views: the full deck is never approved, so it is not in the file unless named.
    assert.match(html, /<select id="lh-lens"><option value="0">For the board<\/option><\/select>/);
    assert.doesNotMatch(html, /Backstage|Not for the board/);
    assert.doesNotMatch(html, /Draft view/);
    const docs = JSON.parse(/<script type="application\/json" id="lh-docs">([^<]*)<\/script>/.exec(html)[1]);
    assert.equal(docs.length, 1);
    assert.match(docs[0], /Board summary/);
  });

  test('--player --lenses full,brief hands the full deck over only because it is named, each view its own deck', async () => {
    const { file, dir } = await deck('section.hushed p { display: none }');
    const out = path.join(dir, 'deck.html');
    const r = runNodeSync(CLI, [file, out, '--player', '--lenses', 'full,brief'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...EXPORT_WATCH });
    assert.equal(r.status, 0, r.stderr);
    const html = fs.readFileSync(out, 'utf8');
    assert.match(html, /<option value="0">Full deck<\/option><option value="1">For the board<\/option><\/select>/);
    const docs = JSON.parse(/<script type="application\/json" id="lh-docs">([^<]*)<\/script>/.exec(html)[1]);
    assert.match(docs[0], /Backstage/, 'the full deck holds every slide');
    assert.doesNotMatch(docs[1], /Backstage|Not for the board/, 'the board view holds only its own slides');

    // In a real browser: the picker swaps the sandboxed frame's player, and the keys reach it there.
    const browser = await require('puppeteer').launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(`file://${out}`, { waitUntil: 'load' });
      const player = async (want) => {
        await page.waitForFunction((w) => document.getElementById('lh-frame').title === w, { timeout: 30000 }, want);
        const frame = await (await page.$('#lh-frame')).contentFrame();
        await frame.waitForSelector('#lp-count');
        return frame;
      };
      const count = (frame) => frame.$eval('#lp-count', (el) => el.textContent.trim());
      let frame = await player('Full deck');
      assert.equal(await count(frame), '1 / 5');
      await page.select('#lh-lens', '1');
      frame = await player('For the board');
      await frame.waitForFunction(() => document.getElementById('lp-count').textContent.trim() === '1 / 3', { timeout: 30000 });
      assert.doesNotMatch(await frame.content(), /Backstage|Not for the board/);
      await frame.click('#lp-stage');
      await page.keyboard.press('ArrowRight');
      await frame.waitForFunction(() => document.getElementById('lp-count').textContent.trim() === '2 / 3', { timeout: 30000 });
    } finally {
      await browser.close();
    }
  });

  test('--player --lenses stops the whole file when one view fails the #2053 check', async () => {
    const { file, dir } = await deck('section:nth-of-type(4) p { display: none }');
    const out = path.join(dir, 'deck.html');
    // The CLI's own temp folder, so the check below sees only this run's scratch folder.
    const tmp = fs.mkdtempSync(path.join(dir, 'tmp-'));
    const r = runNodeSync(CLI, [file, out, '--player', '--lenses', 'all'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, TMPDIR: tmp }, ...EXPORT_WATCH });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /view "brief" did not export/);
    assert.equal(fs.existsSync(out), false);
    // A failed view still removes the scratch folder its views were written to.
    assert.deepEqual(fs.readdirSync(tmp).filter((n) => n.startsWith('lattice-lenses-')), []);
  });

  test('--lens to a .lattice refuses and writes nothing: a .lattice runs no browser, so the #2053 check cannot run', async () => {
    // The card grader on #4137: every export runs the check (owner ruling), and the .lattice path skipped it.
    const { file, dir } = await deck('section:nth-of-type(4) p { display: none }');
    const whole = path.join(dir, 'whole.lattice');
    const made = runNodeSync(CLI, [file, whole], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...EXPORT_WATCH });
    assert.equal(made.status, 0, made.stderr);
    for (const input of [file, whole]) {
      const out = path.join(dir, 'lens.lattice');
      const r = runNodeSync(CLI, [input, out, '--lens', 'brief'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...EXPORT_WATCH });
      assert.equal(r.status, 1, `${input}: ${r.stdout}`);
      assert.match(r.stderr, /--lens brief: nothing exported, because a \.lattice is the deck itself/);
      assert.equal(fs.existsSync(out), false);
    }
  });

  test('a .lattice input exported with --lens to a rendered file holds the lens deck alone', async () => {
    const { file, dir } = await deck('section.hushed p { display: none }');
    const whole = path.join(dir, 'whole.lattice');
    const made = runNodeSync(CLI, [file, whole], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...EXPORT_WATCH });
    assert.equal(made.status, 0, made.stderr);
    const out = path.join(dir, 'lens.html');
    const r = exportLens(whole, out);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /lens "brief": 3 slide\(s\) kept/);
    const html = fs.readFileSync(out, 'utf8');
    assert.match(html, /Board summary/);
    assert.doesNotMatch(html, /Backstage|Rehearsal|Not for the board|lenses:|approved/);
  });

  test('--player --lenses all on a deck with no view of its own refuses, never hands over the full deck', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-lens-'));
    const file = path.join(dir, 'deck.md');
    fs.writeFileSync(file, '---\ntheme: indaco\n---\n\n# Cover\n\n---\n\n# SECRETSLIDE\n');
    const out = path.join(dir, 'deck.html');
    const r = runNodeSync(CLI, [file, out, '--player', '--lenses', 'all'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...EXPORT_WATCH });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no reader view of its own/);
    assert.equal(fs.existsSync(out), false);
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

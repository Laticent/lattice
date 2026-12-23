/**
 * The pure half of lib/cli/fit-grace.js: how a claim is added to a slide, how the deck is cut into slides, and what the
 * author is told. The rendering half is test/integration/export/fit-grace.test.js.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const g = require('../../../lib/cli/fit-grace.js');

describe('fit-grace: adding a claim to a slide', () => {
  // Since the cut (slice E) the engine reads a slide's class only from a `@meta` record. Grace reads it through the
  // same shared reader and writes the claim as a record.
  test('a record at the slide\'s end carries its whole class plus the claim, from a record or a comment', () => {
    assert.equal(g.withClaim('<!-- @meta{layout=gantt} -->\n\n## T', 'claim-hero'),
      '<!-- @meta{layout=gantt} -->\n\n## T\n\n<!-- @meta{gantt, class=claim-hero} -->\n');
    assert.equal(g.withClaim('<!-- @meta{class=split-panel cat-8} -->\n\n## T', 'claim-quiet'),
      '<!-- @meta{class=split-panel cat-8} -->\n\n## T\n\n<!-- @meta{split-panel, class=cat-8 claim-quiet} -->\n');
  });
  test('the record it adds is the class the slide renders with (the last class directive wins)', () => {
    const out = g.withClaim('<!-- @meta{layout=kpi, footer=F} -->\n\n## T', 'claim-hero');
    assert.equal(g.classInForce(out), 'kpi claim-hero');
  });
  test('a running class, even one written on this slide, is not the slide\'s own spot class', () => {
    assert.equal(g.hasSpotClass('<!-- @meta{layout=gantt} -->\n\n## T'), true);
    assert.equal(g.hasSpotClass('<!-- @meta{class=gantt} -->\n\n## T'), true);
    assert.equal(g.hasSpotClass('<!-- @meta{class=gantt, carry} -->\n\n## T'), false);
    assert.equal(g.hasSpotClass('<!-- @meta{class=gantt, carry} -->\n\n## T'), false);
    assert.equal(g.hasSpotClass('## T'), false);
  });
  test('a record value that needs quoting is quoted, and reads back whole (checker on #3362, merge review)', () => {
    assert.equal(g.classRecord(['kpi', 'a,b']), '<!-- @meta{kpi, class="a,b"} -->');
    assert.equal(g.classInForce(g.classRecord(['kpi', 'a,b', 'claim-hero'])), 'kpi a,b claim-hero');
  });
  test('a quoted value with `carry` in it is a spot class; a `_` in a class name is not; the retired bare form sets nothing', () => {
    // Since the cut (slice E) the bare `<!-- {…} -->` record sets nothing, so the slide has no class of its own.
    assert.equal(g.hasSpotClass('<!-- {layout=kpi} -->\n\n## T'), false);
    assert.equal(g.hasSpotClass('<!-- @meta{layout=kpi, footer="x,carry,y"} -->\n\n## T'), true);
    assert.equal(g.hasSpotClass('<!-- @meta{class=my_class-x, carry} -->\n\n## T'), false);
  });
  test('reads the slide\'s own classes in either spelling', () => {
    assert.deepEqual(g.slideClasses('<!-- @meta{layout=bar, class=claim-quiet} -->'), ['bar', 'claim-quiet']);
    assert.deepEqual(g.slideClasses('<!-- @meta{class=bar  claim-quiet} -->'), ['bar', 'claim-quiet']);
    assert.deepEqual(g.slideClasses('## no directive'), []);
  });
});

describe('fit-grace: the check deck', () => {
  test('`fit: report` replaces any fit line, so page N is slide N (`guards:` is retired and read by nothing)', () => {
    const fm = g.reportFrontMatter('palette: indaco\nfit: trim\nfitness: x');
    assert.equal(fm, '---\npalette: indaco\nfitness: x\nfit: report\n---\n\n');
  });
  test('the deck is cut where the renderer cuts it (a `---` in a code fence is not a slide break)', () => {
    const { yaml, slides } = g.deckParts('---\npalette: x\n---\n\n# A\n\n---\n\n```yaml\n---\n```\n\n---\n\n# C\n');
    assert.equal(yaml, 'palette: x');
    assert.equal(slides.length, 3);
  });
});

describe('fit-grace: what the author reads', () => {
  test('per slide, and only what was checked', () => {
    const lines = g.describe({ clipped: [3, 5], footerOnly: [], deck: null, perSlide: [
      { slide: 3, claim: 'claim-hero', had: null },
      { slide: 5, claim: null, had: 'claim-quiet' },
    ] });
    assert.match(lines[0], /slide 3 fits with `claim-hero`/);
    assert.match(lines[1], /slide 5 still clips with `claim-quiet` under every claim/);
  });
  test('a deck-wide claim comes with the slide-by-slide alternative', () => {
    const lines = g.describe({ clipped: [1, 2, 3], footerOnly: [9], deck: 'quiet', perSlide: [1, 2, 3].map((slide) => ({ slide, claim: 'claim-quiet', had: null })) });
    assert.match(lines[0], /`claim: quiet` in the front matter fits all 3/);
    assert.ok(lines.some((l) => /Or, slide by slide/.test(l)));
    assert.match(lines[lines.length - 1], /Not counted: page 9, where only the running footer is cut/);
  });
  test('says why it could not check a deck whose pages are not its slides', () => {
    assert.match(g.describe({ skipped: 'a `split:` rule divides it' })[0], /not checked; a `split:` rule divides it/);
  });
  test('says nothing when nothing clips', () => {
    assert.deepEqual(g.describe({ clipped: [], footerOnly: [], perSlide: [], deck: null }), []);
  });
});

// Review of #3362, finding 3: a slide that takes its layout from a running class must keep it when a claim is added,
// and a trial slide rendered on its own must keep what it inherits. Rebuilt by the Studio's `synthesizePrelude`, which
// reads a `carry` record and a bare `class:` comment alike.
describe('fit-grace: a slide that inherits its class', () => {
  for (const [name, first] of [['a carry record', '<!-- @meta{class=gantt, carry} -->'], ['a bare class comment', '<!-- @meta{class=gantt, carry} -->']]) {
    const slides = [`${first}\n\n## A`, '## B', '<!-- @meta{layout=list} -->\n\n## C'];
    test(`${name}: a slide alone renders with the running class`, () => {
      assert.equal(g.classInForce(g.standalone(slides, 1)), 'gantt');
      assert.equal(g.classInForce(g.standalone(slides, 2)), 'list');
    });
    test(`${name}: a claim on it repeats the running class, so the layout survives`, () => {
      assert.equal(g.classInForce(g.withClaim(g.standalone(slides, 1), 'claim-hero')), 'gantt claim-hero');
    });
  }
  test('the author is told the record to write, layout included', () => {
    const lines = g.describe({ clipped: [2], footerOnly: [], deck: null, perSlide: [{ slide: 2, claim: 'claim-hero', had: null, write: '<!-- @meta{layout=gantt, class=claim-hero} -->' }] });
    assert.match(lines[0], /fits with `<!-- @meta\{layout=gantt, class=claim-hero\} -->`/);
  });
});

// The inversion pass on #3362: grace must check the render the export made, not a different one.
describe('fit-grace: the trial renders the way the export did', () => {
  test('every option that changes layout is forwarded, in both spellings, paths made absolute', () => {
    const args = g.layoutArgs(['deck.md', 'out.pdf', '--size', '9:16', '--disable-plugin=chart', '--disable-plugin', 'map',
      '--default-plugins', 'none', '-c', 'x.css', '--packages=pk', '--no-split', '--notes', '--strip-notes', '-q'], '/w');
    assert.deepEqual(args, ['--size', '9:16', '--disable-plugin', 'chart', '--disable-plugin', 'map', '--default-plugins', 'none',
      '--css', '/w/x.css', '--packages', '/w/pk', '--no-split']);
  });
  test('--allow-remote is forwarded: a remote image that loads can change what fits (checker on #3362)', () => {
    assert.deepEqual(g.layoutArgs(['deck.md', '--allow-remote', '-q']), ['--allow-remote']);
  });
  test('a trial file left by a process that is gone is swept; one owned by a live process is kept', () => {
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fit-grace-stale-'));
    const dead = 2 ** 22 + 7; // above Linux's default pid_max, so no process has it
    const kept = [`.fit-grace-${process.ppid}-deck.md`, 'deck.md', '.fit-grace-notes.md'];
    for (const f of [`.fit-grace-${dead}-deck.md`, `.fit-grace-${dead}-s2-claim-hero.fit.json`, `.fit-grace-${dead}-deck.html`, ...kept]) {
      fs.writeFileSync(path.join(dir, f), '');
    }
    g.sweepStale(dir);
    const left = fs.readdirSync(dir).sort();
    fs.rmSync(dir, { recursive: true, force: true });
    assert.deepEqual(left, [...kept].sort());
  });
  test('CI=false and CI=0 are not CI; any other non-empty CI is (owner\'s D3)', () => {
    for (const v of [undefined, '', 'false', 'FALSE', '0', ' false ']) assert.equal(g.inCI({ CI: v }), false, `CI=${v}`);
    for (const v of ['true', '1', 'yes', 'github']) assert.equal(g.inCI({ CI: v }), true, `CI=${v}`);
  });
  test('the export\'s own verdict is used as given: nothing clipped there, nothing rendered here', () => {
    const p = g.plan('---\npalette: indaco\n---\n\n# One\n', { dir: '/nonexistent-fit-grace-dir', exportVerdict: { pages: 1, overflow: [], clipped: [], footerOnly: [] } });
    assert.deepEqual(p.clipped, []);
    assert.deepEqual(p.perSlide, []);
  });
});

// The red team on #3362: grace read directives inside code, lost a BOM deck's front matter, named the wrong slide when
// hidden slides shifted the pages, and advised a claim on a slide the author marked `claim-framed`.
describe('fit-grace: reads the deck the way the engine does', () => {
  test('a directive shown inside a code fence is not one', () => {
    const tutorial = '## How to\n\n```markdown\n<!-- @meta{class=quote, carry} -->\n<!-- @meta{class=quote, carry} -->\n```';
    assert.equal(g.classInForce(g.standalone([tutorial, '## Next'], 1)), '');
    assert.deepEqual(g.slideClasses('```md\n<!-- @meta{layout=quote} -->\n```\n\n## T'), []);
  });
  test('a class quoted in inline code, a paragraph or an HTML block on an earlier slide is not a running class', () => {
    for (const quoted of ['Write `<!-- @meta{class=kpi, carry} -->` above a slide.', 'Prose <!-- @meta{class=kpi, carry} --> mid-paragraph.', '<div>\n<!-- @meta{class=kpi, carry} -->\n</div>']) {
      const slides = [`## Setting a class\n\n${quoted}`, '## Next\n\n- a'];
      assert.equal(g.classInForce(g.standalone(slides, 1)), '', quoted);
    }
  });
  test('a slide framed through a running class gets no claim (checker on #3362, merge review)', () => {
    for (const running of ['<!-- @meta{class="cards-grid claim-framed", carry} -->', '<!-- @meta{class=cards-grid claim-framed, carry} -->']) {
      const deck = `---\npalette: indaco\n---\n\n${running}\n\n## One\n\n---\n\n## Two clips\n`;
      const p = g.plan(deck, { dir: '/nonexistent-fit-grace-dir', exportVerdict: { pages: 2, overflow: [2], clipped: [], footerOnly: [] } });
      assert.deepEqual(p.perSlide, [{ slide: 2, claim: null, had: null, framed: true }], running);
    }
  });
  test('a bare CR or CRLF deck keeps its front matter AND its slides', () => {
    // The front matter alone passed while the slides came back empty: the fence and the splitter read different text.
    for (const eol of ['\r', '\r\n']) {
      const deck = ['---', 'palette: indaco', '---', '', '# A', '<!-- @meta{class=kpi, carry} -->', '', '---', '', '# B', ''].join(eol);
      const parts = g.deckParts(deck);
      assert.equal(parts.yaml, 'palette: indaco', JSON.stringify(eol));
      assert.equal(parts.slides.length, 2, JSON.stringify(eol));
      assert.match(parts.slides[1], /# B/, JSON.stringify(eol));
    }
  });
  test('a byte-order mark does not hide the front matter', () => {
    assert.equal(g.deckParts('﻿---\nsize: 9:16\n---\n\n# A\n').yaml, 'size: 9:16');
  });
  test('pages map onto the SHOWN slides, and a claim-framed slide gets no claim', () => {
    // Slide 1 is hidden, so the export's page 1 is slide 2. Slide 2 is claim-framed, so nothing is rendered.
    const deck = '---\npalette: indaco\n---\n\n<!-- @meta{hide} -->\n\n# Hidden\n\n---\n\n<!-- @meta{class=list claim-framed} -->\n\n## Framed\n';
    const p = g.plan(deck, { dir: '/nonexistent-fit-grace-dir', exportVerdict: { pages: 1, overflow: [1], clipped: [], footerOnly: [] } });
    assert.deepEqual(p.clipped, [2]);
    assert.equal(p.perSlide[0].framed, true);
    assert.match(g.describe(p)[0], /slide 2 clips; it is marked `claim-framed`/);
  });
});

// An orphaned trial never writes. The trial checked its parent on a 250ms timer, and a timer cannot fire while the event
// loop is busy, so an export killed during a synchronous stretch (the render's own transforms, a loaded CI runner) left a
// trial that wrote `.fit-grace-*.html` beside the deck before its next check (merge-group run 46474942403). Here the
// trial blocks its event loop for 1.5s, its parent exits 100ms into the block, and the trial then writes a file.
test('watchParent: a trial whose export died while its event loop was blocked writes nothing', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { spawnSync } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fit-grace-orphan-'));
  const out = path.join(dir, '.fit-grace-1-trial.html');
  const lib = path.join(__dirname, '..', '..', '..', 'lib', 'cli', 'fit-grace.js');
  // The middle process is the export: it starts the trial detached (so it outlives it) and exits at once.
  const trial = `require(${JSON.stringify(lib)}).watchParent(process.env);
    const end = Date.now() + 1500; while (Date.now() < end) {} // a synchronous stretch: no timer can fire
    require('node:fs').writeFileSync(${JSON.stringify(out)}, 'rendered on');`;
  const exporter = `const { spawn } = require('node:child_process');
    const c = spawn(process.execPath, ['-e', ${JSON.stringify(trial)}], { env: { ...process.env, LATTICE_FIT_GRACE_PARENT: String(process.pid) }, stdio: 'ignore', detached: true });
    c.unref(); setTimeout(() => process.exit(0), 100);`;
  try {
    spawnSync(process.execPath, ['-e', exporter], { stdio: 'ignore' });
    // Wait for the trial to finish its block and either write or exit: a signal, bounded (#32).
    const deadline = Date.now() + 10_000;
    const trialAlive = () => spawnSync('pgrep', ['-f', dir]).status === 0; // this run's trial only: its script names `dir`
    while (trialAlive() && Date.now() < deadline) spawnSync('sleep', ['0.1']); // flaky-ok: the poll interval of a bounded wait on a condition
    assert.equal(trialAlive(), false, 'the trial is still running');
    assert.equal(fs.existsSync(out), false, 'the orphaned trial wrote its output');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The other order: the trial writes while its export is alive (its HTML comes about 0.8s in, long before its fit report),
// then the export dies. The trial exits at its next check, and must take the file it wrote with it, since the export's
// own cleanup (`verdict`'s finally) died with the export (checker on the fix for run 46474942403).
test('watchParent: a trial whose export died after it wrote removes what it wrote', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { spawnSync } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fit-grace-wrote-'));
  const out = path.join(dir, '.fit-grace-1-trial.html');
  const lib = path.join(__dirname, '..', '..', '..', 'lib', 'cli', 'fit-grace.js');
  // The trial writes at once, then keeps its event loop free so the 250ms check runs; it would live 10s on its own.
  const trial = `require(${JSON.stringify(lib)}).watchParent(process.env);
    require('node:fs').writeFileSync(${JSON.stringify(out)}, 'half a render');
    setTimeout(() => {}, 10_000);`;
  // The export starts it, waits until the file exists (the trial wrote while its parent lived), then exits.
  const exporter = `const { spawn } = require('node:child_process'); const fs = require('node:fs');
    const c = spawn(process.execPath, ['-e', ${JSON.stringify(trial)}], { env: { ...process.env, LATTICE_FIT_GRACE_PARENT: String(process.pid) }, stdio: 'ignore', detached: true });
    c.unref(); const t = setInterval(() => { if (fs.existsSync(${JSON.stringify(out)})) { clearInterval(t); process.exit(0); } }, 10);`;
  try {
    spawnSync(process.execPath, ['-e', exporter], { stdio: 'ignore', timeout: 10_000 });
    const deadline = Date.now() + 10_000;
    const trialAlive = () => spawnSync('pgrep', ['-f', dir]).status === 0; // this run's trial only: its script names `dir`
    while (trialAlive() && Date.now() < deadline) spawnSync('sleep', ['0.1']); // flaky-ok: the poll interval of a bounded wait on a condition
    assert.equal(trialAlive(), false, 'the orphaned trial kept running');
    assert.equal(fs.existsSync(out), false, 'the orphaned trial left the file it wrote');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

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
async function deck(css, styles = '') {
  const { approvalHashV2, openDoc } = await import('@laticent/lente');
  const { latticeCutAdapter } = await import('../../../lib/core/lente-cut.mjs');
  const body = `<style>\n${css}\n</style>\n\n${SLIDES.join('\n\n---\n\n')}\n`;
  const withStyles = styles ? `, styles: "${styles}"` : '';
  const front = (extra) => `---\ntheme: indaco\nlenses:\n  brief: { label: For the board, base: all${withStyles}${extra} }\n---\n\n`;
  const draft = openDoc(latticeCutAdapter, front('') + body);
  // As the Studio's Approve writes it now: approval v2 (the state machine note §4.2), binding `styles:` when given (§12).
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

  test('approved with its differences shown, the lens exports; any other digest, or none, refuses (§12)', async () => {
    const css = 'section:nth-of-type(4) p { display: none }';
    // No digest: refused, and the refusal names the differences' digest.
    const plain = await deck(css);
    const r0 = exportLens(plain.file, path.join(plain.dir, 'a.html'));
    assert.equal(r0.status, 1, r0.stdout);
    assert.match(r0.stderr, /the lens was not approved with them shown/);
    const digest = (/these differences: (styles1:[0-9a-f]{64})/.exec(r0.stderr) || [])[1];
    assert.ok(digest, r0.stderr);
    // Approved with that digest: the file is written, and the export says which differences it carries.
    const ok = await deck(css, digest);
    const out = path.join(ok.dir, 'b.html');
    const r1 = exportLens(ok.file, out);
    assert.equal(r1.status, 0, r1.stderr);
    assert.match(r1.stdout, /as approved with them shown/);
    assert.equal(fs.existsSync(out), true);
    // Approved with another digest: refused, naming both.
    const other = await deck(css, `styles1:${'0'.repeat(64)}`);
    const r2 = exportLens(other.file, path.join(other.dir, 'c.html'));
    assert.equal(r2.status, 1, r2.stdout);
    assert.match(r2.stderr, /they are not the differences the lens was approved with/);
    // A digest edited by hand after approval: the approval no longer holds, so nothing is cut at all.
    const edited = fs.readFileSync(ok.file, 'utf8').replace(digest, `styles1:${'1'.repeat(64)}`);
    fs.writeFileSync(ok.file, edited);
    const r3 = exportLens(ok.file, path.join(ok.dir, 'd.html'));
    assert.equal(r3.status, 1, r3.stdout);
    assert.match(r3.stderr, /changed since the lens was approved/);
  });

  test('a legacy approval with a digest pasted into `styles:` refuses: only a v2 approval binds it (the trio on PR 8)', async () => {
    const { approvalHash, openDoc } = await import('@laticent/lente');
    const { latticeCutAdapter } = await import('../../../lib/core/lente-cut.mjs');
    const body = `<style>\nsection:nth-of-type(4) p { display: none }\n</style>\n\n${SLIDES.join('\n\n---\n\n')}\n`;
    const front = (extra) => `---\ntheme: indaco\nlenses:\n  brief: { label: For the board, base: all${extra} }\n---\n\n`;
    const doc = openDoc(latticeCutAdapter, front('') + body);
    const legacy = approvalHash(doc.units.map((_, i) => doc.unitText(i).trim()), doc.registry, 'brief', doc.adapter.rules.tags);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-lens-'));
    const file = path.join(dir, 'deck.md');
    fs.writeFileSync(file, front(`, approved: "${legacy}"`) + body);
    const r0 = exportLens(file, path.join(dir, 'a.html'));
    assert.equal(r0.status, 1, r0.stdout);
    const digest = (/these differences: (styles1:[0-9a-f]{64})/.exec(r0.stderr) || [])[1];
    assert.ok(digest, r0.stderr);
    fs.writeFileSync(file, front(`, approved: "${legacy}", styles: "${digest}"`) + body);
    const out = path.join(dir, 'b.html');
    const r1 = exportLens(file, out);
    assert.equal(r1.status, 1, r1.stdout);
    assert.equal(fs.existsSync(out), false, 'no file is written');
    assert.doesNotMatch(fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '', /keeps hidden/);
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
    assert.deepEqual(JSON.parse(/<script type="application\/json" id="lh-views">([^<]*)<\/script>/.exec(html)[1]), ['For the board']);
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
    assert.deepEqual(JSON.parse(/<script type="application\/json" id="lh-views">([^<]*)<\/script>/.exec(html)[1]), ['Full deck', 'For the board']);
    const docs = JSON.parse(/<script type="application\/json" id="lh-docs">([^<]*)<\/script>/.exec(html)[1]);
    assert.match(docs[0], /Backstage/, 'the full deck holds every slide');
    assert.doesNotMatch(docs[1], /Backstage|Not for the board/, 'the board view holds only its own slides');

    // In a real browser (#4063): the player draws View in its own bar from the list the file posts; a pick from the
    // keyboard swaps the sandboxed frame's player, the viewer's light/dark carries over, and a forged message does nothing.
    const browser = await require('puppeteer').launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    try {
      const page = await browser.newPage();
      await page.setViewport({ width: 1440, height: 900 });
      await page.goto(`file://${out}`, { waitUntil: 'load' });
      const player = async (want) => {
        await page.waitForFunction((w) => document.getElementById('lh-frame').title === w, { timeout: 30000 }, want);
        const frame = await (await page.$('#lh-frame')).contentFrame();
        await frame.waitForSelector('#lp-bar > #lp-view > #lp-view-btn', { timeout: 30000 });
        return frame;
      };
      const count = (frame) => frame.$eval('#lp-count', (el) => el.textContent.trim());
      const barOrder = (frame) => frame.$eval('#lp-bar', (bar) => [...bar.children].filter((el) => getComputedStyle(el).display !== 'none' && !el.classList.contains('lp-sr')).map((el) => el.id || el.className.split(' ')[0]));
      let frame = await player('Full deck');
      assert.equal(await count(frame), '1 / 5');
      assert.deepEqual((await barOrder(frame)).filter((id) => id !== 'lp-notes-btn'), ['lp-brand', 'lp-seg', 'lp-count', 'lp-view', 'lp-mode', 'lp-full', 'lp-progress']);
      // Post a forged message to a window, then a marker after it: messages arrive in order, so once the marker is
      // in, the forged one has been handled (a signal, not a sleep).
      const forge = (target, data) => target.evaluate((d) => new Promise((done) => {
        addEventListener('message', (e) => { if (e.data === 'lp-test-marker') done(); });
        window.postMessage(d, '*');
        window.postMessage('lp-test-marker', '*');
      }), data);
      // A message the player posts to itself is not from the file: the View menu stays as the file drew it.
      await forge(frame, { type: 'lattice:lens-views', views: ['Forged', 'Also forged'], current: 0 });
      // The page posting a pick to itself is not the frame: nothing swaps.
      await forge(page, { type: 'lattice:lens-pick', index: 1 });
      assert.equal(await page.$eval('#lh-frame', (f) => f.title), 'Full deck');
      assert.deepEqual(await frame.$$eval('#lp-view-menu [role=menuitemradio]', (els) => els.map((el) => el.textContent)), ['Full deck', 'For the board']);
      // The trigger is the Studio's pill: the current view's name, between its icon and a down chevron.
      assert.equal(await frame.$eval('#lp-view-btn .lp-view-text', (el) => el.textContent), 'Full deck');
      assert.equal(await frame.$eval('#lp-view-btn', (el) => el.querySelectorAll(':scope > svg').length), 2);
      const pillIcon = (f) => f.$eval('#lp-view-btn > svg', (svg) => (svg.querySelector('circle') ? 'lens' : svg.innerHTML.includes('M10 9H8') ? 'full' : 'other'));
      assert.equal(await pillIcon(frame), 'full', 'the full deck wears the Studio\'s FileText');
      // Escape closes the menu and gives focus back to the trigger.
      await frame.focus('#lp-view-btn');
      await page.keyboard.press('ArrowDown');
      await frame.waitForSelector('#lp-view-menu:not([hidden]) [role=menuitemradio][data-highlighted]:focus');
      assert.equal(await frame.$eval('#lp-view-menu .lx-ctl-label', (el) => el.textContent), await frame.$eval('#lp-bar > .lp-brand', (el) => el.textContent));
      await page.keyboard.press('ArrowRight');
      assert.equal(await count(frame), '1 / 5', 'an arrow inside the open menu moves the menu, never the deck');
      await page.keyboard.press('Escape');
      await frame.waitForSelector('#lp-view-menu[hidden]');
      assert.equal(await frame.evaluate(() => document.activeElement.id), 'lp-view-btn');
      // Space on the closed trigger opens the menu, as on any menu button; it never turns the slide (the deck's own
      // Space-for-next listens on the window).
      await page.keyboard.press('Space');
      await frame.waitForSelector('#lp-view-menu:not([hidden])');
      assert.equal(await count(frame), '1 / 5', 'Space on a focused button presses the button, not the deck');
      await page.keyboard.press('Escape');
      await frame.waitForSelector('#lp-view-menu[hidden]');
      // The viewer goes dark, then picks the board view from the keyboard: Enter opens, ArrowDown moves, Enter picks.
      await frame.click('#lp-mode');
      assert.equal(await frame.$eval('html', (el) => el.getAttribute('data-lp-scheme')), 'dark');
      await frame.focus('#lp-view-btn');
      await page.keyboard.press('Enter');
      await frame.waitForSelector('#lp-view-menu:not([hidden])');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      frame = await player('For the board');
      assert.equal(await pillIcon(frame), 'lens', 'an authored view wears the Studio\'s Glasses');
      await frame.waitForFunction(() => document.getElementById('lp-count').textContent.trim() === '1 / 3', { timeout: 30000 });
      assert.doesNotMatch(await frame.content(), /Backstage|Not for the board/);
      await frame.waitForFunction(() => document.documentElement.getAttribute('data-lp-scheme') === 'dark', { timeout: 30000 });
      assert.equal(await frame.$eval('[role=menuitemradio][aria-checked=true]', (el) => el.textContent), 'For the board');
      assert.equal(await frame.$eval('#lp-view-btn .lp-view-text', (el) => el.textContent), 'For the board');
      await frame.click('#lp-stage');
      await page.keyboard.press('ArrowRight');
      await frame.waitForFunction(() => document.getElementById('lp-count').textContent.trim() === '2 / 3', { timeout: 30000 });
      // The progress line: filled to 2 of 3, a tap names the slide, and on a phone it stands in for "2 / 3".
      // The fill eases in, so wait for it to settle at two thirds (the wait fails on its timeout if it never does).
      await frame.waitForFunction(() => Math.abs(new DOMMatrix(getComputedStyle(document.getElementById('lp-progress-fill')).transform).a - 2 / 3) < 0.001, { timeout: 30000 });
      await frame.click('#lp-progress');
      await frame.waitForSelector('#lp-progress-tip:not([hidden])');
      assert.equal(await frame.$eval('#lp-progress-tip', (el) => el.textContent), '2 of 3');
      const bar = await frame.$eval('#lp-bar', (el) => el.getBoundingClientRect().bottom);
      const line = await frame.$eval('#lp-progress', (el) => el.getBoundingClientRect().bottom);
      assert.ok(line <= bar, 'the line\'s tap area stays inside the bar, off the slide');
      // Fullscreen turns its icon to Minimize, as the Studio's does, and back.
      await frame.click('#lp-full');
      await frame.waitForFunction(() => document.getElementById('lp-full').getAttribute('aria-pressed') === 'true', { timeout: 30000 });
      assert.match(await frame.$eval('#lp-full', (el) => el.innerHTML), /M8 3v3a2 2 0 0 1-2 2H3/);
      await frame.evaluate(() => document.exitFullscreen());
      await frame.waitForFunction(() => document.getElementById('lp-full').getAttribute('aria-pressed') === 'false', { timeout: 30000 });
      assert.match(await frame.$eval('#lp-full', (el) => el.innerHTML), /M8 3H5a2 2 0 0 0-2 2v3/);
      // A long view name at 820px: the name truncates and the deck title keeps its floor; neither vanishes. The list is
      // re-posted from the real parent. A list whose ids have a non-string is refused whole (it never draws), and ids of
      // the wrong length fall back to the view icon.
      await page.setViewport({ width: 820, height: 900 });
      await frame.evaluate(() => { window.__seen = []; new MutationObserver(() => { const t = document.querySelector('#lp-view-btn .lp-view-text'); if (t) window.__seen.push(t.textContent); }).observe(document.getElementById('lp-bar'), { childList: true, subtree: true }); });
      await page.evaluate(() => {
        const w = document.getElementById('lh-frame').contentWindow;
        w.postMessage({ type: 'lattice:lens-views', views: ['Refused', 'B'], ids: ['full', 5], current: 0 }, '*');
        w.postMessage({ type: 'lattice:lens-views', views: ['Audit committee pre-read, Q3 restatement', 'B'], ids: ['full'], current: 0 }, '*');
      });
      await frame.waitForFunction(() => document.querySelector('#lp-view-btn .lp-view-text').textContent.startsWith('Audit'), { timeout: 30000 });
      assert.ok(!(await frame.evaluate(() => window.__seen)).includes('Refused'), 'a list with a non-string id never draws');
      assert.equal(await pillIcon(frame), 'lens', 'ids of the wrong length fall back to the view icon');
      const wide = await frame.evaluate(() => ({ title: document.querySelector('#lp-bar > .lp-brand').getBoundingClientRect().width, label: document.querySelector('#lp-view-btn .lp-view-text').getBoundingClientRect().width, over: document.getElementById('lp-bar').scrollWidth - document.getElementById('lp-bar').clientWidth }));
      assert.ok(wide.title >= 60 && wide.label >= 50 && wide.over === 0, `title ${wide.title}px, label ${wide.label}px, overflow ${wide.over}px`);
      await page.setViewport({ width: 390, height: 844 });
      await frame.waitForFunction(() => getComputedStyle(document.getElementById('lp-count')).display === 'none', { timeout: 30000 });
      // The "2 of 3" tip from the tap above hides on its own; measure after it has.
      await frame.waitForSelector('#lp-progress-tip[hidden]', { timeout: 30000 });
      // On a phone the pill is its icon and chevron at a fixed size, as tall as its neighbors, and the name is its
      // accessible name.
      const phone = await frame.evaluate(() => ({ pill: Math.round(document.getElementById('lp-view-btn').getBoundingClientRect().width), tall: document.getElementById('lp-view-btn').getBoundingClientRect().height === document.getElementById('lp-mode').getBoundingClientRect().height, label: document.querySelector('#lp-view-btn .lp-view-text').getBoundingClientRect().width, name: document.getElementById('lp-view-btn').getAttribute('aria-label'), over: document.getElementById('lp-bar').scrollWidth - document.getElementById('lp-bar').clientWidth }));
      assert.deepEqual(phone, { pill: 56, tall: true, label: 1, name: 'View: Audit committee pre-read, Q3 restatement', over: 0 });
      assert.equal(await frame.$eval('#lp-progress', (el) => getComputedStyle(el).display), 'block');
      assert.equal(await frame.$eval('#lp-count-sr', (el) => el.textContent), 'Slide 2 of 3', 'screen readers keep the exact count');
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

  test('--lens author or chat refuses and writes nothing: a built-in lens is the author\'s and the chat\'s, never a reader\'s', async () => {
    const { file, dir } = await deck('section.hushed p { display: none }');
    for (const lens of ['author', 'chat']) {
      const out = path.join(dir, `${lens}.pdf`);
      const r = exportLens(file, out, lens);
      assert.equal(r.status, 1, `${lens}: ${r.stdout}`);
      assert.match(r.stderr, new RegExp(`--lens ${lens}: nothing exported, because \`${lens}\` is a built-in lens for the author and the Studio chat, never a reader's`));
      assert.equal(fs.existsSync(out), false);
    }
    // The failing arm: an id the deck never names gets the unknown-lens reason, not the built-in one.
    const r = exportLens(file, path.join(dir, 'x.pdf'), 'authors');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /the deck has no lens with that id/);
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

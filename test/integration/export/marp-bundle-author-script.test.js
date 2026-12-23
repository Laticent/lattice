/**
 * The Export-to-Marp bundle runs none of the deck's own script — real marp-cli, real Chromium
 * (engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md § 11).
 *
 * The bundle's `marp.config.cjs` used to set `html: true` so the Lattice runtime loaded, and before
 * § 11 that same flag ran a deck's `<script>`, `on…` handlers and `srcdoc` frames in the recipient's
 * marp-cli. Two layers now stand in the way: the producer strips them from the deck (§ 11), and the
 * config's `html` is an allowlist with an engine plugin that passes only the bundle's own trailing
 * blocks (§ 13). The `allowlist` arm takes the strip away (the raw probe deck, with the bundle's own
 * trailing block appended) to show the second layer holds on its own.
 * This deck carries every shape the review found (the strip's own cases, the cut that joins its
 * neighbors, the `<svg><style>` breakout, a `<base>` that would hijack the runtime tags) and each one
 * sets a flag on `top`. The bundle is built by `tools/export-marp.js`, rendered by marp-cli with the
 * bundle's own config, and opened in Chromium: no flag may be set, the runtime must still load, and
 * the quoted code must still show.
 *
 * Local runs skip when the pinned marp-cli is not installed (test/helpers/marp-cli.js); CI fails instead (marp-kit-render.test.js
 * explains why a self-skipping gate is not a gate).
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { resolveChrome, skipUnlessCI } = require('../../helpers/chrome');
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const { marpCli } = require('../../helpers/marp-cli');

const ROOT = path.join(__dirname, '..', '..', '..');
const EXPORT_CLI = path.join(ROOT, 'tools', 'export-marp.js');
const OUT = path.join(ROOT, '.scratch', 'marp-bundle-author-script');
const TIMEOUT = 300000;

// Each payload sets `top.__hit_<n>`. Quoted code (inline and fenced) must survive as text.
const DECK = `---
marp: true
palette: indaco
---

# Probe

<script>top.__hit_script = 1</script>

<img src="nope.png" onerror="top.__hit_onerror = 1">

<iframe srcdoc="<script>top.parent.__hit_srcdoc = 1</script>"></iframe>

<scr<script>x</script>ipt>top.__hit_joined = 1</scr<script>y</script>ipt>

<svg><style><img src=x onerror="top.__hit_svgstyle = 1"></style></svg>

<base href="https://evil.invalid/">

a <img title="\`" onerror="top.__hit_backtick = 1"> b \`c\`

Quoted: \`<script>alert(1)</script>\` stays code.

\`\`\`html
<img src=x onerror="alert(1)">
\`\`\`

---

<!-- @note{Say the number slowly.} -->

# Drawings

<svg viewBox="0 0 10 10" width="80" height="80"><defs><linearGradient id="g1"><stop offset="0" stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient></defs><rect width="10" height="10" fill="url(#g1)"/></svg>

<pre>
an unclosed block on the last slide
`;

/**
 * Wait until a payload had its chance, on a signal rather than a sleep (HARD RULE #32). The page has loaded (an inline
 * script, an `onerror`, a `srcdoc` frame all run before `load`); then a canary added AFTER the deck's own markup starts
 * an animation and, given `beacon`, requests a `url()`. Its `animationstart` fires on a later frame than any animation
 * the deck started, so a payload riding `onanimationstart` has had its frame. The beacon is the caller's to await.
 */
async function settle(p, beacon = '') {
  await p.waitForFunction(() => document.readyState === 'complete');
  await p.evaluate(async (url) => {
    const style = document.createElement('style');
    style.textContent = '@keyframes lattice-canary { from { opacity: 1 } to { opacity: 1 } }';
    document.head.appendChild(style);
    const el = document.createElement('div');
    el.style.cssText = `position:fixed;left:0;top:0;width:4px;height:4px;animation:lattice-canary 1ms${url ? `;background:url(${url})` : ''}`;
    const started = new Promise((r) => el.addEventListener('animationstart', r, { once: true }));
    document.body.appendChild(el);
    await started;
  }, beacon);
}

// The pinned, locked marp-cli (test/helpers/marp-cli.js): no registry fetch inside a test.
const MARP = marpCli();

function marp(args, cwd, timeout = TIMEOUT) {
  const env = { ...process.env, CHROME_NO_SANDBOX: '1' };
  if (!env.CHROME_PATH) {
    const chrome = resolveChrome(); // puppeteer's own resolver is async from 24 on
    if (chrome) env.CHROME_PATH = chrome; // else marp-cli finds its own
  }
  if (!MARP.ok) return { status: null, stdout: '', stderr: MARP.reason };
  return MARP.run(['--no-stdin', ...args], { cwd, encoding: 'utf8', env, timeout });
}

// The markup a deck can leave open on its last slide that swallows the bundle's trailing lines: an
// <svg><title> (the SVG title closes and the lines parse as SVG scripts), an HTML <title> (raw text to
// the browser), an <svg> (foreign content) and a <style> (Marpit lifts it into the theme as CSS).
const TAILS = {
  'open-svg-title': '<svg viewBox="0 0 10 10">\n<title>left open\n',
  'open-title': 'text <title>left open\n',
  'open-svg': '<svg viewBox="0 0 10 10">\n<rect width="1" height="1"/>\n',
  'open-style': '<style>\nsection { color: red; }\n',
  // Found by the hostile-tail sweep (followups.d/2599-p1): an open frame ate the runtime lines as its text, and an
  // open comment ran on into the guard line, so the bundle's own comment came out in the speaker notes.
  'open-iframe': '<iframe src="https://example.invalid/x">\n',
  'open-comment': '<!-- left open\n',
  // A MathML island is not closed by `</svg>`, and a nested SVG needs its closer twice (each trailer line is its own block).
  'open-math': '<math>\n<mrow>\n',
  'open-nested-svg': '<svg viewBox="0 0 10 10">\n<svg viewBox="0 0 5 5">\n<rect width="1" height="1"/>\n',
};

describe('Export-to-Marp runs none of the deck\'s own script — real marp-cli, real Chromium', () => {
  let skip = null;
  let browser;
  let page;
  let html = '';
  let rawPage;
  let rawHtml = '';
  let notes = '';
  const tails = {};
  const tailNotes = {};

  before(async () => {
    const probe = marp(['--version'], ROOT, 90000);
    if (probe.status !== 0) {
      const reason = `no marp-cli to run (exit ${probe.status}): ${String(probe.stderr || '').slice(0, 300)}`;
      if (process.env.CI) throw new Error(`[marp-bundle-author-script] ${reason}`);
      skip = reason;
      return;
    }
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'probe.md'), DECK);
    const r = spawnSync(process.execPath, [EXPORT_CLI, path.join(OUT, 'probe.md'), path.join(OUT, 'out'), '--no-agent'], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT });
    assert.equal(r.status, 0, `export-marp failed:\n${r.stdout}\n${r.stderr}`);
    const bundle = path.join(OUT, 'out', 'probe');
    const m = marp(['probe.md', '--config-file', 'marp.config.cjs', '--allow-local-files', '-o', 'out.html'], bundle);
    assert.equal(m.status, 0, `marp failed:\n${m.stdout}\n${m.stderr}`);
    html = fs.readFileSync(path.join(bundle, 'out.html'), 'utf8');
    browser = await require('puppeteer').launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    page = await browser.newPage();
    await page.goto(require('node:url').pathToFileURL(path.join(bundle, 'out.html')).href, { waitUntil: 'networkidle0' });
    // Not a hard wait: a surviving `<base>` re-points the runtime's tags and it never loads, which the
    // second test reports by name rather than as a setup timeout.
    await page.waitForFunction(() => document.documentElement.getAttribute('data-lattice-runtime') === 'loaded', { timeout: 30000 }).catch(() => {});
    await settle(page);
    // The allowlist alone: the UNSTRIPPED deck, plus the trailing block the bundle appended.
    const bundled = fs.readFileSync(path.join(bundle, 'probe.md'), 'utf8');
    const tail = bundled.slice(bundled.indexOf('<!-- Lattice: ends any HTML block'));
    fs.writeFileSync(path.join(bundle, 'raw.md'), `${DECK}\n${tail}`);
    const m2 = marp(['raw.md', '--config-file', 'marp.config.cjs', '--allow-local-files', '-o', 'raw.html'], bundle);
    assert.equal(m2.status, 0, `marp failed:\n${m2.stdout}\n${m2.stderr}`);
    rawHtml = fs.readFileSync(path.join(bundle, 'raw.html'), 'utf8');
    rawPage = await browser.newPage();
    await rawPage.goto(require('node:url').pathToFileURL(path.join(bundle, 'raw.html')).href, { waitUntil: 'networkidle0' });
    await rawPage.waitForFunction(() => document.documentElement.getAttribute('data-lattice-runtime') === 'loaded', { timeout: 30000 }).catch(() => {});
    await settle(rawPage);
    // The speaker notes, from the real marp-cli.
    const n = marp(['probe.md', '--config-file', 'marp.config.cjs', '--notes', '-o', 'notes.txt'], bundle);
    assert.equal(n.status, 0, `marp --notes failed:\n${n.stdout}\n${n.stderr}`);
    notes = fs.readFileSync(path.join(bundle, 'notes.txt'), 'utf8');
    // Decks that END inside markup the browser (or Marpit) keeps open over the trailer. Each one killed
    // the runtime before the engine's `</title></svg></svg></math></iframe>` and the trailer's guard line (measured).
    for (const [name, end] of Object.entries(TAILS)) {
      const deck = path.join(OUT, `${name}.md`);
      fs.writeFileSync(deck, `---\nmarp: true\npalette: indaco\n---\n\n# One\n\n---\n\n# Two\n\n${end}`);
      const e = spawnSync(process.execPath, [EXPORT_CLI, deck, path.join(OUT, `${name}-out`), '--no-agent'], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT });
      assert.equal(e.status, 0, `export-marp failed:\n${e.stdout}\n${e.stderr}`);
      const dir = path.join(OUT, `${name}-out`, name);
      const mt = marp([`${name}.md`, '--config-file', 'marp.config.cjs', '--allow-local-files', '-o', 'out.html'], dir);
      assert.equal(mt.status, 0, `marp failed:\n${mt.stdout}\n${mt.stderr}`);
      const p = await browser.newPage();
      await p.goto(require('node:url').pathToFileURL(path.join(dir, 'out.html')).href, { waitUntil: 'networkidle0' });
      await p.waitForFunction(() => document.documentElement.getAttribute('data-lattice-runtime') === 'loaded', { timeout: 30000 }).catch(() => {});
      tails[name] = await p.evaluate(() => ({
        runtime: document.documentElement.getAttribute('data-lattice-runtime'),
        svgScripts: [...document.querySelectorAll('script')].filter((x) => x.namespaceURI !== 'http://www.w3.org/1999/xhtml').length,
      }));
      await p.close();
      const tn = marp([`${name}.md`, '--config-file', 'marp.config.cjs', '--notes', '-o', 'notes.txt'], dir);
      assert.equal(tn.status, 0, `marp --notes failed:\n${tn.stdout}\n${tn.stderr}`);
      tailNotes[name] = fs.readFileSync(path.join(dir, 'notes.txt'), 'utf8');
    }
  });

  after(async () => {
    if (browser) await browser.close();
  });

  test('no payload ran', async (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    const hits = await page.evaluate(() => Object.keys(window).filter((k) => k.startsWith('__hit_')));
    assert.deepEqual(hits, [], `ran: ${hits.join(', ')}`);
  });

  test('the Lattice runtime still loaded from its own tags, and no <base> re-pointed them', async (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    assert.equal(await page.evaluate(() => document.querySelector('base')), null);
    assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-lattice-runtime')), 'loaded');
  });

  test('quoted code still shows as written', (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    assert.match(html, /Quoted: <code>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/code>/);
    assert.match(html, /onerror/, 'the fenced sample keeps its text');
  });

  test('allowlist: with the strip taken away, the config alone runs no payload and still loads the runtime', async (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    const hits = await rawPage.evaluate(() => Object.keys(window).filter((k) => k.startsWith('__hit_')));
    assert.deepEqual(hits, [], `ran: ${hits.join(', ')}`);
    // A frame is on the list (an https: page, § 11 "What it does not do"); its srcdoc is not.
    assert.equal(await rawPage.evaluate(() => document.querySelector('base, iframe[srcdoc], iframe[src], [onerror]')), null);
    assert.equal(await rawPage.evaluate(() => document.documentElement.getAttribute('data-lattice-runtime')), 'loaded');
    // The deck's own <script> is not on the list, so Marp shows it as text.
    assert.match(rawHtml, /&lt;script&gt;top\.__hit_script = 1&lt;\/script&gt;/);
    const scripts = await rawPage.evaluate(() => [...document.querySelectorAll('script[src]')].map((e) => e.getAttribute('src')));
    assert.deepEqual(scripts.filter((s) => !/^(?:mermaid-v11-min|lattice-dagre-min|lattice-runtime-min)\.js$/.test(s)), []);
  });

  test('a gradient drawing keeps its paint server, and an unclosed <pre> on the last slide keeps the runtime', async (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    for (const p of [page, rawPage]) {
      assert.equal(await p.evaluate(() => document.querySelectorAll('svg linearGradient stop').length), 2);
      assert.equal(await p.evaluate(() => typeof window.mermaid), 'object', 'the Mermaid tag the <pre> swallowed still loaded');
    }
    assert.doesNotMatch(rawHtml, /&lt;script src=/, 'no runtime tag printed as text');
  });

  test('the speaker notes hold only the author\'s note, not the bundle\'s own comments', (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    assert.match(notes, /Say the number slowly\./);
    assert.doesNotMatch(notes, /Lattice:|markdownlint/);
  });

  test('a deck that ends in an open comment keeps the bundle\'s own comments out of its notes', (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    assert.match(tailNotes['open-comment'], /left open/, 'the author\'s own text is still there');
    assert.doesNotMatch(tailNotes['open-comment'], /Lattice:|markdownlint|<\/pre>/);
  });

  for (const name of Object.keys(TAILS)) {
    test(`a deck ending in ${name} still loads the runtime, as HTML scripts`, (t) => {
      const why = skipUnlessCI(Boolean(skip), skip);
      if (why) return t.skip(why);
      assert.deepEqual(tails[name], { runtime: 'loaded', svgScripts: 0 });
    });
  }
});

/**
 * Math: marp-core typesets `$…$` itself (MathJax by default), and that output never meets the HTML
 * allowlist. MathJax writes an unescaped `"` into an attribute for `\style`, `\cssId`, `\unicode`, …,
 * so a deck could run a handler (vector 1, a `/`-separated attribute the HTML tokenizer accepts) or
 * load a remote `url()` (vector 2), click-free. The producer now typesets the math itself, with the
 * engine's KaTeX, and the config turns Marp's typesetter off
 * (engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md § 15). Three arms, each against a
 * local listener that counts every request:
 *   - the bundle as exported, under its own config;
 *   - the UNBAKED deck under the bundle's config (the config alone: Marp's math is off);
 *   - the bundle under the worst config a recipient could pick — every tag allowed and MathJax on,
 *     what VS Code does with the lone `.md` open outside the bundle's folder: the escaped `$`s leave
 *     MathJax nothing to typeset, in the slides and in a `header:` / `footer:` directive alike.
 */
describe('Export-to-Marp math runs nothing and loads nothing — real marp-cli, real Chromium', () => {
  let skip = null;
  let browser;
  let server;
  const hits = [];
  const arms = {};

  // A `header:` / `footer:` directive is rendered as inline Markdown too, math included, so the
  // payload also rides in the front matter and in a comment directive (the red team's find). It is
  // written twice since the cut: as a record, which Lattice reads and Export to Marp writes back as
  // Marp's `_header:` (the bundle arms), and as Marp's own comment, which the RAW arm's marp-cli reads
  // and Lattice blanks (slice E). Each arm sees the payload once.
  const mathDeck = (port) => String.raw`---
marp: true
palette: indaco
footer: '$a\style{background:url(http://127.0.0.1:${port}/beacon-footer)}{b}$'
---

<!-- @meta{header="$x\\style{animation:lattice-math-probe 1ms\"/onanimationstart=\"top.__hit_header=1}{y}$"} -->
<!-- _header: $x\style{animation:lattice-math-probe 1ms"/onanimationstart="top.__hit_header=1}{y}$ -->

# Math probe

$x\style{animation:lattice-math-probe 1ms"/onanimationstart="top.__hit_style=1}{y}$ and $a\style{background:url(http://127.0.0.1:${port}/beacon-style)}{b}$

$\cssId{c"/onanimationstart="top.__hit_cssid=1}{c}$ $\unicode{x"/onanimationstart="top.__hit_unicode=1}$ $\href{javascript:top.__hit_href=1}{d}$ $\bbox[background:url(http://127.0.0.1:${port}/beacon-bbox)]{e}$

Display:

$$
\frac{1}{2} + \style{background:url(http://127.0.0.1:${port}/beacon-display)}{\sum_{i=1}^{n} i}
$$

Prose with $5 and $18M stays prose.

And $E = mc^2$ is math.

<style>@keyframes lattice-math-probe { from { opacity: 1 } to { opacity: 1 } }</style>
`;

  // The listener's canary requests resolve these instead of counting as hits.
  const canaries = new Map();
  async function open(file, arm) {
    const p = await browser.newPage();
    await p.goto(require('node:url').pathToFileURL(file).href, { waitUntil: 'networkidle0' });
    const path_ = `/canary-${arm}`;
    const heard = new Promise((r) => canaries.set(path_, r));
    await settle(p, `http://127.0.0.1:${server.address().port}${path_}`);
    // The canary's request was sent after every url() the deck's own first frames asked for.
    await heard;
    return p;
  }

  before(async () => {
    const probe = marp(['--version'], ROOT, 90000);
    if (probe.status !== 0) {
      const reason = `no marp-cli to run (exit ${probe.status}): ${String(probe.stderr || '').slice(0, 300)}`;
      if (process.env.CI) throw new Error(`[marp-bundle-author-script] ${reason}`);
      skip = reason;
      return;
    }
    server = require('node:http').createServer((req, res) => {
      if (canaries.has(req.url)) canaries.get(req.url)();
      else hits.push(req.url);
      res.end('');
    });
    await new Promise((res) => server.listen(0, '127.0.0.1', res));
    const deck = mathDeck(server.address().port);
    const dir = path.join(OUT, 'math');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'math.md'), deck);
    const r = spawnSync(process.execPath, [EXPORT_CLI, path.join(dir, 'math.md'), path.join(dir, 'out'), '--no-agent'], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT });
    assert.equal(r.status, 0, `export-marp failed:\n${r.stdout}\n${r.stderr}`);
    const bundle = path.join(dir, 'out', 'math');
    const bundled = fs.readFileSync(path.join(bundle, 'math.md'), 'utf8');
    fs.writeFileSync(path.join(bundle, 'raw.md'), `${deck}\n${bundled.slice(bundled.indexOf('<!-- markdownlint-disable MD033 -->'))}`);
    // The worst case a recipient can choose: every tag through, MathJax on.
    fs.writeFileSync(path.join(bundle, 'open.config.cjs'), "module.exports = { html: true, allowLocalFiles: true, options: { math: 'mathjax' } };\n");
    for (const [arm, md, cfg] of [['bundle', 'math.md', 'marp.config.cjs'], ['raw', 'raw.md', 'marp.config.cjs'], ['open', 'math.md', 'open.config.cjs']]) {
      const m = marp([md, '--config-file', cfg, '--allow-local-files', '-o', `${arm}.html`], bundle);
      assert.equal(m.status, 0, `marp (${arm}) failed:\n${m.stdout}\n${m.stderr}`);
      arms[arm] = { html: fs.readFileSync(path.join(bundle, `${arm}.html`), 'utf8') };
    }
    browser = await require('puppeteer').launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    for (const arm of Object.keys(arms)) arms[arm].page = await open(path.join(bundle, `${arm}.html`), arm);
  });

  after(async () => {
    if (browser) await browser.close();
    if (server) server.close();
  });

  test('no arm runs a handler or fires the beacon', async (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    for (const [arm, { page }] of Object.entries(arms)) {
      const ran = await page.evaluate(() => Object.keys(window).filter((k) => k.startsWith('__hit_')));
      assert.deepEqual(ran, [], `${arm} ran: ${ran.join(', ')}`);
    }
    assert.deepEqual(hits, [], `requests reached the listener: ${hits.join(', ')}`);
  });

  test('the bundle\'s math renders, typeset by KaTeX at export, and Marp typeset none of it', async (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    const { page } = arms.bundle;
    // A DOM query, not a text match: lattice.css itself names `mjx-container` in a selector.
    assert.equal(await page.evaluate(() => document.querySelector('mjx-container')), null);
    // Seven inline equations and one display, typeset or (a command KaTeX refuses) shown as KaTeX's
    // own red error text; every typeset one carries the MathML a screen reader reads.
    const count = (sel) => page.evaluate((q) => document.querySelectorAll(q).length, sel);
    assert.equal(await count('section .katex, section .katex-error'), 8);
    assert.equal(await count('section .katex-display'), 1);
    assert.equal(await count('section .katex-mathml math'), await count('section .katex'));
    assert.ok(await count('section .katex') >= 4, 'the plain equations typeset');
    assert.match(await page.evaluate(() => document.querySelector('section .katex-display annotation').textContent), /\\frac\{1\}\{2\}/);
    // The prose dollars are text.
    assert.match(await page.evaluate(() => document.body.textContent), /Prose with \$5 and \$18M stays prose/);
  });

  test('the unbaked deck under the bundle\'s config shows its TeX as text, and the open config typesets nothing', async (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    assert.equal(await arms.raw.page.evaluate(() => document.querySelector('mjx-container, section .katex')), null);
    assert.match(await arms.raw.page.evaluate(() => document.body.textContent), /And \$E = mc\^2\$ is math/);
    assert.equal(await arms.open.page.evaluate(() => document.querySelector('mjx-container')), null);
    assert.equal(await arms.open.page.evaluate(() => document.querySelectorAll('section .katex, section .katex-error').length), 8);
  });
});

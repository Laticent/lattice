/**
 * The Export-to-Marp bundle and the code plugin — real marp-cli: a shell command list is colored the
 * way Lattice colors it, and a block's `@code{…}` record line does not print as text.
 *
 * marp-core highlights with its OWN highlight.js, whose stock bash knows POSIX built-ins and nothing
 * a command list is made of: `npm`, `docker`, `kubectl` and every flag came out as plain text (0
 * tokens, observed on marp-cli 4.5.0). The bundle's `marp.config.cjs` now rebuilds bash on that
 * instance from the code plugin's shell grammar (lib/export/marp-bundle-html.js `ownShell`;
 * engineering/decisions/2026-10-15-code-plugin.md, defect 9). This renders a bundle with marp-cli
 * and reads the tokens back, with the config and without it, so the test proves both that the
 * config is what colors the block and that stock Marp still does not. It also opens the page in
 * Chromium and reads the panel's color, because a plain-slide fence in Marp is a bare `<pre>` that
 * the code plugin's CSS has to find without the class Lattice's own renderer adds.
 *
 * Local runs skip when the pinned marp-cli is not installed (test/helpers/marp-cli.js); CI fails instead (marp-kit-render.test.js
 * explains why a self-skipping gate is not a gate).
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { skipUnlessCI } = require('../../helpers/chrome');
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const { marpCli } = require('../../helpers/marp-cli');

const ROOT = path.join(__dirname, '..', '..', '..');
const EXPORT_CLI = path.join(ROOT, 'tools', 'export-marp.js');
const OUT = path.join(ROOT, '.scratch', 'marp-bundle-shell-grammar');
const TIMEOUT = 300000;

const DECK = `---
palette: indaco
---

# Ship it

\`\`\`bash
npm install @laticent/lattice
docker compose up -d --build
kubectl apply -f k8s/ --namespace prod
\`\`\`

---

# Configured

\`@code{numbers}\`
\`\`\`ts
const a = { b: 1 };
\`\`\`
`;

// The pinned, locked marp-cli (test/helpers/marp-cli.js): no registry fetch inside a test.
const MARP = marpCli();

function marp(args, cwd, timeout = TIMEOUT) {
  const env = { ...process.env, CHROME_NO_SANDBOX: '1' };
  if (!MARP.ok) return { status: null, stdout: '', stderr: MARP.reason };
  return MARP.run(['--no-stdin', ...args], { cwd, encoding: 'utf8', env, timeout });
}

/** The bash block's highlighted body, from a rendered HTML file. */
function bashBlock(file) {
  const m = /<code class="language-bash">([\s\S]*?)<\/code>/.exec(fs.readFileSync(file, 'utf8'));
  assert.ok(m, `${path.basename(file)} has no bash block`);
  return m[1];
}

describe('Export to Marp and the code plugin — real marp-cli', () => {
  let skip = null;
  let withConfig = '';
  let stock = '';
  let exported = '';
  let browser;
  let panel = null;

  before(async () => {
    const probe = marp(['--version'], ROOT, 90000);
    if (probe.status !== 0) {
      const reason = `no marp-cli to run (exit ${probe.status}): ${String(probe.stderr || '').slice(0, 300)}`;
      if (process.env.CI) throw new Error(`[marp-bundle-shell-grammar] ${reason}`);
      skip = reason;
      return;
    }
    fs.rmSync(OUT, { recursive: true, force: true });
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(path.join(OUT, 'deck.md'), DECK);
    const r = spawnSync(process.execPath, [EXPORT_CLI, path.join(OUT, 'deck.md'), path.join(OUT, 'out'), '--no-agent'], { cwd: ROOT, encoding: 'utf8', timeout: TIMEOUT });
    assert.equal(r.status, 0, `export-marp failed:\n${r.stdout}\n${r.stderr}`);
    const bundle = path.join(OUT, 'out', 'deck');
    exported = fs.readFileSync(path.join(bundle, 'deck.md'), 'utf8');
    const a = marp(['deck.md', '--config-file', 'marp.config.cjs', '-o', 'with-config.html'], bundle);
    assert.equal(a.status, 0, `marp failed:\n${a.stdout}\n${a.stderr}`);
    // An empty config file: marp-cli reads no config from the bundle, so this is stock Marp.
    fs.writeFileSync(path.join(bundle, 'empty.config.cjs'), 'module.exports = {};\n');
    const b = marp(['deck.md', '--config-file', 'empty.config.cjs', '-o', 'stock.html'], bundle);
    assert.equal(b.status, 0, `marp failed:\n${b.stdout}\n${b.stderr}`);
    withConfig = bashBlock(path.join(bundle, 'with-config.html'));
    stock = bashBlock(path.join(bundle, 'stock.html'));
    // The panel, read from the real page: a plain-slide fence is a bare <pre> in marp-cli, and the
    // code plugin's CSS has to find it without the class Lattice's own renderer adds.
    browser = await require('puppeteer').launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const page = await browser.newPage();
    await page.goto(require('node:url').pathToFileURL(path.join(bundle, 'with-config.html')).href, { waitUntil: 'networkidle0' });
    panel = await page.evaluate(() => {
      const pre = document.querySelector('section pre:has(> code.language-bash)');
      const section = pre.closest('section');
      const probe = document.createElement('i');
      probe.style.color = 'var(--code-bg)';
      section.append(probe);
      const want = getComputedStyle(probe).color;
      probe.remove();
      return { bg: getComputedStyle(pre).backgroundColor, want, slide: getComputedStyle(section).backgroundColor };
    });
  });

  after(async () => {
    await browser?.close();
  });

  test('the bundle colors each command as a built-in and each flag as a parameter', (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    for (const cmd of ['npm', 'docker', 'kubectl']) {
      assert.match(withConfig, new RegExp(`<span class="hljs-built_in">${cmd}</span>`), cmd);
    }
    for (const flag of ['-d', '--build', '-f', '--namespace']) {
      assert.match(withConfig, new RegExp(`<span class="hljs-params">${flag}</span>`), flag);
    }
  });

  test('stock Marp does not, so the config is what colors the block', (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    assert.doesNotMatch(stock, /hljs-params/);
    assert.doesNotMatch(stock, /<span class="hljs-built_in">(?:npm|docker|kubectl)<\/span>/);
  });

  test('a fence on a plain slide sits on the code panel, as it does in the engine', (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    assert.equal(panel.bg, panel.want, 'the <pre> paints --code-bg');
    assert.notEqual(panel.bg, panel.slide, 'and that is not the slide background');
  });

  // Not a marp-cli question, but this file already runs the CLI export: the bundle's deck carries no
  // record line (withoutCodeRecords), since Marp has no rule that reads one.
  test('the exported deck carries the block and no record line', (t) => {
    const why = skipUnlessCI(Boolean(skip), skip);
    if (why) return t.skip(why);
    assert.match(exported, /```ts\nconst a = \{ b: 1 \};\n```/);
    assert.doesNotMatch(exported, /@code\{/);
  });
});

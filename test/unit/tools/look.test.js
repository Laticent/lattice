/**
 * tools/look.mjs — the visual QA front door: it routes a target to the right capture, and renders a
 * deck's dark pass from a copy whose front matter ends in `color-mode: dark`. The capture itself is
 * capture.mjs, tested in capture-scripts.test.js; the end-to-end run is the PR's evidence.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const load = () => import(path.join(ROOT, 'tools/look.mjs'));

test('a target routes to a deck render, a PDF capture or a web capture', async () => {
  const { kindOf } = await load();
  assert.equal(kindOf('examples/a11y.md'), 'deck');
  assert.equal(kindOf('out/Deck.PDF'), 'pdf');
  assert.equal(kindOf('http://127.0.0.1:4321/studio/'), 'web');
  assert.equal(kindOf('https://example.com/report.pdf'), 'web', 'a URL is a page, whatever it ends in');
  assert.equal(kindOf('site/index.html'), 'web');
});

test('the dark copy ends its front matter with color-mode: dark, so it wins over an earlier key', async () => {
  const { withColorMode } = await load();
  const { frontMatterLine } = await import(path.join(ROOT, 'lib/core/front-matter-line.mjs'));
  const { frontMatterMatch } = await import(path.join(ROOT, 'lib/core/front-matter-fence.mjs'));
  const deck = '---\nmarp: true\ncolor-mode: light\n---\n\n# Hello\n';
  const out = withColorMode(deck, 'dark');
  assert.deepEqual(frontMatterLine(frontMatterMatch(out)[1], 'color-mode'), ['color-mode: dark', 'dark']);
  assert.ok(out.endsWith('---\n\n# Hello\n'), 'the slides are untouched');
});

test('a deck with no front matter gets one, and CRLF and a BOM are kept straight', async () => {
  const { withColorMode } = await load();
  assert.equal(withColorMode('# Hello\n', 'dark'), '---\ncolor-mode: dark\n---\n\n# Hello\n');
  assert.equal(withColorMode('﻿---\r\npalette: indaco\r\n---\r\n# Hi\r\n', 'dark'), '---\r\npalette: indaco\r\ncolor-mode: dark\r\n---\r\n# Hi\r\n');
});

test('takeFlag pulls one flag and its value and leaves the rest in order', async () => {
  const { takeFlag } = await load();
  assert.deepEqual(takeFlag(['--pages', '2', '--out', 'x', '--full'], '--out'), ['x', ['--pages', '2', '--full']]);
  assert.deepEqual(takeFlag(['--full'], '--out'), [undefined, ['--full']]);
});

test('look drives the published capture script, not a copy of it', async () => {
  const { CAPTURE } = await load();
  assert.equal(path.relative(ROOT, CAPTURE), 'design/kit/src/review-screen/scripts/capture.mjs');
  assert.ok(fs.existsSync(CAPTURE));
});

test('a failed capture names the docs install only when the repo Playwright is missing', () => {
  const { captureHint } = require(path.join(ROOT, 'tools/lib/capture-env.js'));
  assert.match(captureHint(path.join(ROOT, 'no-such-root')), /cd docs && npm ci/);
  const fake = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'look-hint-'));
  try {
    fs.mkdirSync(path.join(fake, 'docs', 'node_modules', 'playwright'), { recursive: true });
    assert.equal(captureHint(fake), null);
  } finally {
    fs.rmSync(fake, { recursive: true, force: true });
  }
});

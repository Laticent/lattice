/**
 * An export keeps the deck's own canvas unless `--size` asks for another (lib/core/export-canvas.js), through the real CLI.
 *
 * A 4K deck's PDF used to render at HD by default (960 x 540 pt), which drew its lines 3x heavier than its goldens; the
 * owner's 2026-12-05 decision made the CLI honor `size:`. `a.pdf --player` writes the player as `a.html` from the SAME
 * render, and the player never follows the canvas (tools/verify-player-input.mjs "4K: the deck keeps its OWN canvas").
 * Both the extension and the extensionless sidecar forms are driven.
 */
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-player-canvas-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const deck = path.join(tmp, 'four-k.md');
fs.writeFileSync(deck, '---\nsize: 4k\npalette: indaco\n---\n\n# Four K\n\nOne slide.\n');

function render(out, extra = ['--quiet']) {
  const r = spawnSync(process.execPath, ['lattice.js', deck, out, ...extra], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}
const pageWidthPt = (pdf) => Number(/Page size:\s+([\d.]+) x/.exec(spawnSync('pdfinfo', [pdf], { encoding: 'utf8' }).stdout)[1]);
const playerIs4k = (html) => fs.readFileSync(html, 'utf8').includes('3840px');

test('`a.pdf --player` and an extensionless `--player` keep a 4K deck at 4K, the player and the PDF beside it', { timeout: 240_000 }, () => {
  render(path.join(tmp, 'with-ext.pdf'), ['--quiet', '--player']);
  assert.ok(playerIs4k(path.join(tmp, 'with-ext.html')), 'the player beside a .pdf keeps 3840px');
  assert.equal(pageWidthPt(path.join(tmp, 'with-ext.pdf')), 2880, 'one render serves both, so the PDF is 4K too');

  render(path.join(tmp, 'sidecar'), ['--quiet', '--player']);
  assert.ok(playerIs4k(path.join(tmp, 'sidecar.html')), 'the extensionless sidecar player keeps 3840px');
});

test('a plain run exports a 4K deck\'s PDF at 4K and says what that costs; --size hd lowers it, player run included', { timeout: 240_000 }, () => {
  const stdout = render(path.join(tmp, 'plain.pdf'), []);
  assert.equal(pageWidthPt(path.join(tmp, 'plain.pdf')), 2880, 'the deck\'s own 4K, not HD\'s 960');
  assert.match(stdout, /--size hd makes the file typically 1\.6x smaller/, 'says what 4K costs and the way down');

  render(path.join(tmp, 'lowered.pdf'), ['--size', 'hd']);
  assert.equal(pageWidthPt(path.join(tmp, 'lowered.pdf')), 960, 'an asked --size wins over the deck');

  render(path.join(tmp, 'asked.pdf'), ['--quiet', '--player', '--size', 'hd']);
  assert.equal(pageWidthPt(path.join(tmp, 'asked.pdf')), 960, 'an asked --size wins over the player rule');
  assert.ok(!playerIs4k(path.join(tmp, 'asked.html')));
});

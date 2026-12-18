/**
 * `montageTriptych` and `pngsToPdf` say WHY they made nothing.
 *
 * golden-diff printed "ImageMagick `montage`/`convert` missing on the runner" for every failed
 * montage. On #3248, and on every PR with changed slides since at least 2026-11-16, ImageMagick
 * was installed, so the line hid the real failure. On a null return each now records the reason
 * in `lastError`, and golden-diff prints it.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { montageTriptych, pngsToPdf, keepMontageError } = require('../../../tools/pixel-check.js');

test('a page with no before image names the missing side', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'montage-err-'));
  try {
    const out = montageTriptych({ page: 4, oldPng: null, newPng: path.join(dir, 'new.png') }, path.join(dir, 'm.png'));
    assert.equal(out, null);
    assert.match(montageTriptych.lastError, /^page 4: no before image/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Stub `montage` and `convert` that fail the way ImageMagick does, so the test needs no ImageMagick and
// passes or fails on pixel-check.js alone (HARD RULE #32): CI's unit job does not install it.
test('a montage or PDF ImageMagick rejects reports ImageMagick\'s own message', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'montage-err-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  for (const tool of ['montage', 'convert']) {
    fs.writeFileSync(path.join(bin, tool), `#!/bin/sh\necho "${tool}-im6.q16: improper image header" >&2\nexit 1\n`, { mode: 0o755 });
  }
  const savedPath = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${savedPath}`;
  try {
    const a = path.join(dir, 'old.png');
    const b = path.join(dir, 'new.png');
    fs.writeFileSync(a, 'x');
    fs.writeFileSync(b, 'x');
    assert.equal(montageTriptych({ page: 1, oldPng: a, newPng: b }, path.join(dir, 'm.png')), null);
    assert.equal(montageTriptych.lastError, 'montage exited 1: montage-im6.q16: improper image header');
    assert.equal(pngsToPdf([a], path.join(dir, 'out.pdf')), null);
    assert.equal(pngsToPdf.lastError, 'convert exited 1: convert-im6.q16: improper image header');
  } finally {
    process.env.PATH = savedPath;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Maker-checker on #3290: golden-diff showed only the LAST failure, so one routine added page after a real
// ImageMagick error blamed the page. The first ImageMagick error wins, and each reason names its golden.
test('an ImageMagick error is reported over a page added or removed, with the golden it came from', () => {
  const page = 'page 9: no before image (a page added or removed)';
  const magick = 'montage exited 1: montage-im6.q16: unable to read font';
  let kept = keepMontageError('', magick, 'examples/a.pdf');
  kept = keepMontageError(kept, page, 'examples/b.pdf');
  assert.equal(kept, `examples/a.pdf ${magick}`, 'a later added page does not hide the tool error');
  assert.equal(keepMontageError(`examples/b.pdf ${page}`, magick, 'examples/c.pdf'), `examples/c.pdf ${magick}`, 'a tool error replaces a missing tile');
  assert.equal(keepMontageError(`examples/a.pdf ${magick}`, 'montage exited 1: other', 'examples/d.pdf'), `examples/a.pdf ${magick}`, 'the first tool error stays');
  assert.equal(keepMontageError('', undefined, 'examples/e.pdf'), '');
});

// 68 PRs by 2026-12-18 posted no images because ImageMagick found no font for the title ("unable to read
// font '(null)'") on that runner. The title now names a font FILE that ships in the repo. A stub `montage`
// records its arguments, so this needs no ImageMagick (HARD RULE #32).
test('a titled montage names a committed font file, so the title never depends on the runner', () => {
  const { MONTAGE_FONT } = require('../../../tools/pixel-check.js');
  assert.ok(fs.existsSync(MONTAGE_FONT), `${MONTAGE_FONT} is missing`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'montage-font-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  const argsFile = path.join(dir, 'args.txt');
  // Write each argument on its own line, then create the output (the last argument), as montage would.
  fs.writeFileSync(path.join(bin, 'montage'), `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > "${argsFile}"\nfor a in "$@"; do last="$a"; done\n: > "$last"\n`, { mode: 0o755 });
  const savedPath = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${savedPath}`;
  try {
    const a = path.join(dir, 'old.png');
    const b = path.join(dir, 'new.png');
    fs.writeFileSync(a, 'x');
    fs.writeFileSync(b, 'x');
    const out = path.join(dir, 'm.png');
    assert.equal(montageTriptych({ page: 2, oldPng: a, newPng: b }, out, { title: 'big-number · light · slide 2' }), out);
    const args = fs.readFileSync(argsFile, 'utf8').split('\n');
    const at = args.indexOf('-font');
    assert.ok(at >= 0, `no -font in ${args.join(' ')}`);
    assert.equal(args[at + 1], MONTAGE_FONT);
    assert.ok(at < args.indexOf('-title'), '-font must come before -title, or the title is set in the default font');
  } finally {
    process.env.PATH = savedPath;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

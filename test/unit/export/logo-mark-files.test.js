const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { inlineLogoMarks } = require('../../../lib/export/logo-mark-files.js');

const FILES = path.join(__dirname, '../../../examples/media/logo-files');
const mark = (src) => `<span class="logo-mark" role="img" aria-label="Acme" style="--logo-mask:url('${src}')"></span>`;
const inline = (src, confine) => inlineLogoMarks(mark(src), pathToFileURL(`${FILES}/`).href, confine);

test('an SVG mark becomes the real <svg>, and keeps its name', () => {
  const out = inline('northwind.svg');
  assert.match(out, /^<span class="logo-mark logo-mark-svg" role="img" aria-label="Acme"><svg /);
});

test('an SVG of one color takes the ink, one of a gradient is a mask, and one of more colors keeps them', () => {
  const colors = (src) => inlineLogoMarks(mark(src), pathToFileURL(`${path.join(FILES, '../logo-colors')}/`).href);
  for (const file of ['one-color.svg', 'style-sheet.svg']) {
    assert.match(colors(file), /<svg [^>]*fill="(?:currentColor|none)"/);
    assert.doesNotMatch(colors(file), /#[0-9a-f]{6}|"white"/i);
  }
  assert.match(colors('gradient.svg'), /--logo-mask:url\('data:image\/svg\+xml;base64,/);
  assert.match(colors('two-colors.svg'), /<svg [\s\S]*#c8102e[\s\S]*#012169/);
});

test('two logos on one page keep their own class names and ids', () => {
  const base = pathToFileURL(`${path.join(FILES, '../logo-colors')}/`).href;
  const out = inlineLogoMarks(mark('style-sheet.svg') + mark('style-sheet.svg') + mark('two-colors.svg'), base);
  assert.doesNotMatch(out, /<style|class="[^"]*st0/);
  assert.match(out, /clip-path="url\(#logo-2-clip0\)".*id="logo-2-clip0"/s);
});

for (const type of ['png', 'webp', 'avif', 'gif']) {
  test(`a ${type} mark stays a mask, with the file's own bytes in it, and nothing of it becomes text`, () => {
    const bytes = fs.readFileSync(path.join(FILES, `northwind.${type}`)).toString('base64');
    assert.equal(inline(`northwind.${type}`), mark(`data:image/${type};base64,${bytes}`));
  });
}

test('the bytes decide the type, not the name', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logo-mark-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.copyFileSync(path.join(FILES, 'northwind.png'), path.join(dir, 'named.svg'));
  fs.copyFileSync(path.join(FILES, 'northwind.svg'), path.join(dir, 'named.png'));
  const base = pathToFileURL(`${dir}/`).href;
  assert.match(inlineLogoMarks(mark('named.svg'), base), /url\('data:image\/png;base64,/);
  assert.match(inlineLogoMarks(mark('named.png'), base), /><svg /);
});

test('an SVG that opens with a long comment is still an SVG, and a name with & is read', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logo-mark-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const svg = fs.readFileSync(path.join(FILES, 'northwind.svg'), 'utf8');
  fs.writeFileSync(path.join(dir, 'long.svg'), `<!-- ${'license '.repeat(500)}-->\n${svg}`);
  fs.writeFileSync(path.join(dir, 'A&B.svg'), svg);
  fs.copyFileSync(path.join(FILES, 'northwind.png'), path.join(dir, 'A&B.png'));
  fs.writeFileSync(path.join(dir, 'code.js'), "const a = '<svg >';");
  const base = pathToFileURL(`${dir}/`).href;
  assert.match(inlineLogoMarks(mark('long.svg'), base), /"><svg /);
  assert.match(inlineLogoMarks(mark('A&amp;B.svg'), base), /><svg /);
  assert.match(inlineLogoMarks(mark('A&amp;B.png'), base), /url\('data:image\/png;base64,/);
  assert.equal(inlineLogoMarks(mark('code.js'), base), mark('code.js'));
});

test('one logo on a white background that opens with an XML line leaves its wall packed', (t) => {
  const { stampWall } = require('../../../lib/core/logo-wall-pack.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logo-mark-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.copyFileSync(path.join(FILES, 'northwind.svg'), path.join(dir, 'a.svg'));
  fs.writeFileSync(path.join(dir, 'b.svg'), '<?xml version="1.0"?>\n<svg viewBox="0 0 200 80"><rect width="200" height="80" fill="#fff"/><path fill="#123" d="M0 0h9v9z"/></svg>');
  const wall = `<section class="logo-wall"><div class="cell-stage"><ul>${['a', 'b', 'a', 'b', 'a'].map((f) => `<li>${mark(`${f}.svg`)}</li>`).join('')}</ul></div></section>`;
  assert.match(stampWall(inlineLogoMarks(wall, pathToFileURL(`${dir}/`).href)), /<ul[^>]* data-logo-wall="packed"/);
});

test('an SVG with errors a page forgives is put right for its mask', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'logo-mark-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'broken.svg'), '<svg viewBox="0 0 9 9"><linearGradient id="g"/><g><rect width="9" height="9" fill="url(#g)"></svg>');
  const [, data] = /base64,([^']+)/.exec(inlineLogoMarks(mark('broken.svg'), pathToFileURL(`${dir}/`).href));
  assert.match(Buffer.from(data, 'base64').toString(), /^<svg xmlns=.*<rect width="9" height="9" fill="url\(#g\)"\/>/);
});

test('a remote mark, a missing file, one the deck may not read and one that is no picture are left as they are', () => {
  for (const src of ['https://example.com/a.png', 'data:image/png;base64,AA==', 'missing.png', '../../../package.json']) assert.equal(inline(src), mark(src));
  assert.equal(inline('northwind.png', { allows: () => false }), mark('northwind.png'));
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fileSvg, inkedSvg } = require('../../../lib/export/logo-ink.js');

const svg = (inner, root = '') => `<svg viewBox="0 0 10 10"${root}>${inner}</svg>`;
const ink = (inner, root) => inkedSvg(svg(inner, root), 'p-');

test('every solid color becomes the ink, and no color stays none', () => {
  assert.equal(ink('<path fill="#123456" stroke="red" d="M0 0"/>'), '<svg fill="currentColor" viewBox="0 0 10 10"><path fill="currentColor" stroke="currentColor" d="M0 0"/></svg>');
  assert.equal(ink('<g fill="none" stroke="rgb(1, 2, 3)"><path d="M0 0"/></g>', ' fill="none"'), '<svg viewBox="0 0 10 10" fill="none"><g fill="none" stroke="currentColor"><path d="M0 0"/></g></svg>');
  assert.match(ink("<path style='fill:#fff !important;stroke-width:2;stroke:none' d='M0 0'/>"), /style='fill:currentColor!important;stroke-width:2;stroke:none'/);
});

test('a style sheet of classes is inked, and its names are this logo’s own', () => {
  assert.match(ink('<style>.a,.b{fill:#fff;opacity:.5}.c{stroke:blue}</style><path class="a c" d="M0 0"/>'), /<style>\.p-a,\.p-b\{fill:currentColor;opacity:\.5\}\.p-c\{stroke:currentColor\}<\/style><path class="p-a p-c"/);
});

for (const [why, inner] of Object.entries({
  'a picture': '<image href="a.png"/>',
  'a gradient': '<path fill="url(#a)"/>',
  'a see-through color': '<path fill="rgba(0,0,0,.2)"/>',
  'a see-through rgb()': '<path fill="rgb(0 0 0 / 20%)"/>',
  'an eight-digit color': '<path fill="#11223344"/>',
  transparent: '<path fill="transparent"/>',
  'a variable': '<path style="fill:var(--x)"/>',
  'a mask': '<g mask="url(#m)"><path/></g>',
  'a filter': '<g filter="url(#f)"><path/></g>',
  'a style on every path': '<style>path{fill:red}</style><path/>',
  'a style by color scheme': '<style>@media (prefers-color-scheme:dark){.a{fill:#fff}}</style><path class="a"/>',
  'a word that is no color': '<path fill="foo"/>',
  'words with no font named': '<text x="1">Acme</text>',
  'a script': '<script>1</script>',
  'a handler': '<path onclick="x()"/>',
  'a > in an attribute': '<path data-a="x>y" fill="red"/>',
})) test(`${why} is left to the mask`, () => assert.equal(ink(inner), null));

test('an <svg> named in a comment is not the logo', () => assert.equal(inkedSvg(`<!-- <svg> by Acme -->${svg('<path/>')}`, 'p-'), null));

test('an XML line and a doctype are dropped, and one with entities is left to the mask', () => {
  assert.match(inkedSvg(`<?xml version="1.0"?><!DOCTYPE svg PUBLIC "a" "b">${svg('<path/>')}`, 'p-'), /^<svg /);
  assert.equal(inkedSvg(`<!DOCTYPE svg [<!ENTITY a "b">]>${svg('<path/>')}`, 'p-'), null);
});

test('words that name their font are inked', () => assert.match(ink('<text font-family="Arial" fill="#123">Acme</text>'), /<text font-family="Arial" fill="currentColor">/));

test('a style closed with a space in its tag is read like any other', () => {
  assert.match(ink('<style>.a{fill:#fff}</style ><path class="a"/>'), /<style>\.p-a\{fill:currentColor\}<\/style><path class="p-a"/);
});

test('a drawing with a size and no viewBox gets one, so it scales; one with neither is left to the mask', () => {
  assert.match(inkedSvg('<svg width="1200" height="400px"><path/></svg>', 'p-'), /^<svg fill="currentColor" viewBox="0 0 1200 400" width="1200"/);
  assert.equal(inkedSvg('<svg width="100%" height="100%"><path/></svg>', 'p-'), null);
});

test('one that is not centered is left to the mask', () => assert.equal(ink('<path/>', ' preserveAspectRatio="xMinYMin meet"'), null));

test('a size or a ground set in the root’s own style is left to the mask', () => {
  for (const style of ['width:60px', 'background:#fff']) assert.equal(ink('<path/>', ` style="${style}"`), null);
});

test('fileSvg puts right what a page forgives and a file does not', () => {
  const file = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><title>A &amp; B</title><path/></svg>';
  assert.equal(fileSvg(file), file);
  assert.equal(fileSvg('<!-- a license --><svg><title>A & B</title><path/></svg>'), file);
  assert.match(fileSvg('<svg><title>A&nbsp;B &#38; &lt;</title></svg>'), /A&amp;nbsp;B &#38; &lt;/);
});

test('fileSvg gives nothing for one no browser reads as a file', () => {
  for (const bad of ['<svg><g><path/></svg>', '<svg><path></svg>', '<svg><path fill=#123 /></svg>']) assert.equal(fileSvg(bad), null);
});

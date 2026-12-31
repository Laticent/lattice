const { test } = require('node:test');
const assert = require('node:assert/strict');
const { inkedSvg } = require('../../../lib/export/logo-ink.js');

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
  'a script': '<script>1</script>',
  'a handler': '<path onclick="x()"/>',
  'a > in an attribute': '<path data-a="x>y" fill="red"/>',
})) test(`${why} is left to the mask`, () => assert.equal(ink(inner), null));

test('an <svg> named in a comment is not the logo', () => assert.equal(inkedSvg(`<!-- <svg> by Acme -->${svg('<path/>')}`, 'p-'), null));

test('an XML line and a doctype are dropped, and one with entities is left to the mask', () => {
  assert.match(inkedSvg(`<?xml version="1.0"?><!DOCTYPE svg PUBLIC "a" "b">${svg('<path/>')}`, 'p-'), /^<svg /);
  assert.equal(inkedSvg(`<!DOCTYPE svg [<!ENTITY a "b">]>${svg('<path/>')}`, 'p-'), null);
});

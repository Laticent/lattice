const { test } = require('node:test');
const { JSDOM } = require('jsdom');
const assert = require('node:assert/strict');
const { fileSvg, inkedSvg, needsItsColors } = require('../../../lib/export/logo-ink.js');

const svg = (inner, root = '') => `<svg viewBox="0 0 10 10"${root}>${inner}</svg>`;
const ink = (inner, root) => inkedSvg(svg(inner, root), 'p-');

test('every solid color becomes the ink, and no color stays none', () => {
  assert.equal(ink('<path fill="#123456" stroke="red" d="M0 0"/>'), '<svg fill="currentColor" viewBox="0 0 10 10"><path fill="currentColor" stroke="currentColor" d="M0 0"/></svg>');
  assert.equal(ink('<g fill="none" stroke="rgb(1, 2, 3)"><path d="M0 0"/></g>', ' fill="none"'), '<svg viewBox="0 0 10 10" fill="none"><g fill="none" stroke="currentColor"><path d="M0 0"/></g></svg>');
  assert.match(ink("<path style='fill:#fff !important;stroke-width:2;stroke:none' d='M0 0'/>"), /style='fill:currentColor!important;stroke-width:2;stroke:none'/);
});

test('a style sheet of classes is written on the shapes, in its own order, and the tag’s own style wins', () => {
  assert.match(ink('<style>.a,.b{fill:#fff;opacity:.5}.c{stroke:blue}</style><path class="c a" style="opacity:1" d="M0 0"/>'), /><path style="fill:currentColor;opacity:\.5;stroke:currentColor;opacity:1" d="M0 0"\/>/);
  assert.match(ink('<path class="a"/><style>.a{fill:none}</style>'), /<path style="fill:none"\/><\/svg>/);
  assert.equal(ink('<style media="print">.a{fill:none}</style><path class="a"/>'), null);
});

test('what Illustrator and CorelDRAW write on the root does not stop the ink', () => {
  for (const style of ['enable-background:new 0 0 9 9;', 'fill-rule:evenodd;clip-rule:evenodd;stroke-width:2']) assert.match(ink('<path/>', ` style="${style}"`), /^<svg fill="currentColor"/);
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

test('words that name their font and size are inked, and one that leaves either to the page is not', () => {
  const words = '<text font-family="Arial" font-size="9" fill="#123">Acme</text>';
  assert.match(ink(words), /<text font-family="Arial" font-size="9" fill="currentColor">/);
  assert.equal(ink('<text font-family="Arial">Acme</text>'), null);
  assert.equal(ink(`${words}<text font-size="9">Co</text>`), null);
});

test('a style closed with a space in its tag is read like any other', () => {
  assert.match(ink('<style>.a{fill:#fff}</style ><path class="a"/>'), /<path style="fill:currentColor"\/>/);
});

test('a drawing with a size and no viewBox gets one, so it scales; one with neither is left to the mask', () => {
  assert.match(inkedSvg('<svg width="1200" height="400px"><path/></svg>', 'p-'), /^<svg fill="currentColor" viewBox="0 0 1200 400" width="1200"/);
  assert.equal(inkedSvg('<svg width="100%" height="100%"><path/></svg>', 'p-'), null);
});

test('one that is not centered is left to the mask', () => assert.equal(ink('<path/>', ' preserveAspectRatio="xMinYMin meet"'), null));

test('a size or a ground set in the root’s own style is left to the mask', () => {
  for (const style of ['width:60px', 'fill:red; max-height : 9px', 'background-color:#fff']) assert.equal(ink('<path/>', ` style="${style}"`), null);
});

test('fileSvg leaves a sound file alone', () => {
  const file = '<svg xmlns="http://www.w3.org/2000/svg"><!-- a --><title>A &amp; B</title><path/></svg>';
  assert.equal(fileSvg(file), file);
  assert.equal(fileSvg(`<?xml version="1.0"?><!-- ${'license '.repeat(500)}-->${file}`), file, 'and starts at the drawing, where the player looks for it');
  const entities = `<!DOCTYPE svg [<!ENTITY a "b">]>${file}`;
  assert.equal(fileSvg(entities), entities, 'but not without what it names');
});

for (const [why, bad] of Object.entries({
  'no xmlns': '<svg><path/></svg>',
  'a bare &': '<svg><title>A & B&nbsp;</title><path/></svg>',
  'an attribute with no value': '<svg data-v-7ba5bd90><path/></svg>',
  'an attribute twice': '<svg><path d="M0 0" d="M1 1"/></svg>',
  'no quotes': '<svg><path fill=#123 /></svg>',
  'a prefix nobody declared': '<svg serif:id="a"><sodipodi:namedview/><path inkscape:label="b"/></svg>',
  'xlink with no declaration': '<svg><use xlink:href="#a"/><path/></svg>',
  '-- in a comment': '<svg><!-- a -- b --><path/></svg>',
  'words after the drawing': '<svg><path/></svg> more',
  'two drawings': '<svg><path/></svg><svg/>',
  'a < in an attribute': '<svg aria-label="a<b"><path/></svg>',
  capitals: '<SVG viewbox="0 0 9 9"><path/></SVG>',
  'a tag left open': '<svg><g><path/></svg>',
})) test(`fileSvg makes a file a browser draws of one with ${why}`, () => {
  const { DOMParser } = new JSDOM('').window;
  const root = new DOMParser().parseFromString(fileSvg(bad), 'image/svg+xml').documentElement;
  assert.equal(root.namespaceURI, 'http://www.w3.org/2000/svg');
  assert.equal(root.getElementsByTagName('path').length, 1);
});

test('a logo that paints white on another color keeps its own colors, and no other does', () => {
  const ground = '<rect width="9" height="9" fill="#fff"/>';
  for (const inner of [
    `${ground}<path fill="#123"/>`,
    `${ground}<path/>`,
    '<circle r="4" fill="navy"/><path style="fill: rgb(255,255,255)"/>',
    '<style>.a{fill:#FEFEFE;}.b{fill:#123}</style><rect class="a"/><path class="b"/>',
    '<path fill="url(#g)"/><path fill="white"/>',
  ]) assert.equal(needsItsColors(svg(inner)), true, inner);
  for (const inner of [
    '<path fill="#fff"/><path stroke="white" fill="none"/>',
    '<g fill="#fff"><path/></g>',
    '<path fill="#123"/><path fill="#c00"/>',
    '<clipPath id="c"><rect fill="white"/></clipPath><path fill="#123"/>',
    '<sodipodi:namedview pagecolor="#ffffff"/><path fill="#123"/>',
    '<path/>',
  ]) assert.equal(needsItsColors(svg(inner)), false, inner);
});

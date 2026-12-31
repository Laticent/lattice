const { test } = require('node:test');
const { JSDOM } = require('jsdom');
const assert = require('node:assert/strict');
const { fileSvg, inkedSvg, ownColorSvg } = require('../../../lib/export/logo-ink.js');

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
  assert.match(ink('<style>/* one } */.a{/* two */fill:none}</style><path class="a"/>'), /<path style="fill:none"\/>/);
  assert.equal(ink('<style media="print">.a{fill:none}</style><path class="a"/>'), null);
});

test('colors for a dark screen are left out: a slide does not turn dark with the screen it is on', () => {
  assert.match(ink('<style>.a{stroke:#123}@media(prefers-color-scheme:dark){.a{stroke:none}.b{fill:red}}.b{fill:none}</style><path class="a b"/>'), /<path style="stroke:currentColor;fill:none"\/>/);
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
  'a style by the size of the screen': '<style>@media (max-width:9px){.a{fill:none}}</style><path class="a"/>',
  'a word that is no color': '<path fill="foo"/>',
  'words with no font named': '<text x="1">Acme</text>',
  'a style that moves it on the slide': '<style>.a{position:fixed;inset:0;fill:red}</style><path class="a"/>',
  'the same on a shape': '<path style="position:absolute"/>',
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

test('one that spills out of its box is left to the mask', () => assert.equal(ink('<path/>', ' overflow="visible"'), null));

test('a size, a ground or a place set in the root’s own style is left to the mask', () => {
  for (const style of ['width:60px', 'fill:red; max-height : 9px', 'background-color:#fff', 'position:absolute', 'padding:9px', 'overflow:visible', 'display:none']) assert.equal(ink('<path/>', ` style="${style}"`), null);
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

test('a logo in its own colors carries its style sheet on its shapes, and names no other logo has', () => {
  const sheet = '<style>.a{fill:#fff}.b{fill:#123}</style><g clip-path="url(#c)"><rect class="a" width="10" height="10"/><path class="b" d="M0 0h9v9z"/></g><clipPath id="c"><rect/></clipPath>';
  const out = ownColorSvg(svg(sheet), 'p-');
  assert.equal(out, svg('<g clip-path="url(#p-c)"><rect style="fill:#fff" width="10" height="10"/><path style="fill:#123" d="M0 0h9v9z"/></g><clipPath id="p-c"><rect/></clipPath>'));
  assert.equal(ownColorSvg(svg('<path class="b"/>'), 'p-'), null, 'and one that takes the ink is not its business');
});

test('a logo in its own colors that cannot be rewritten goes in as it is, from its <svg> on', () => {
  const file = svg('<rect width="10" height="10" fill="url(#g)"/><path fill="#123"/>');
  assert.equal(ownColorSvg(`<?xml version="1.0"?>\n<!-- made by hand -->\n${file}\n`, 'p-'), file);
  assert.equal(ownColorSvg(`<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "b">]>${file}`, 'p-'), `<!DOCTYPE svg [<!ENTITY a "b">]>${file}`);
});

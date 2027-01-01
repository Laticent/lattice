const { test } = require('node:test');
const assert = require('node:assert/strict');
const { needsItsColors } = require('../../../lib/export/logo-colors.js');

const svg = (inner, root = '') => `<svg viewBox="0 0 200 80"${root}>${inner}</svg>`;
const needs = (inner, root) => needsItsColors(svg(inner, root), 0);
const SIZE = 'width="200" height="80"';
const WHITE = `<rect ${SIZE} fill="#fff"/>`;
const VIEW_PATH = 'd="M0 0h200v80H0z"';
const BADGE = '<ellipse cx="100" cy="40" rx="98" ry="39"';
const ON_IT = 'd="M60 25h20v30h-20zM90 30h60v20h-60z"';
const MARK = '<path fill="#0B3C5D" d="M20 20h40v40h-40z"/>';

for (const [why, inner, root] of [
  ['a white background', WHITE + MARK],
  ['white letters in a badge', `<circle r="40" fill="navy"/><path style="fill: rgb(255,255,255)"/>`],
  ['black by default on white', `${WHITE}<path/>`],
  ['black by default, with a class that names no color', `${WHITE}<path class="logo"/>`],
  ['black by default, with a rule that names no color', `<style>.a{fill:#fff}.b{fill-rule:evenodd}</style><rect class="a" ${SIZE}/><path class="b"/>`],
  ['a polyline, black by default', `${WHITE}<polyline points="20,20 60,20 60,60"/>`],
  ['the slide’s own color on white', `${WHITE}<path fill="currentColor"/>`],
  ['white said by a group that ends before the mark', `<g fill="#fff"><rect ${SIZE}/></g><path/>`],
  ['white said by the root’s style', `<rect ${SIZE}/><path style="fill:#000"/>`, ' style="fill:#fff"'],
  ['a white background on the root itself', MARK, ' style="background:#fff"'],
  ['a comment before the color', `<style>.a{/*bg*/fill:#fff}.b{fill:#123}</style><rect class="a" ${SIZE}/><path class="b"/>`],
  ['a style sheet by tag and by id', `<style>rect{fill:#fff}#m{fill:#123}</style><rect ${SIZE}/><path id="m"/>`],
  ['a color in a variable', `<style>:root{--w:#fff}</style><rect ${SIZE} style="fill:var(--w)"/>${MARK}`],
  ['white that lets a little through', `<rect ${SIZE} fill="rgba(255,255,255,.9)"/>${MARK}`],
  ['white that lets a little through, in eight digits', `<rect ${SIZE} fill="#ffffffee"/>${MARK}`],
  ['a white ground drawn by reuse', `<defs><path id="p" d="M0 0h200v80h-200z"/></defs><use href="#p" fill="#fff"/><path/>`],
  ['a light gray ground', `<rect ${SIZE} fill="#f2f2f2"/>${MARK}`],
  ['a yellow ground', `<rect ${SIZE} fill="#ffcc00"/><path fill="#000"/>`],
  ['a dark ground under everything', `<rect width="100%" height="100%" fill="#123"/><path fill="#c60"/>`],
  ['a gradient under everything', `<rect ${SIZE} fill="url(#g)"/>${MARK}`],
  ['a white mark on a gradient', '<path fill="url(#g)"/><path fill="white"/>'],
  ['a light plate that turns dark on a dark screen', `<style>.p{fill:#f6f1ea}.s{fill:#123}@media(prefers-color-scheme:dark){.p{fill:#15171c}.s{fill:#234}}</style><rect class="p"/><path class="s"/>`],
  ['a style sheet that names its colors in an @media for all', `<style>@media all{.p{fill:#fff}.s{fill:#123}}</style><rect class="p"/><path class="s"/>`],
  ['a yellow ground drawn as a path', `<path fill="#ffcc00" ${VIEW_PATH}/><path d="M20 20h40v40h-40z"/>`],
  ['a red ground drawn as a path, with navy on it', `<path fill="#e30613" ${VIEW_PATH}/><path fill="#003366" d="M20 20h40v40h-40z"/>`],
  ['a ground drawn as a polygon', `<polygon fill="#ffcc00" points="0,0 200,0 200,80 0,80"/><path d="M20 20h40v40h-40z"/>`],
  ['a ground moved into place', `<g transform="translate(-10 -10)"><rect x="10" y="10" ${SIZE} fill="#ffcc00"/></g><path d="M20 20h40v40h-40z"/>`],
  ['a near-white gradient drawn as a path', `<linearGradient id="g"><stop stop-color="#fff"/><stop offset="1" stop-color="#eee"/></linearGradient><path fill="url(#g)" d="M0 0h190v70H0z"/><path fill="#123" d="M20 20h40v40h-40z"/>`],
  ['gold on black', `${BADGE} fill="#111"/><path fill="#ffc107" ${ON_IT}/>`],
  ['black on yellow', `${BADGE} fill="#ffcc00"/><path ${ON_IT}/>`],
  ['light blue on navy', `${BADGE} fill="#003366"/><path fill="#8ecae6" ${ON_IT}/>`],
  ['orange on navy', `${BADGE} fill="#003366"/><path fill="#f7941d" ${ON_IT}/>`],
  ['white on orange', `${BADGE} fill="#f7941d"/><path fill="#fff" ${ON_IT}/>`],
  ['dark on light gray', `<path fill="#d3d3d3" d="M0 0h190v70H0z"/><path fill="#111" d="M20 20h40v40h-40z"/>`],
  ['a color a rule insists on', `<style>.b{fill:#fff !important}.a{fill:#123}</style><rect class="a b" ${SIZE}/><path class="a" d="M20 20h40v40h-40z"/>`],
  ['both the ground and the mark drawn by reuse', `<defs><path id="b" fill="#fff" ${VIEW_PATH}/><path id="p" d="M0 0h9v9z"/></defs><use href="#b"/><use href="#p"/>`],
  ['words, whose reach is not known', '<circle cx="40" cy="40" r="25" fill="#f7941d"/><text x="80" y="50">Acme</text>'],
  ['a photo', '<image href="a.png"/>'],
  ['a photo by a pattern', `<pattern id="p"><image href="a.png"/></pattern><rect ${SIZE} fill="url(#p)"/>`],
  ['two halves that touch', '<path fill="#0b3c5d" d="M20 10h80v60h-80z"/><path fill="#f7941d" d="M100 10h80v60h-80z"/>'],
  ['a flag of three stripes', '<path d="M0 0h200v27H0z"/><path fill="#d00" d="M0 27h200v27H0z"/><path fill="#ffce00" d="M0 54h200v26H0z"/>'],
  ['two dark colors', '<path fill="#123"/><path fill="#c00"/>'],
  ['two colors side by side', '<circle cx="40" cy="40" r="25" fill="#f7941d"/><path fill="#333" d="M80 30h100v20h-100z"/>'],
  ['two close colors, one on the other', `${BADGE} fill="#2f80c0"/><path fill="#8ecae6" ${ON_IT}/>`],
  ['a ground turned about a point of its own', `<rect ${SIZE} fill="#fc0" transform="rotate(180)" transform-origin="100 40"/><path/>`],
  ['a white part of a group that is hidden', `<g visibility="hidden"><rect ${SIZE} fill="#fff" visibility="visible"/></g><path/>`],
  ['a color after a > in a name', `<rect ${SIZE} aria-label="a > b" fill="#fff"/><path/>`],
  ['a color with no quotes', '<rect width=200 height=80 fill=#fff /><path/>'],
  ['a color said twice', `<rect ${SIZE} fill="#fff" fill="#000"/><path/>`],
]) test(`keeps its own colors: ${why}`, () => assert.equal(needs(inner, root), true));

for (const [why, inner, root] of [
  ['one color', MARK],
  ['no color named', '<path/>'],
  ['one color said three ways', '<path fill="#ff0000"/><path fill="red"/><path style="fill:rgb(255,0,0)"/>'],
  ['a gradient of its own', '<linearGradient id="g"><stop stop-color="#fff"/><stop offset="1" stop-color="#00f"/></linearGradient><path fill="url(#g)" d="M0 0h9v9z"/>'],
  ['white alone, made for a dark slide', '<path fill="#fff"/><path stroke="white" fill="none"/>'],
  ['white alone, by a group', '<g fill="#fff"><path/></g>'],
  ['white alone, by reuse', '<defs><path id="p" fill="#fff"/></defs><use href="#p"/>'],
  ['a white clip', `<clipPath id="c"><rect fill="white"/></clipPath>${MARK}`],
  ['a white mask', `<mask id="c"><rect fill="white"/></mask>${MARK}`],
  ['the paper an editor remembers', `<sodipodi:namedview pagecolor="#ffffff"/>${MARK}`],
  ['a white ground nobody sees', `<rect ${SIZE} fill="#fff" fill-opacity="0"/>${MARK}`],
  ['a white ground that is switched off', `<g display="none">${WHITE}</g>${MARK}`],
  ['a white ground in a comment', `<!-- ${WHITE} -->${MARK}`],
  ['a white rule no shape uses', `<style>.x{fill:#fff}.b{fill:#123}</style><path class="b"/>`],
  ['light colors for a dark screen only', `<style>.a{fill:#123}.b{fill:#123}@media (prefers-color-scheme: dark){.a{fill:#fff}.b{fill:#f90}}</style><path class="a"/><path class="b"/>`],
  ['a clear ground', `<rect ${SIZE} fill="transparent"/>${MARK}`],
  ['a ground of the mark’s own color', `<rect ${SIZE} fill="#0b3c5d" opacity=".2"/>${MARK}`],
]) test(`takes the ink: ${why}`, () => assert.equal(needs(inner, root), false));

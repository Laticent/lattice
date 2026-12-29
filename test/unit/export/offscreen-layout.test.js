// The rule that lets a plain `.html` export skip slides nobody can see (lib/export/offscreen-layout.js). What it does in
// a browser is test/integration/export/plain-html-offscreen.test.js; this pins where it is written.
const test = require('node:test');
const assert = require('node:assert/strict');
const { OFFSCREEN_LAYOUT_HEAD, skipOffscreenLayout } = require('../../../lib/export/offscreen-layout.js');

const PAGE = '<html><head><title>a</title><style>h2::after{content:" </head> <body "}</style></head><body><main id="deck"><section>&lt;/head></section><pre></head></pre></main></body></html>';

test('writes the rule once, as the last thing in the head, and changes nothing else', () => {
  const out = skipOffscreenLayout(PAGE);
  assert.ok(out.includes(`</style>${OFFSCREEN_LAYOUT_HEAD}</head><body><main`), 'not at the end of the head: `</head>` in a deck\'s CSS is only text');
  assert.equal(out.split(OFFSCREEN_LAYOUT_HEAD).join(''), PAGE);
  assert.equal(skipOffscreenLayout(out), out, 'a second pass adds nothing');
});

test('leaves a page without a head as it is', () => {
  assert.equal(skipOffscreenLayout('<p>no head</p>'), '<p>no head</p>');
});

test('the skip and the scroll-anchoring rule are off in print, and off where scripts are', () => {
  assert.match(OFFSCREEN_LAYOUT_HEAD, /^<style[^>]*>@media screen and \(scripting:enabled\)\{[^}]*content-visibility:auto\}[^{}]*\{overflow-anchor:none\}\}<\/style>/);
});

const test = require('node:test');
const assert = require('node:assert/strict');

// A deck link may go to another slide (#anchor), a web page (https), an email (mailto) or a phone number (tel),
// and to nothing else. One predicate decides it (lib/core/content-policy.js `linkHrefKind`); the slide sanitizer,
// the engine, the PDF and PPTX writers and the click guards all ask it.

const { linkHrefKind } = require('../../../lib/core/content-policy.js');

const ALLOWED = [
  ['#slide-3', 'slide'],
  ['#Intro', 'slide'],
  ['https://example.com', 'https'],
  ['https://example.com/a?b=c#d', 'https'],
  ['https://example.com/path@x', 'https'],
  ['HTTPS://EXAMPLE.COM', 'https'],
  ['  https://example.com  ', 'https'],
  ['mailto:team@example.com', 'mailto'],
  ['MAILTO:team@example.com?subject=Hi', 'mailto'],
  ['tel:+1-555-0100', 'tel'],
  ['tel:+15550100', 'tel'],
];

const REFUSED = [
  'http://example.com',
  'HTTP://example.com',
  'javascript:alert(1)',
  ' javascript:alert(1)',
  'java\tscript:alert(1)',
  'vbscript:x',
  'data:text/html,<p>x</p>',
  'file:///etc/hosts',
  'blob:https://example.com/0000',
  'ftp://example.com',
  'ws://example.com',
  'intent://x#Intent;end',
  'sms:+15550100',
  'facetime:x',
  '//example.com',
  '\\\\example.com',
  '/\\example.com',
  'https:example.com',
  'https:/example.com',
  'https:\\\\example.com',
  'https://',
  'https://trusted.example@other.example/',
  'https://a:b@example.com',
  'mailto:',
  'tel:',
  'other.md',
  './other.html',
  '../up.pdf',
  '/root/path',
  '?q=1',
  '#',
  '',
  null,
  undefined,
];

test('linkHrefKind admits #anchor, https, mailto and tel', () => {
  for (const [href, kind] of ALLOWED) assert.equal(linkHrefKind(href), kind, href);
});

test('linkHrefKind refuses every other address, however it is spelled', () => {
  for (const href of REFUSED) assert.equal(linkHrefKind(href), null, JSON.stringify(href));
});

test('linkHrefKind is self-contained, so a page script can carry its source text', () => {
  // The click guards and the exported player are injected as text (frame-agents.mjs, player-core.mjs).
  const copy = new Function(`return (${String(linkHrefKind)});`)();
  for (const [href, kind] of ALLOWED) assert.equal(copy(href), kind, href);
  for (const href of REFUSED) assert.equal(copy(href), null, JSON.stringify(href));
});

let sani;
test.before(async () => {
  const mod = await import('../../../lib/core/sanitize-slide-html.mjs');
  const DOMPurify = (await import('dompurify')).default;
  const { JSDOM } = await import('jsdom');
  sani = mod.createSlideSanitizer(DOMPurify, new JSDOM('').window);
});

/** `html` as a browser parses it. */
async function parsed(html) {
  const { JSDOM } = await import('jsdom');
  return new JSDOM(`<!doctype html><body>${html}`).window.document;
}

/** Every address a link in `doc` carries (`href`, or an SVG link's `xlink:href`). */
const linkAddresses = (doc) =>
  [...doc.querySelectorAll('a, area')].map((a) => a.getAttribute('href') ?? a.getAttributeNS('http://www.w3.org/1999/xlink', 'href')).filter((v) => v !== null);

const hrefOf = (html) => {
  const m = /\bhref="([^"]*)"/.exec(html);
  return m ? m[1] : null;
};

test('the slide sanitizer keeps an allowed link address', () => {
  for (const [href] of ALLOWED) {
    const out = sani(`<a href="${href.trim()}">x</a>`);
    assert.equal(hrefOf(out), href.trim(), out);
  }
});

test('the slide sanitizer drops a refused link address and keeps its text', () => {
  for (const href of REFUSED) {
    if (typeof href !== 'string' || href === '') continue;
    const esc = href.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    for (const html of [
      `<a href="${esc}">x</a>`,
      `<map name="m"><area href="${esc}" alt="x"></map>`,
      `<svg><a href="${esc}"><text>x</text></a></svg>`,
      `<svg><a xlink:href="${esc}"><text>x</text></a></svg>`,
    ]) {
      const out = sani(html);
      assert.doesNotMatch(out, /href=/i, `${html} -> ${out}`);
    }
    assert.match(sani(`<a href="${esc}">kept text</a>`), /kept text/);
  }
});

test('the slide sanitizer leaves a non-link href alone (an SVG <image> address is a fetch, not a link)', () => {
  assert.match(sani('<svg><image href="http://example.com/a.png"></image></svg>'), /href="http:\/\/example.com\/a.png"/);
});

test('the engine draws a Markdown link to a refused address as its plain text, on every render path', async () => {
  const engine = require('../../../lib/engine');
  const md = [
    '# Links',
    '',
    '[web](https://example.com) [mail](mailto:a@example.com) [call](tel:+15550100) [jump](#links)',
    '',
    '[old](http://example.com) [run](javascript:alert(1)) [file](file:///x) [rel](other.md)',
    '',
    '<http://example.com/auto>',
  ].join('\n');
  const doc = await parsed(engine.render(md).html);
  const hrefs = linkAddresses(doc);
  assert.deepEqual(hrefs.sort(), ['#links', 'https://example.com', 'mailto:a@example.com', 'tel:+15550100'].sort());
  for (const text of ['old', 'run', 'file', 'rel', 'http://example.com/auto']) assert.ok(doc.body.textContent.includes(text), text);
});

test('the engine applies the same rule to a raw-HTML link, so the CLI export (which does not sanitize) agrees', async () => {
  const engine = require('../../../lib/engine');
  const md = [
    '# Raw',
    '',
    'Inline: <a href="ftp://example.com/f">ftp</a> <a href=\'http://example.com\'>old</a> <a href="https://example.com/a?x=1&amp;y=2" title="Your bank" target="_self">web</a> <a href="https://good.example&#64;other.example/">ref</a> <a href="https://good.example&commat;other.example/">named</a> <a href="#1">jump</a>',
    '',
    '<div><a href="javascript:alert(1)">run</a><a href="mailto:a@example.com">mail</a><svg><a xlink:href="data:text/html,x"><text>svg</text></a><a xlink:href="https://example.com/s"><text>svgok</text></a></svg><!-- <a href="http://kept.example">comment</a> --></div>',
  ].join('\n');
  const { html } = engine.render(md);
  // Parsed as a browser parses it: a link inside a comment is no link.
  const doc = await parsed(html);
  assert.deepEqual(linkAddresses(doc).sort(), ['#1', 'https://example.com/a?x=1&y=2', 'https://example.com/s', 'mailto:a@example.com'].sort());
  const web = [...doc.querySelectorAll('a')].find((a) => (a.getAttribute('href') || '').includes('example.com/a?'));
  assert.equal(web.getAttribute('title'), 'https://example.com/a?x=1&y=2');
  assert.equal(web.getAttribute('target'), '_blank');
  assert.equal(web.getAttribute('rel'), 'noopener noreferrer');
  for (const word of ['ftp', 'old', 'ref', 'named', 'run', 'svg']) assert.match(html, new RegExp(`>${word}<`), word);
  assert.match(html, /<!-- <a href="http:\/\/kept\.example">comment<\/a> -->/, 'a comment is left as written');
});

test('the engine reads a raw-HTML tag as the browser does: every attribute spelling, no address smuggled in a value', async () => {
  const engine = require('../../../lib/engine');
  const { JSDOM } = await import('jsdom');
  const cases = [
    '<div><a title="x"href="http://evil.example">A</a></div>',
    '<div><a/href="http://evil.example">B</a></div>',
    '<div><a href = "http://evil.example">C</a></div>',
    'x <a href = "http://evil.example">D</a> y',
    '<a title=" href=https://ok.example" href="ftp://evil.example">E</a>',
    '<a HREF="http://evil.example" href="https://ok.example">F</a>',
  ];
  for (const c of cases) {
    const { html } = engine.render(`# Raw\n\n${c}`);
    // Parsed as a browser parses it: an address in another attribute's value is text, not an address.
    const doc = new JSDOM(html).window.document;
    for (const a of doc.querySelectorAll('a')) assert.equal(a.hasAttribute('href') || a.hasAttribute('xlink:href'), false, `${c} -> ${a.outerHTML}`);
  }
});

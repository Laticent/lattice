const test = require('node:test');
const assert = require('node:assert/strict');

// A link shows the address it goes to on hover and in a long-press preview (its `title`): the web address as the
// browser requests it (an international host in its ASCII form), the email address, the phone number. One function
// decides the text (content-policy.js `linkAddressLabel`); the engine and the slide sanitizer both stamp it.

const { linkAddressLabel } = require('../../../lib/core/content-policy.js');
const engine = require('../../../lib/engine');

test('linkAddressLabel names the real address, and nothing for a slide jump or a refused address', () => {
  assert.equal(linkAddressLabel('https://example.com'), 'https://example.com/');
  assert.equal(linkAddressLabel('https://EXAMPLE.com/a b'), 'https://example.com/a%20b');
  assert.equal(linkAddressLabel('https://bücher.example/'), 'https://xn--bcher-kva.example/');
  assert.equal(linkAddressLabel('mailto:team@example.com?subject=Hi'), 'team@example.com?subject=Hi');
  assert.equal(linkAddressLabel('mailto:a@example.com?bcc=b@example.net'), 'a@example.com?bcc=b@example.net', 'an added recipient shows');
  assert.equal(linkAddressLabel('mailto:x@example.com%E2%80%AEmoc'), 'x@example.com%E2%80%AEmoc', 'a direction control shows as its escape');
  assert.equal(linkAddressLabel('https://\u00a0example.com'), null);
  assert.equal(linkAddressLabel('tel:+1%20555%200100'), '+1 555 0100');
  assert.equal(linkAddressLabel('#2'), null);
  assert.equal(linkAddressLabel('http://example.com'), null);
  assert.equal(linkAddressLabel('javascript:alert(1)'), null);
});

const titleOf = (html, text) => {
  const m = new RegExp(`<a\\b([^>]*)>${text}</a>`).exec(html);
  assert.ok(m, `no link for ${text} in ${html}`);
  const t = /\btitle="([^"]*)"/.exec(m[1]);
  return t ? t[1] : null;
};

test('the engine puts the real address on a Markdown link, over an author title', () => {
  const { html } = engine.render(
    [
      '# Links',
      '',
      '[web](https://bücher.example/a "Your bank") [mail](mailto:team@example.com) [call](tel:+15550100) [jump](#1)',
    ].join('\n'),
  );
  assert.equal(titleOf(html, 'web'), 'https://xn--bcher-kva.example/a');
  assert.equal(titleOf(html, 'mail'), 'team@example.com');
  assert.equal(titleOf(html, 'call'), '+15550100');
  assert.equal(titleOf(html, 'jump'), null);
});

test('the slide sanitizer puts the real address on a raw HTML link, over an author title', async () => {
  const mod = await import('../../../lib/core/sanitize-slide-html.mjs');
  const DOMPurify = (await import('dompurify')).default;
  const { JSDOM } = await import('jsdom');
  const sani = mod.createSlideSanitizer(DOMPurify, new JSDOM('').window);
  const html = sani('<p><a href="https://bücher.example/a" title="Your bank">web</a> <a href="mailto:team@example.com">mail</a> <a href="#1" title="Top">jump</a></p>');
  assert.equal(titleOf(html, 'web'), 'https://xn--bcher-kva.example/a');
  assert.equal(titleOf(html, 'mail'), 'team@example.com');
  assert.equal(titleOf(html, 'jump'), 'Top', 'a slide jump keeps its own title: it never leaves the deck');
});

test('an SVG link shows its address through a <title> child, the same from the engine and the slide sanitizer', async () => {
  const mod = await import('../../../lib/core/sanitize-slide-html.mjs');
  const DOMPurify = (await import('dompurify')).default;
  const { JSDOM } = await import('jsdom');
  const win = new JSDOM('').window;
  const sani = mod.createSlideSanitizer(DOMPurify, win);
  const svg = '<svg viewBox="0 0 10 10"><a href="https://bücher.example/a" title="Your bank"><rect width="5" height="5"/></a><a href="#2"><rect/></a><foreignObject><a href="https://html.example/">h</a></foreignObject></svg>';
  // The engine reads the SVG as inline HTML, which markdown-it cuts into one token per tag; the sanitizer reads a DOM.
  const fromEngine = engine.render(`# Links\n\n${svg}\n`).html;
  const fromSanitizer = sani(`<p>${svg}</p>`);
  for (const [path, html] of [['engine', fromEngine], ['sanitizer', fromSanitizer]]) {
    const doc = new win.DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
    const [web, jump] = [...doc.querySelectorAll('svg > a')];
    assert.equal(web.firstElementChild?.localName, 'title', `${path}: the SVG link's first child is its <title>`);
    assert.equal(web.firstElementChild.textContent, 'https://xn--bcher-kva.example/a', `${path}: the <title> names the real address`);
    assert.equal(web.querySelectorAll('title').length, 1, `${path}: one <title>`);
    assert.equal(jump.querySelector('title'), null, `${path}: a slide jump never leaves the deck, so it names no address`);
    const inner = [...doc.querySelectorAll('a')].find((a) => a.namespaceURI === 'http://www.w3.org/1999/xhtml');
    if (inner) assert.equal(inner.getAttribute('title'), 'https://html.example/', `${path}: an HTML link inside foreignObject keeps the title attribute`);
    else assert.equal(path, 'sanitizer', 'only the sanitizer may drop foreignObject (DOMPurify does)');
  }
});

test('an SVG link past a blank line inside its <svg> still shows its address through a <title> child', () => {
  const { html } = engine.render('# Links\n\n<svg viewBox="0 0 10 10">\n\n<a href="https://ok.example/"><rect width="5" height="5"/></a>\n\n</svg>\n');
  assert.match(html, /<a href="https:\/\/ok\.example\/"><title>https:\/\/ok\.example\/<\/title>/);
  assert.doesNotMatch(html, /<a href="https:\/\/ok\.example\/"[^>]* target=/);
});

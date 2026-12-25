const test = require('node:test');
const assert = require('node:assert/strict');

// The slide camera draws a slide as an SVG image, where an `<a>` is no link (`:any-link` matches nothing), so a link's
// copy lost its color and underline and a picture-only export showed links as plain words. `keepLinkLook` writes the
// live link's computed look onto its copy (lib/core/slide-camera.mjs).

test('a link keeps its color and underline on its copy; a non-link anchor and other elements are left alone', async () => {
  const { JSDOM } = await import('jsdom');
  const { keepLinkLook } = await import('../../../lib/core/slide-camera.mjs');
  const doc = new JSDOM('<section><p>A <a href="https://example.com" style="color: rgb(0, 0, 238); text-decoration-line: underline">link</a> and <a style="color: rgb(9, 9, 9)">no link</a></p></section>').window.document;
  const section = doc.querySelector('section');
  const live = [section, ...section.querySelectorAll('*')];
  const clone = section.cloneNode(true);
  for (const a of clone.querySelectorAll('a')) a.removeAttribute('style');
  const copies = [clone, ...clone.querySelectorAll('*')];
  keepLinkLook(live, copies);
  const [link, plain] = clone.querySelectorAll('a');
  assert.equal(link.style.getPropertyValue('color'), 'rgb(0, 0, 238)');
  assert.equal(link.style.getPropertyValue('text-decoration-line'), 'underline');
  assert.equal(plain.getAttribute('style'), null, 'an anchor with no address is not a link');
  assert.equal(clone.querySelector('p').getAttribute('style'), null);
});

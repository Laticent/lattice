/**
 * Unit: links in Calco's PPTX (docs/src/lib/calco/pptx.ts) and the hosts' filter (lib/core/office-links.js).
 * A run that is a link's text carries `a:hlinkClick`; a picture-only slide carries a clear box per link. A web,
 * email or phone link is an External relationship; a slide link jumps to the slide's relationship.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const JSZip = require('jszip');
const { writePptx } = require('@laticent/calco');
const { ONE_PX_PNG, style, frame } = require('./_fixtures');
const { allowedLink, filterRunLinks, linkAreas } = require('../../../lib/core/office-links');

async function slide(deck, n = 1) {
  const zip = await JSZip.loadAsync(await writePptx(JSZip, deck, 'nodebuffer'));
  return { xml: await zip.file(`ppt/slides/slide${n}.xml`).async('string'), rels: await zip.file(`ppt/slides/_rels/slide${n}.xml.rels`).async('string') };
}

/** Each `a:hlinkClick` with its relationship's type, target and mode. */
function links({ xml, rels }) {
  const relOf = Object.fromEntries([...rels.matchAll(/<Relationship Id="([^"]+)" Type="[^"]*\/(\w+)" Target="([^"]*)"( TargetMode="External")?\/>/g)].map((m) => [m[1], { type: m[2], target: m[3], external: !!m[4] }]));
  return [...xml.matchAll(/<a:hlinkClick r:id="([^"]+)"([^>]*?)\/>/g)].map((m) => ({ ...relOf[m[1]], attrs: m[2].trim() }));
}

const run = (text, link) => ({ text, style: style(link ? { link } : {}) });

describe('calco pptx links', () => {
  test('a run carries its link as its click action, with the real address as its tooltip', async () => {
    const deck = {
      width: 1280,
      height: 720,
      slides: [
        { image: ONE_PX_PNG, frames: [frame([[run('Read '), run('the docs', { href: 'https://example.com/docs', tip: 'https://example.com/docs' }), run(' or '), run('write', { href: 'mailto:a@example.com', tip: 'a@example.com' }), run(' or '), run('call', { href: 'tel:+15550100' }), run(' or '), run('go back', { slide: 1 })]])] },
        { image: ONE_PX_PNG, frames: [] },
      ],
    };
    const got = links(await slide(deck));
    assert.deepEqual(got, [
      { type: 'hyperlink', target: 'https://example.com/docs', external: true, attrs: 'tooltip="https://example.com/docs"' },
      { type: 'hyperlink', target: 'mailto:a@example.com', external: true, attrs: 'tooltip="a@example.com"' },
      { type: 'hyperlink', target: 'tel:+15550100', external: true, attrs: '' },
      { type: 'slide', target: 'slide2.xml', external: false, attrs: 'action="ppaction://hlinksldjump"' },
    ]);
  });

  test('a slide with no link writes no click action, no link box and no hyperlink relationship', async () => {
    const deck = { width: 1280, height: 720, slides: [{ image: ONE_PX_PNG, frames: [frame([[run('Plain text, '), run('no link here')]])] }] };
    const s = await slide(deck);
    assert.doesNotMatch(s.xml, /hlinkClick|name="Link /);
    assert.doesNotMatch(s.rels, /\/hyperlink"|\/slide"/);
  });

  test('a picture-only slide carries a clear, clickable box per link', async () => {
    const deck = { width: 1280, height: 720, slides: [{ image: ONE_PX_PNG, frames: [], links: [{ href: 'https://example.com', tip: 'https://example.com/', x: 100, y: 200, w: 300, h: 40 }, { slide: 0, x: 100, y: 300, w: 200, h: 40 }] }] };
    const s = await slide(deck);
    assert.equal(links(s).length, 2);
    assert.match(s.xml, /name="Link 1\.1" descr="https:\/\/example\.com\/"><a:hlinkClick/);
    // Filled at zero alpha, not unfilled: PowerPoint passes a click inside an unfilled shape through to what is under it.
    assert.match(s.xml, /<a:solidFill><a:srgbClr val="FFFFFF"><a:alpha val="0"\/><\/a:srgbClr><\/a:solidFill><a:ln><a:noFill\/><\/a:ln>/);
  });

  test('the writer refuses an address that is not https, mailto or tel, and a slide out of range', async () => {
    const bad = ['http://example.com', 'https://bank.example@other.example/', 'javascript:alert(1)', 'file:///x', 'data:text/html,x', 'ftp://x', '//example.com', ''];
    const runs = bad.map((href) => run(href || 'empty', { href }));
    const deck = { width: 1280, height: 720, slides: [{ image: ONE_PX_PNG, frames: [frame([[...runs, run('far', { slide: 9 }), run('neg', { slide: -1 }), run('half', { slide: 0.5 })]])], links: bad.map((href) => ({ href, x: 0, y: 0, w: 10, h: 10 })) }] };
    const s = await slide(deck);
    assert.deepEqual(links(s), []);
    assert.doesNotMatch(s.rels, /hyperlink|TargetMode/);
  });

  test('a link\'s address and tooltip are written as XML text, never as markup', async () => {
    const deck = { width: 1280, height: 720, slides: [{ image: ONE_PX_PNG, frames: [frame([[run('x', { href: 'https://example.com/?a=1&b="2"<', tip: 'a"b<c>&' })]])] }] };
    const s = await slide(deck);
    assert.match(s.rels, /Target="https:\/\/example\.com\/\?a=1&amp;b=&quot;2&quot;&lt;"/);
    assert.match(s.xml, /tooltip="a&quot;b&lt;c&gt;&amp;"/);
  });
});

describe('the host keeps only the links a deck may carry', () => {
  test('allowedLink keeps https, mailto, tel and a slide, each with its real address', () => {
    assert.deepEqual(allowedLink({ href: 'https://bücher.example/a' }), { href: 'https://xn--bcher-kva.example/a', tip: 'https://xn--bcher-kva.example/a' });
    assert.deepEqual(allowedLink({ href: 'mailto:a@example.com' }), { href: 'mailto:a@example.com', tip: 'a@example.com' });
    assert.deepEqual(allowedLink({ href: 'tel:+15550100' }), { href: 'tel:+15550100', tip: '+15550100' });
    assert.deepEqual(allowedLink({ slide: 2 }), { slide: 2 });
  });

  test('allowedLink drops every other address', () => {
    for (const href of ['http://example.com', 'javascript:alert(1)', 'java\tscript:alert(1)', 'https://a@example.com', 'other.md', '#2', '']) assert.equal(allowedLink({ href }), null, href);
    assert.equal(allowedLink({ slide: -1 }), null);
    assert.equal(allowedLink(null), null);
  });

  test('filterRunLinks rewrites kept links and strips the rest, in place', () => {
    const slides = [{ frames: [{ lines: [[{ text: 'a', style: { link: { href: 'https://example.com' } } }, { text: 'b', style: { link: { href: 'http://example.com' } } }, { text: 'c', style: {} }]] }] }];
    filterRunLinks(slides);
    const [a, b, c] = slides[0].frames[0].lines[0];
    assert.deepEqual(a.style.link, { href: 'https://example.com/', tip: 'https://example.com/' });
    assert.equal('link' in b.style, false);
    assert.equal('link' in c.style, false);
  });

  test('linkAreas gives one area per line box of each kept link, and none for the rest', () => {
    const areas = linkAreas([
      { href: 'https://example.com', boxes: [{ x: 1, y: 2, w: 3, h: 4 }, { x: 5, y: 6, w: 7, h: 8 }] },
      { href: 'http://example.com', boxes: [{ x: 0, y: 0, w: 9, h: 9 }] },
      null,
      { slide: 0, boxes: [{ x: 9, y: 9, w: 1, h: 1 }] },
    ]);
    assert.deepEqual(areas, [
      { href: 'https://example.com/', tip: 'https://example.com/', x: 1, y: 2, w: 3, h: 4 },
      { href: 'https://example.com/', tip: 'https://example.com/', x: 5, y: 6, w: 7, h: 8 },
      { slide: 0, x: 9, y: 9, w: 1, h: 1 },
    ]);
  });
});

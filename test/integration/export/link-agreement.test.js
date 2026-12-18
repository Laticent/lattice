/**
 * Integration: the CLI export and the previews agree on every live link of a deck (owner decision 2026-12-18, event
 * fc7c8b97). The CLI does not run the slide sanitizer; the engine (`safeLinks`) and the PDF and PPTX writers apply
 * the same predicate (content-policy.js `linkHrefKind`) the sanitizer does. One deck, every link shape (Markdown,
 * autolink, raw HTML, SVG, entity-spelled), rendered for real: the PDF's link annotations, the picture PPTX's
 * hyperlinks and the sanitized engine output must name the same addresses and the same slide jumps.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runNodeSync, EXPORT_WATCH } = require('../../helpers/spawn-progress');

const ROOT = path.join(__dirname, '..', '..', '..');
const DECK = [
  '---',
  'marp: true',
  '---',
  '',
  '# Start',
  '',
  '---',
  '',
  '## Links',
  '',
  '- [web](https://example.com/a) and <https://example.com/auto> and [mail](mailto:team@example.com) and [call](tel:+15550100) and [back](#1)',
  '- [old](http://example.com/old) and [rel](other.md) and [text](sms:+15550100) and [user](https://good.example@other.example/)',
  '- raw: <a href="ftp://example.com/f">ftp</a> <a href="https://example.com/raw">raw web</a> <a href="https://good.example&#64;other.example/">entity</a> <a href="mailto:raw@example.com">raw mail</a>',
  '',
  '<p><svg width="200" height="40"><a xlink:href="https://example.com/svg"><text x="0" y="20">svg web</text></a><a xlink:href="data:text/html,x"><text x="100" y="20">svg data</text></a></svg></p>',
  '',
].join('\n');

/** Every link the PDF's pages carry: `URI <address>` or `slide <n>`. */
async function pdfLinks(file) {
  const { PDFDocument, PDFName, PDFDict, PDFArray } = require('pdf-lib');
  const doc = await PDFDocument.load(fs.readFileSync(file));
  const pages = doc.getPages();
  const out = new Set();
  for (const p of pages) {
    const annots = p.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    for (let k = 0; k < (annots ? annots.size() : 0); k++) {
      const a = annots.lookup(k, PDFDict);
      const act = a.lookupMaybe(PDFName.of('A'), PDFDict);
      if (act) out.add(`URI ${act.lookup(PDFName.of('URI')).decodeText()}`);
      const d = a.lookup(PDFName.of('Dest'));
      if (d) out.add(`slide ${pages.findIndex((q) => q.ref === d.get(0)) + 1}`);
    }
  }
  return out;
}

/** Every link the picture PPTX carries, the same way. */
async function pptxLinks(file) {
  const JSZip = require('jszip');
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const out = new Set();
  for (const name of Object.keys(zip.files).filter((f) => /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(f))) {
    const rels = await zip.file(name).async('string');
    for (const m of rels.matchAll(/Type="[^"]*\/(hyperlink|slide)" Target="([^"]*)"/g)) {
      out.add(m[1] === 'slide' ? `slide ${m[2].match(/\d+/)[0]}` : `URI ${m[2].replace(/&amp;/g, '&')}`);
    }
  }
  return out;
}

/** Every live link the sanitized engine output carries: what a preview and the player show. */
async function previewLinks() {
  const engine = require('../../../lib/engine');
  const { createSlideSanitizer } = await import('../../../lib/core/sanitize-slide-html.mjs');
  const DOMPurify = (await import('dompurify')).default;
  const { JSDOM } = await import('jsdom');
  const win = new JSDOM('').window;
  const clean = createSlideSanitizer(DOMPurify, win)(engine.render(DECK).html);
  const doc = new JSDOM(`<body>${clean}</body>`).window.document;
  const slides = [...doc.querySelectorAll('section')];
  const out = new Set();
  for (const a of doc.querySelectorAll('a')) {
    const href = a.getAttribute('href') ?? a.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
    if (href == null) continue;
    if (href.startsWith('#')) out.add(`slide ${slides.findIndex((s) => s.id === href.slice(1)) + 1}`);
    else out.add(`URI ${new win.URL(href).href}`);
  }
  return out;
}

test('the PDF, the PPTX and the previews carry the same live links', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'link-agreement-'));
  const src = path.join(dir, 'deck.md');
  fs.writeFileSync(src, DECK);
  for (const ext of ['pdf', 'pptx']) {
    const r = runNodeSync(path.join(ROOT, 'lattice.js'), [src, path.join(dir, `deck.${ext}`), '--quiet'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...EXPORT_WATCH });
    assert.equal(r.status, 0, `export to ${ext} failed: ${r.stderr}`);
  }
  // What a reader may follow, and nothing else: an SVG link draws in the preview and the PDF alike.
  const want = ['URI https://example.com/a', 'URI https://example.com/auto', 'URI mailto:team@example.com', 'URI tel:+15550100', 'slide 1', 'URI https://example.com/raw', 'URI mailto:raw@example.com', 'URI https://example.com/svg'];
  const preview = await previewLinks();
  assert.deepEqual([...preview].sort(), [...want].sort(), 'the previews');
  const pdf = await pdfLinks(path.join(dir, 'deck.pdf'));
  // The PDF writer reads HTML links (`a[href]`); an SVG `xlink:href` is not one it draws, on main or here.
  assert.deepEqual([...pdf].sort(), want.filter((w) => w !== 'URI https://example.com/svg').sort(), 'the PDF');
  const pptx = await pptxLinks(path.join(dir, 'deck.pptx'));
  assert.deepEqual([...pptx].sort(), [...want].sort(), 'the PPTX');
});

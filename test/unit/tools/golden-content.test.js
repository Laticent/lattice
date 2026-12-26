/**
 * Unit: tools/lib/golden-content.mjs — does the gate see a change no pixel shows?
 *
 * The owner's call (2026-12-24): a rename changes every aspect of a golden, metadata included,
 * and the nightly bless must carry it. regression-gate.mjs compared pixels only, so a golden
 * whose Producer said the product's old name kept saying it forever. These pin the three directions that
 * matter: a metadata, XMP, font or text change IS drift; a clock-only change (dates, XMP
 * timestamps and IDs) is NOT; and a pixel change still is, with or without content.
 *
 * The fixtures are real PDFs written by pdf-lib (the library behind every gate-checked golden). Text
 * extraction is stubbed: the unit tier has no poppler, and the real `pdftotext` path is covered
 * by test/integration/export/golden-content.test.js.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PDFDocument, PDFName, StandardFonts } = require('pdf-lib');
const { tmpFile } = require('../../helpers/render');

let m;
let dir;
const TEXT = ['Slide one', 'Slide two'];
const stubText = () => [...TEXT];

const XMP = (over = {}) => {
  const v = { title: 'Plans', create: '2026-01-01T00:00:00Z', modify: '2026-01-02T00:00:00Z', instance: 'uuid:aaa', document: 'uuid:bbb', ...over };
  return `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
  <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmp:MetadataDate="${v.modify}">
    <xmp:CreateDate>${v.create}</xmp:CreateDate><xmp:ModifyDate>${v.modify}</xmp:ModifyDate>
    <xmpMM:InstanceID>${v.instance}</xmpMM:InstanceID><xmpMM:DocumentID>${v.document}</xmpMM:DocumentID>
    <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${v.title}</rdf:li></rdf:Alt></dc:title>
  </rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
};

// A two-page golden as pdf-lib writes one; `over` changes one aspect at a time.
async function golden(name, over = {}) {
  const o = { creator: 'Before', producer: 'Before pdf-compose (pdf-lib)', title: 'Plans', date: new Date(0), font: StandardFonts.Helvetica, xmp: null, lang: 'en', ...over };
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.setCreator(o.creator);
  doc.setProducer(o.producer);
  doc.setTitle(o.title);
  doc.setCreationDate(o.date);
  doc.setModificationDate(o.date);
  if (o.lang) doc.setLanguage(o.lang);
  if (o.subject) doc.setSubject(o.subject);
  const font = await doc.embedFont(o.font);
  for (const t of TEXT) doc.addPage([960, 540]).drawText(t, { x: 40, y: 400, size: 24, font });
  if (o.xmp) doc.catalog.set(PDFName.of('Metadata'), doc.context.register(doc.context.stream(o.xmp, { Type: 'Metadata', Subtype: 'XML' })));
  const file = path.join(dir, `${name}.pdf`);
  fs.writeFileSync(file, await doc.save());
  return file;
}

const drift = (a, b, opts = { pageText: stubText }) => m.goldenContentDrift(a, b, opts);

before(async () => {
  m = await import('../../../tools/lib/golden-content.mjs');
  dir = tmpFile('-golden-content');
  fs.mkdirSync(dir);
});
after(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('a content change no pixel shows is drift', () => {
  test('a renamed Creator and Producer (the Feybon rename)', async () => {
    const d = await drift(await golden('a'), await golden('b', { creator: 'Feybon', producer: 'Feybon pdf-compose (pdf-lib)' }));
    assert.deepEqual(d.map((l) => l.split(':')[0]), ['Creator', 'Producer']);
    assert.match(d[0], /"Before" → "Feybon"/);
  });

  test('a new Title, and a Subject added', async () => {
    const base = await golden('a');
    assert.match((await drift(base, await golden('b', { title: 'Plans, renamed' })))[0], /^Title: /);
    assert.match((await drift(base, await golden('c', { subject: 'Pricing' })))[0], /^Subject: \(none\) → "Pricing"/);
  });

  test('the document language', async () => {
    assert.deepEqual(await drift(await golden('a'), await golden('b', { lang: 'en-GB' })), ['Lang: "en" → "en-GB"']);
  });

  test('an embedded font swapped for another', async () => {
    const d = await drift(await golden('a'), await golden('b', { font: StandardFonts.TimesRoman }));
    assert.deepEqual(d, ['fonts: -Helvetica +Times-Roman']);
  });

  test('the same words in another line order are not drift (pdftotext orders by position)', async () => {
    const reordered = (f) => (f.endsWith('b.pdf') ? ['one Slide', 'Slide\n two'] : [...TEXT]);
    assert.deepEqual(await drift(await golden('a'), await golden('b'), { pageText: reordered }), []);
    assert.equal(m.pageWords('Raw signals 1000\nClassified 1000'), m.pageWords('Classified 1000 Raw signals 1000'));
  });

  test("a page's text", async () => {
    const changed = (f) => (f.endsWith('b.pdf') ? ['Slide one', 'Slide 2'] : [...TEXT]);
    const d = await drift(await golden('a'), await golden('b'), { pageText: changed });
    assert.deepEqual(d, ['text: page 2']);
  });

  test('XMP that says something different, added or removed', async () => {
    const a = await golden('a', { xmp: XMP() });
    assert.deepEqual(await drift(a, await golden('b', { xmp: XMP({ title: 'Renamed' }) })), ['XMP changed']);
    assert.deepEqual(await drift(await golden('c'), a), ['XMP added']);
    assert.deepEqual(await drift(a, await golden('d')), ['XMP removed']);
  });
});

describe('a clock-only change is not drift', () => {
  test('/CreationDate and /ModDate (a SOURCE_DATE_EPOCH stamp)', async () => {
    assert.deepEqual(await drift(await golden('a'), await golden('b', { date: new Date('2026-12-24T10:00:00Z') })), []);
  });

  test('XMP dates, MetadataDate, InstanceID and DocumentID', async () => {
    const a = await golden('a', { xmp: XMP() });
    const b = await golden('b', { xmp: XMP({ create: '2027-03-03T03:03:03Z', modify: '2027-04-04T04:04:04Z', instance: 'uuid:zzz', document: 'uuid:yyy' }) });
    assert.deepEqual(await drift(a, b), []);
  });

  test("pdf-lib's font object serial and a subset tag", () => {
    assert.equal(m.fontName('PlayfairDisplay-Regular-873'), 'PlayfairDisplay-Regular');
    assert.equal(m.fontName('ABCDEF+Outfit-Thin-12'), 'Outfit-Thin');
    assert.equal(m.fontName('Times-Roman'), 'Times-Roman');
  });

  test('the same golden twice', async () => {
    assert.deepEqual(await drift(await golden('a'), await golden('b')), []);
  });
});

describe('goldenStatus — pixels or content', () => {
  const page = (pixels, total = 100000) => ({ page: 1, pixels, total });

  test('content alone drifts a golden whose pixels did not move', () => {
    const r = m.goldenStatus({ perPage: [page(0)], failFraction: 0.0005, contentDrift: ['Producer: "a" → "b"'] });
    assert.equal(r.status, 'DRIFT');
    assert.deepEqual(r.drifted, []);
  });

  test('a pixel change still drifts, with no content change', () => {
    const r = m.goldenStatus({ perPage: [page(51)], failFraction: 0.0005 });
    assert.equal(r.status, 'DRIFT');
    assert.equal(r.drifted.length, 1);
  });

  test('a page added, removed or resized still drifts', () => {
    assert.equal(m.goldenStatus({ perPage: [page(-1)], failFraction: 0.0005 }).status, 'DRIFT');
  });

  test('nothing moved and nothing changed is ok, and the floor still holds', () => {
    assert.equal(m.goldenStatus({ perPage: [page(0)], failFraction: 0.0005, contentDrift: [] }).status, 'ok');
    assert.equal(m.goldenStatus({ perPage: [page(50)], failFraction: 0.0005 }).status, 'ok');
  });
});

describe('a file that cannot be read is never "unchanged"', () => {
  test('a corrupt golden throws', async () => {
    const bad = path.join(dir, 'bad.pdf');
    fs.writeFileSync(bad, '%PDF-1.7\nnot a pdf');
    await assert.rejects(() => drift(bad, bad));
  });

  test('a failing text extractor throws', async () => {
    const a = await golden('a');
    await assert.rejects(() => drift(a, a, { pageText: () => { throw new Error('pdftotext missing'); } }), /pdftotext missing/);
  });
});

describe('normalizeXmp', () => {
  test('drops the nested History and DerivedFrom IDs and timestamps, in any case', () => {
    const hist = (id, when) => `<xmpMM:History><rdf:Seq><rdf:li stEvt:action="saved" stEvt:instanceID="${id}" stEvt:when="${when}"/></rdf:Seq></xmpMM:History><xmpMM:DerivedFrom stRef:documentID="${id}"/>`;
    assert.equal(m.normalizeXmp(hist('xmp.iid:1', '2026-01-01T00:00:00Z')), m.normalizeXmp(hist('xmp.iid:2', '2027-02-02T00:00:00Z')));
    assert.notEqual(m.normalizeXmp(hist('xmp.iid:1', '2026').replace('saved', 'converted')), m.normalizeXmp(hist('xmp.iid:1', '2026')));
  });

  test('keeps what the packet says, drops when it said it', () => {
    const n = m.normalizeXmp(XMP());
    assert.doesNotMatch(n, /CreateDate|ModifyDate|MetadataDate|InstanceID|DocumentID/);
    assert.match(n, /<rdf:li xml:lang="x-default">Plans<\/rdf:li>/);
    assert.equal(m.normalizeXmp(null), null);
  });
});

/**
 * The re-openable kernel (lib/core/reopenable.js): the `.feybon` builder and the PDF / PPTX
 * embed that both the Studio's "Re-openable in Feybon" and the CLI's `--reopenable` call.
 *
 * The Studio's reader and its byte-exact round trips are pinned in
 * docs/src/components/studio/deck-import.test.ts, which now reaches this kernel through the
 * Studio's Blob wrapper. These arms pin the kernel's own promises, the ones the CLI relies on:
 * deterministic bytes, a pre-1980 clock that cannot corrupt a zip date, an idempotent PPTX
 * repack that leaves every other part alone, and a loud failure on a package it cannot extend.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const JSZip = require('jszip');
const pdfLib = require('pdf-lib');
const k = require('../../../lib/core/reopenable');

const SOURCE = '# Halcyon — revue\n\n<!-- @note{keep} -->\n\n---\n\n## Two\n';

describe('buildFeybonZip', () => {
  test('writes deck.md verbatim, the manifest, and package folders with no folder entries', async () => {
    const bytes = await k.buildFeybonZip(JSZip, {
      source: SOURCE,
      title: 'Halcyon',
      now: 5,
      packages: [{ type: 'component', name: 'probe', files: { 'probe.styles.css': 'section.probe{}', 'probe.bin': Buffer.from([0, 1, 2]) } }],
    });
    const zip = await JSZip.loadAsync(bytes);
    assert.deepEqual(Object.keys(zip.files).sort(), ['deck.md', 'manifest.json', 'packages/component/probe/probe.bin', 'packages/component/probe/probe.styles.css']);
    assert.equal(await zip.file('deck.md').async('string'), SOURCE);
    assert.deepEqual(JSON.parse(await zip.file('manifest.json').async('string')), k.buildFeybonManifest('Halcyon', [], 5));
    assert.deepEqual([...(await zip.file('packages/component/probe/probe.bin').async('uint8array'))], [0, 1, 2]);
  });

  test('with a date, two builds are the same bytes; a pre-1980 date clamps to 1980', async (t) => {
    // The wall clock moves 2 s between the builds (a zip's DOS time has 2 s resolution), so a stamp taken from it would
    // differ. Mocked, not slept (#32): the 1.1 s sleep this replaced crossed a DOS-time step only when it straddled one.
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1, 12, 0, 0) });
    const at = new Date(0);
    const a = await k.buildFeybonZip(JSZip, { source: SOURCE, title: 't', date: at });
    t.mock.timers.tick(2_000);
    const b = await k.buildFeybonZip(JSZip, { source: SOURCE, title: 't', date: at });
    assert.ok(Buffer.from(a).equals(Buffer.from(b)));
    const zip = await JSZip.loadAsync(a);
    assert.equal(zip.file('deck.md').date.getUTCFullYear(), 1980);
  });

  test('the manifest falls back to a title and an empty comment list', () => {
    assert.deepEqual(k.buildFeybonManifest('', null, 0), { format: 'feybon', version: k.FEYBON_VERSION, title: 'Untitled deck', engine: 'feybon', generatedAt: 0, comments: [] });
  });
});

describe('embedInPdfBytes', () => {
  async function plainPdf() {
    const doc = await pdfLib.PDFDocument.create();
    doc.addPage([100, 100]);
    doc.setTitle('Board pack');
    return doc.save();
  }

  test('attaches deck.feybon as the Source, keeps the title, and runs beforeSave', async () => {
    const payload = new Uint8Array([9, 8, 7]);
    let saw = null;
    const out = await k.embedInPdfBytes(pdfLib, await plainPdf(), payload, { beforeSave: (doc) => { saw = doc; } });
    assert.ok(saw, 'beforeSave ran on the document');
    const doc = await pdfLib.PDFDocument.load(out, { updateMetadata: false });
    assert.equal(doc.getTitle(), 'Board pack');
    const { PDFName, PDFDict, PDFArray } = pdfLib;
    const names = doc.catalog.lookup(PDFName.of('Names'), PDFDict).lookup(PDFName.of('EmbeddedFiles'), PDFDict).lookup(PDFName.of('Names'), PDFArray);
    const spec = names.lookup(1, PDFDict);
    assert.equal(spec.lookup(PDFName.of('UF')).decodeText(), k.EMBED_FILENAME);
    assert.equal(spec.lookup(PDFName.of('AFRelationship')).decodeText(), 'Source');
  });
});

describe('embedInPptxBytes', () => {
  async function plainPptx(rels = '<Relationships xmlns="r"><Relationship Id="rId1" Type="t" Target="ppt/presentation.xml"/></Relationships>') {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types xmlns="t"><Default Extension="xml" ContentType="application/xml"/></Types>');
    zip.file('_rels/.rels', rels);
    zip.file('ppt/presentation.xml', '<p:presentation/>');
    return zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
  }

  test('adds the part, one content type and one relationship; other parts keep their bytes', async () => {
    const payload = new Uint8Array([1, 2, 3]);
    const out = await k.embedInPptxBytes(JSZip, await plainPptx(), payload);
    const zip = await JSZip.loadAsync(out);
    assert.deepEqual([...(await zip.file(k.PPTX_EMBED_PART).async('uint8array'))], [1, 2, 3]);
    assert.ok(!zip.files['feybon/'], 'no folder entry');
    assert.equal(await zip.file('ppt/presentation.xml').async('string'), '<p:presentation/>');
    // Idempotent: a second pass adds nothing twice.
    const again = await JSZip.loadAsync(await k.embedInPptxBytes(JSZip, out, payload));
    const types = await again.file('[Content_Types].xml').async('string');
    const rels = await again.file('_rels/.rels').async('string');
    assert.equal(types.match(/Extension="feybon"/g).length, 1);
    assert.equal(rels.split(k.PPTX_EMBED_REL).length - 1, 1);
    assert.match(rels, /Id="rIdFeybon1"/);
  });

  test('picks a free relationship id', async () => {
    const out = await k.embedInPptxBytes(JSZip, await plainPptx('<Relationships><Relationship Id="rIdFeybon1" Type="x" Target="y"/></Relationships>'), new Uint8Array([1]));
    const rels = await (await JSZip.loadAsync(out)).file('_rels/.rels').async('string');
    assert.match(rels, /Id="rIdFeybon2" Type="https:\/\/github\.com\/Laticent\/feybon\/relationships\/deck-source"/);
  });

  test('a file an earlier version embedded, under another host, ends up with exactly one deck-source relationship, ours', async () => {
    const earlier = ['https://github.com/Laticent', ['l', 'attice'].join(''), 'relationships/deck-source'].join('/');
    const rels = `<Relationships xmlns="r"><Relationship Id="rId1" Type="t" Target="ppt/presentation.xml"/><Relationship Id="rIdFeybon1" Type="${earlier}" Target="feybon/deck.feybon"/><Relationship Id="rId9" Type="https://example.org/relationships/deck-sources" Target="z"/></Relationships>`;
    const out = await k.embedInPptxBytes(JSZip, await plainPptx(rels), new Uint8Array([1]));
    const after = await (await JSZip.loadAsync(out)).file('_rels/.rels').async('string');
    assert.equal(after.match(/\/relationships\/deck-source"/g).length, 1, 'one deck-source relationship');
    assert.match(after, new RegExp(`Id="rIdFeybon1" Type="${k.PPTX_EMBED_REL.replace(/[./]/g, '\\$&')}" Target="feybon/deck.feybon"`));
    assert.match(after, /Id="rId1" Type="t"/, 'other relationships stay');
    assert.match(after, /Type="https:\/\/example\.org\/relationships\/deck-sources"/, 'a longer type is not ours and stays');
  });

  test('refuses a package it cannot extend rather than shipping one PowerPoint must repair', async () => {
    await assert.rejects(k.embedInPptxBytes(JSZip, await plainPptx('<ns:Relationships/>'), new Uint8Array([1])), /package layout this version cannot extend/);
    const bare = await new JSZip().file('a.txt', 'x').generateAsync({ type: 'uint8array' });
    await assert.rejects(k.embedInPptxBytes(JSZip, bare, new Uint8Array([1])), /missing its package parts/);
  });
});

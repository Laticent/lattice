/**
 * Integration: the owned multi-format export (PDF / PPTX / PNG) end-to-end.
 *
 * Renders the 3-slide fixture deck through feybon once per output
 * extension and asserts each artifact is real and well-formed:
 *   - .pdf  : the original vector path still works (regression guard).
 *   - .pptx : a valid OOXML zip with one slide part + one media image per slide.
 *   - .odp  : a valid OpenDocument package with one page + one picture per slide.
 *   - .png  : one PNG per slide (`<base>.NNN.png`) at the 2× raster size.
 * No marp-cli — this is the marp-free export path. Slow tier (spawns Chromium);
 * kept tight with the same no-Mermaid fixture the screenshot suite uses.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { skipUnlessCI } = require('../../helpers/chrome');
const path   = require('path');
const fs     = require('fs');
const os     = require('os');
const { spawnSync, execFileSync } = require('child_process');
const { runNode, runNodeSync, EXPORT_WATCH } = require('../../helpers/spawn-progress');

/**
 * The text of the PDF attachment named `name`, or null when there is none. Walks the catalog's
 * /Names /EmbeddedFiles name tree (flat, as pdf-lib's `attach` writes it) and decodes the stream
 * through its own filters.
 */
function embeddedFileText(doc, name) {
  const { PDFName, PDFDict, PDFArray, decodePDFRawStream } = require('pdf-lib');
  const names = doc.catalog.lookup(PDFName.of('Names'), PDFDict)?.lookup(PDFName.of('EmbeddedFiles'), PDFDict)?.lookup(PDFName.of('Names'), PDFArray);
  if (!names) return null;
  for (let i = 0; i + 1 < names.size(); i += 2) {
    const spec = names.lookup(i + 1, PDFDict);
    const label = (spec.lookup(PDFName.of('UF')) ?? spec.lookup(PDFName.of('F'))).decodeText();
    if (label !== name) continue;
    const stream = spec.lookup(PDFName.of('EF'), PDFDict).lookup(PDFName.of('F'));
    return Buffer.from(decodePDFRawStream(stream).decode()).toString('utf8');
  }
  return null;
}

describe('export-formats', () => {
  const ROOT     = path.join(__dirname, '..', '..', '..');
  const EMULATOR = path.join(ROOT, 'feybon.js');
  const FIXTURE  = path.join(ROOT, 'test', 'fixtures', 'preview-deck.md');
  // A deck carrying one keyed chart + one Mermaid diagram — exercises the image
  // set's standalone-SVG extraction (both kinds), which the no-Mermaid FIXTURE can't.
  const CHART_DIAGRAM_FIXTURE = path.join(ROOT, 'test', 'fixtures', 'chart-diagram-deck.md');
  // Every feybon.js run here is watched for a HANG, not timed (F4, engineering/decisions/2026-11-06-flaky-tests.md):
  // runNodeSync fails it when its process tree, Chromium included, spins past its CPU budget or uses no more CPU than
  // an idle process for 10 s, and at a wall-clock ceiling sized for the slowest runner. So no test below carries a
  // `timeout` of its own: a fixed total measured the machine's load (this file's tests ran 4.5x over under 64 CPU
  // burners), and spawnSync blocks the event loop, so a test timeout could only fire between runs anyway.
  const WATCH = EXPORT_WATCH;

  function tmpDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-export-'));
  }

  function run(out, extra = []) {
    return runNodeSync(EMULATOR, [FIXTURE, out, '--quiet', ...extra], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env },
      ...WATCH,
    });
  }

  function readPngDimensions(file) {
    const buf = fs.readFileSync(file);
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `not a PNG: ${file}`);
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }

  test('renders a valid vector PDF (regression guard)', () => {
    const out = path.join(tmpDir(), 'deck.pdf');
    const r = run(out);
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    assert.ok(fs.existsSync(out), 'pdf should exist');
    assert.equal(fs.readFileSync(out).subarray(0, 5).toString(), '%PDF-', 'not a PDF');
  });

  test('creates a missing output folder instead of crashing after the render', () => {
    // A batch loop writes `out/<name>.pdf`; the folder may not exist yet. This used to
    // die on ENOENT with a Node stack trace at the first write, after the whole render.
    const out = path.join(tmpDir(), 'nested', 'out', 'deck.pdf');
    const r = run(out);
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    assert.doesNotMatch(r.stderr, /ENOENT/);
    assert.equal(fs.readFileSync(out).subarray(0, 5).toString(), '%PDF-', 'not a PDF');
  });

  test('--paper fits each slide onto a standard sheet with a baked paper MediaBox', () => {
    const out = path.join(tmpDir(), 'paper.pdf');
    const r = runNodeSync(EMULATOR, [FIXTURE, out, '--quiet', '--paper', 'a4', '--orientation', 'portrait'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    // pdf-lib writes object streams (compressed), so read the geometry with poppler's
    // pdfinfo (the same toolchain the sibling raster tests use). A4 portrait = 794×1123px
    // @96dpi → 595.5×842.25pt (×0.75); one page per slide, on the sheet not the slide box.
    const info = execFileSync('pdfinfo', [out], { encoding: 'utf8' });
    assert.match(info, /Page size:\s*595\.5 x 842\.25 pts/, `expected A4 portrait, got:\n${info}`);
    assert.match(info, /Pages:\s*3\b/, 'one sheet per fixture slide');
  });

  test('--paper rejects an unknown sheet', () => {
    const out = path.join(tmpDir(), 'bad.pdf');
    const r = runNodeSync(EMULATOR, [FIXTURE, out, '--quiet', '--paper', 'tabloid'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.notEqual(r.status, 0, 'should exit non-zero on an invalid --paper');
    assert.match(r.stderr, /--paper must be one of/);
  });

  test('--raster with --paper keeps the sheet, and the tool warns about neither flag', () => {
    // It used to print "ignoring for --raster PDF" here and then apply the sheet.
    const out = path.join(tmpDir(), 'raster-paper.pdf');
    const r = runNodeSync(EMULATOR, [FIXTURE, out, '--quiet', '--raster', '--paper', 'a4', '--orientation', 'portrait'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    assert.doesNotMatch(r.stderr, /ignoring/, 'both flags apply to a PDF, so neither is reported as ignored');
    const info = execFileSync('pdfinfo', [out], { encoding: 'utf8' });
    assert.match(info, /Page size:\s*595\.5 x 842\.25 pts/, `expected the A4 sheet with --raster too, got:\n${info}`);
    assert.match(info, /Pages:\s*3\b/, 'one sheet per fixture slide');
  });

  test('--raster and --paper name the output they skip, with a reason that is true of it', () => {
    // Three messages used to be wrong here: a `.zip` read ".imageset" (the format's internal name), and both a
    // `.feybon` project (the deck, not a render of it) and an `--editable` office file (its text is text boxes)
    // read "already image-per-slide". The extension prints as typed.
    const cases = [
      ['deck.feybon', 'a .feybon project is the deck, not a render of it', []],
      ['deck.ZIP', 'a .ZIP is already image-per-slide', []],
      ['deck.pptx', 'an editable .pptx keeps its text as text boxes', ['--editable']],
    ];
    for (const [name, why, extra] of cases) {
      const r = runNodeSync(EMULATOR, [FIXTURE, path.join(tmpDir(), name), '--quiet', '--raster', '--paper', 'a4', ...extra], {
        cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
      });
      assert.equal(r.status, 0, `emulator failed for ${name}: ${r.stderr}`);
      assert.ok(r.stderr.includes(`--raster applies only to .pdf output (${why}) — ignoring.`), `${name}: the --raster line, got:\n${r.stderr}`);
      assert.ok(r.stderr.includes(`--paper/--orientation apply only to .pdf output — ignoring for ${path.extname(name)}.`), `${name}: the --paper line, got:\n${r.stderr}`);
    }
  });

  test('renders an OOXML .pptx with one slide + image per slide', async () => {
    const out = path.join(tmpDir(), 'deck.pptx');
    const r = run(out);
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    assert.ok(fs.existsSync(out), 'pptx should exist');

    const bytes = fs.readFileSync(out);
    assert.equal(bytes.subarray(0, 4).toString('hex'), '504b0304', 'pptx is not a zip');

    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(bytes);
    const names = Object.keys(zip.files);
    const slides = names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    const media  = names.filter((n) => /^ppt\/media\/.+\.png$/i.test(n));
    assert.equal(slides.length, 3, `expected 3 slides, got ${slides.length}`);
    assert.equal(media.length, 3, `expected 3 images, got ${media.length}`);
  });

  test('renders an OpenDocument .odp with one page + picture per slide', async () => {
    const out = path.join(tmpDir(), 'deck.odp');
    const r = run(out);
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const bytes = fs.readFileSync(out);
    assert.equal(bytes.subarray(0, 4).toString('hex'), '504b0304', 'odp is not a zip');
    // ODF identifies itself by a STORED `mimetype` as the first entry.
    assert.equal(bytes.subarray(30, 38).toString(), 'mimetype');

    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(bytes);
    assert.equal(await zip.file('mimetype').async('string'), 'application/vnd.oasis.opendocument.presentation');
    const content = await zip.file('content.xml').async('string');
    const pictures = Object.keys(zip.files).filter((n) => /^Pictures\/slide\d+\.png$/.test(n));
    assert.equal(content.match(/<draw:page /g).length, 3, 'expected 3 pages');
    assert.equal(pictures.length, 3, `expected 3 pictures, got ${pictures.length}`);
  });

  test('--editable .odp: real text boxes over text-free pictures, fonts embedded', async () => {
    const out = path.join(tmpDir(), 'deck.odp');
    const r = run(out, ['--editable']);
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const content = await zip.file('content.xml').async('string');
    assert.equal(content.match(/<draw:page /g).length, 3);
    assert.ok((content.match(/<draw:text-box>/g) || []).length >= 3, 'every slide has text boxes');
    const fonts = Object.keys(zip.files).filter((n) => n.startsWith('Fonts/'));
    assert.ok(fonts.length >= 1, 'the deck fonts are embedded');
    assert.match(content, /style:font-name="/, 'runs name an embedded face');
  });

  test('--editable .pptx: text boxes over each picture; plain .pptx stays image-only', async () => {
    const JSZip = require('jszip');
    const edited = path.join(tmpDir(), 'deck.pptx');
    assert.equal(run(edited, ['--editable']).status, 0);
    const zip = await JSZip.loadAsync(fs.readFileSync(edited));
    const slide = await zip.file('ppt/slides/slide1.xml').async('string');
    assert.match(slide, /<p:sp>/, 'a text box');
    assert.match(slide, /<a:t>[^<]+<\/a:t>/, 'with text in it');
    assert.ok(Object.keys(zip.files).some((n) => /^ppt\/fonts\/.+\.fntdata$/.test(n)), 'fonts embedded as EOT');
    assert.match(await zip.file('ppt/presentation.xml').async('string'), /<p:embeddedFontLst>/);
  });

  // The source CLI passed while the PUBLISHED bundle crashed: esbuild wrapped a default
  // import (woff2-encoder) so that `--editable` died on "decompress is not a function".
  test('the published CLI bundle writes an editable .odp too', async (t) => {
    const bundle = path.join(ROOT, 'dist', 'feybon.js');
    const why = skipUnlessCI(!fs.existsSync(bundle), 'dist/feybon.js not built');
    if (why) return t.skip(why);
    const out = path.join(tmpDir(), 'deck.odp');
    const r = runNodeSync(bundle, [FIXTURE, out, '--quiet', '--editable'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH });
    assert.equal(r.status, 0, `bundled CLI failed: ${r.stderr}`);
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    assert.ok(Object.keys(zip.files).some((n) => n.startsWith('Fonts/')), 'fonts embedded by the bundle');
  });

  test('--editable on another format warns and is ignored', () => {
    const out = path.join(tmpDir(), 'deck.png');
    const r = run(out, ['--editable']);
    assert.equal(r.status, 0);
    assert.match(r.stderr + r.stdout, /--editable applies only to \.odp and \.pptx/);
  });

  // `--image-mode` used to apply to .zip only, so `deck.md out.png --image-mode dark` rendered light
  // without a word (#1895 follow-up). A forced dark PNG now matches the deck that says `color-mode: dark`,
  // byte for byte, `dark` slide class included.
  test('.png --image-mode dark renders exactly as color-mode: dark', () => {
    const dir = tmpDir();
    const body = '\n<!-- @meta{layout=title} -->\n\n# Dark\n\n---\n\n<!-- @meta{layout=content} -->\n\n## A content slide\n\nIts canvas follows the mode.\n';
    const plain = path.join(dir, 'plain.md');
    const declared = path.join(dir, 'declared.md');
    fs.writeFileSync(plain, `---\npalette: cuoio\n---\n${body}`);
    fs.writeFileSync(declared, `---\npalette: cuoio\ncolor-mode: dark\n---\n${body}`);
    const render = (md, out, extra = []) => {
      const r = runNodeSync(EMULATOR, [md, path.join(dir, out), '--quiet', ...extra], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH });
      assert.equal(r.status, 0, `feybon failed: ${r.stderr}`);
      return [1, 2].map((n) => fs.readFileSync(path.join(dir, `${out.replace(/\.png$/, '')}.00${n}.png`)));
    };
    const forced = render(plain, 'forced.png', ['--image-mode', 'dark']);
    const wanted = render(declared, 'wanted.png');
    const light = render(plain, 'light.png');
    for (const [i, png] of forced.entries()) assert.ok(png.equals(wanted[i]), `slide ${i + 1}: --image-mode dark differs from color-mode: dark`);
    // The title slide is dark in both modes; the content slide is the one a light render gets wrong.
    assert.ok(!forced[1].equals(light[1]), 'the content slide under --image-mode dark is the light render');
  });

  // The light half of the same rule: a deck that declares `color-mode: dark`, forced light, matches the deck that
  // declares `color-mode: light`. Before, it got the light palette but kept the `dark` slide class.
  test('.png --image-mode light on a dark deck renders exactly as color-mode: light', () => {
    const dir = tmpDir();
    const body = '\n<!-- @meta{layout=title} -->\n\n# Light\n\n---\n\n<!-- @meta{layout=content} -->\n\n## A content slide\n\nIts canvas follows the mode.\n';
    const dark = path.join(dir, 'dark.md');
    const light = path.join(dir, 'light.md');
    fs.writeFileSync(dark, `---\npalette: cuoio\ncolor-mode: dark\n---\n${body}`);
    fs.writeFileSync(light, `---\npalette: cuoio\ncolor-mode: light\n---\n${body}`);
    const render = (md, out, extra = []) => {
      const r = runNodeSync(EMULATOR, [md, path.join(dir, out), '--quiet', ...extra], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH });
      assert.equal(r.status, 0, `feybon failed: ${r.stderr}`);
      return [1, 2].map((n) => fs.readFileSync(path.join(dir, `${out.replace(/\.png$/, '')}.00${n}.png`)));
    };
    const forced = render(dark, 'forced.png', ['--image-mode', 'light']);
    const wanted = render(light, 'wanted.png');
    for (const [i, png] of forced.entries()) assert.ok(png.equals(wanted[i]), `slide ${i + 1}: --image-mode light on a dark deck differs from color-mode: light`);
  });

  test('--image-mode on an output it cannot apply to warns', () => {
    const r = run(path.join(tmpDir(), 'deck.pdf'), ['--image-mode', 'dark']);
    assert.equal(r.status, 0);
    assert.match(r.stderr + r.stdout, /--image-mode applies to \.png and \.zip output; ignored for \.pdf/);
  });

  // Parse a poppler P6 .ppm (raw RGB) into { w, h, data }.
  function readPPM(file) {
    const buf = fs.readFileSync(file);
    let pos = 0;
    const ws = (b) => b === 32 || b === 10 || b === 13 || b === 9;
    const tok = () => {
      while (ws(buf[pos])) pos++;
      const s = pos;
      while (!ws(buf[pos])) pos++;
      return buf.toString('ascii', s, pos);
    };
    assert.equal(tok(), 'P6', `not a P6 ppm: ${file}`);
    const w = +tok();
    const h = +tok();
    tok();      // maxval
    pos += 1;   // single whitespace separator before the pixel block
    return { w, h, data: buf.subarray(pos) };
  }

  // Count pixels near the overflow ring's danger red (#d4351c) along the bottom
  // and left edges — where the 4px inset ring lands, away from the top spectrum
  // band. The ring is a color-only box-shadow (invisible to pdftotext), so this
  // raster check is what actually guards the strip.
  function ringRedPixels(ppm) {
    const { w, h, data } = readPPM(ppm);
    const red = (i) =>
      Math.abs(data[i] - 212) < 45 && Math.abs(data[i + 1] - 53) < 45 && Math.abs(data[i + 2] - 28) < 45;
    let n = 0;
    for (let y = h - 6; y < h; y++) for (let x = 0; x < w; x++) if (red((y * w + x) * 3)) n++;
    for (let y = 40; y < h; y++) for (let x = 0; x < 6; x++) if (red((y * w + x) * 3)) n++;
    return n;
  }

  test('warns on overflow but keeps the ring out of the exported PDF — even when the deck loads the live runtime', () => {
    // The red inset ring + "OVERFLOWS" tab is the AUTHORING signal; a delivered PDF
    // must not carry it — a red QA box in front of a board is worse than the silent
    // clip overflow:hidden already applies. That is now the DEFAULT (`reader`)
    // rather than a hard-wire: the emulator reads the overflow-marker setting, and
    // the level-aware behavior is pinned in the test below this one. What this test
    // guards is that the default never regresses to the loud signal. Two mechanisms can paint it: the emulator's own inline watcher
    // (the ring, via the `.overflow` class — removed by the export strip) and
    // the live-preview runtime (feybon-runtime.js — the ring AND the tab, on a
    // MutationObserver/ResizeObserver/rAF loop that would re-mark during print
    // unless the export neutralizes the runtime). The galleries embed that
    // runtime for VS Code preview, so reproduce that exact case: an overflowing
    // slide in a deck that loads the runtime. Assert the emulator (a) warns on
    // stderr and (b) leaves no danger-red ring in the export. Empirically: a
    // built-in render shows ~0 ring pixels; reverting either the strip or the
    // runtime abort shows thousands — so this fails if either regresses.
    const dir = tmpDir();
    // Copy the runtime next to the fixture so `src="feybon-runtime.js"` resolves;
    // without the export-time abort it re-marks the overflow and re-paints the ring.
    fs.copyFileSync(path.join(ROOT, 'dist', 'feybon-runtime.js'), path.join(dir, 'feybon-runtime.js'));
    const src = path.join(dir, 'overflow.md');
    const wall = Array.from({ length: 40 }, (_, i) =>
      `- Point ${i + 1}: a deliberately long line of body copy engineered to push this slide's content well past the bottom of the frame so the overflow watcher fires.`,
    ).join('\n');
    fs.writeFileSync(
      src,
      `<!-- @meta{layout=content} -->\n\n## A slide that cannot possibly fit\n\n${wall}\n\n<script src="feybon-runtime.js"></script>\n`,
    );

    const out = path.join(dir, 'overflow.pdf');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], {
      // Neutralize the ambient standing default — this test is about the DEFAULT,
      // so a developer with FEYBON_OVERFLOW_MARKER set in their shell must not
      // change what it measures.
      cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_OVERFLOW_MARKER: '' }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    assert.match(r.stderr, /OVERFLOW/, 'expected the emulator to warn about overflow on stderr');

    // Rasterize page 1 at 1:1 (96 dpi → the 4px ring stays 4px) and pixel-check.
    execFileSync('pdftoppm', ['-r', '96', '-f', '1', '-l', '1', out, path.join(dir, 'page')]);
    const ring = ringRedPixels(path.join(dir, 'page-1.ppm'));
    assert.ok(ring < 50, `overflow ring leaked into the export: ${ring} danger-red edge pixels (expected ~0)`);
  });

  // The setting is READ on this path — the point of wiring it here. A setting the
  // primary export ignores is not a setting, and `--overflow-marker=author` silently
  // doing nothing in a PDF was the state before this.
  test('the emulator reads --overflow-marker: author draws the ring, off draws nothing', () => {
    const dir = tmpDir();
    const src = path.join(dir, 'lvl.md');
    const wall = Array.from({ length: 40 }, (_, i) =>
      `- Point ${i + 1}: a deliberately long line of body copy engineered to push this slide's content well past the bottom of the frame so the overflow watcher fires.`,
    ).join('\n');
    fs.writeFileSync(src, `<!-- @meta{layout=content} -->\n\n## A slide that cannot possibly fit\n\n${wall}\n`);

    const render = (level) => {
      const out = path.join(dir, `${level}.pdf`);
      const r = runNodeSync(EMULATOR, [src, out, '--quiet', `--overflow-marker=${level}`], {
        cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_OVERFLOW_MARKER: '' }, ...WATCH,
      });
      assert.equal(r.status, 0, `emulator failed at ${level}: ${r.stderr}`);
      // The console channel is unconditional — it is the author's, at every level.
      assert.match(r.stderr, /OVERFLOW/, `${level} must still warn on stderr`);
      execFileSync('pdftoppm', ['-r', '96', '-f', '1', '-l', '1', out, path.join(dir, `${level}-page`)]);
      // TEXT as well as pixels. The ring oracle cannot tell `reader` from `off` —
      // neither draws one — so on its own it left the behavior that actually
      // CHANGED (a delivered PDF now carries a "Content clipped" tag where it
      // carried nothing) with no coverage: deleting the tag entirely kept both
      // assertions green. The tab is real text in the PDF, so read it back.
      const text = execFileSync('pdftotext', [out, '-'], { encoding: 'utf8' });
      return { ring: ringRedPixels(path.join(dir, `${level}-page-1.ppm`)), text };
    };

    // `author` PAINTS the danger ring and names the defect — the assertion that
    // proves the setting is read, and the exact inverse of the default test above.
    const author = render('author');
    assert.ok(author.ring > 500, 'author must draw the danger ring in the PDF');
    // Case-insensitive: the author tab is `text-transform: uppercase`, and Chromium
    // applies that to the PDF's TEXT layer, so it extracts as "OVERFLOWS".
    assert.match(author.text, /overflows/i, 'author names the defect in text');

    // `reader` is the DEFAULT and the whole point: no ring, but the loss is stated.
    const reader = render('reader');
    assert.ok(reader.ring < 50, 'reader must not draw the danger ring');
    assert.match(reader.text, /content clipped/i, 'reader states the loss plainly');

    // `off` draws nothing at all — neither ring nor text.
    const off = render('off');
    assert.ok(off.ring < 50, 'off must leave no ring');
    assert.doesNotMatch(off.text, /content clipped|overflows/i, 'off leaves no marker text');
  });

  // The self-contained player is the one export that cannot READ the setting at view
  // time — player-core.mjs drops every inline script from the document it is handed —
  // so the level has to be BAKED into its DOM at export. It was not: the player was
  // assembled from the pre-browser static render, which no overflow watcher had ever
  // touched, so `--player` was permanently equal to `off` whatever the flag said. That
  // is invisible from the PDF assertions above, hence its own test.
  // THREE full player renders. This test once measured 59.2s of a 60s budget, and tripling
  // the budget only moved the line: a loaded runner ran it to 140s per render. Each render is
  // now watched for a hang by runNodeSync (see WATCH above), which reports the reason ("spun",
  // "used no more CPU than an idle process") instead of a status-null "render failed".
  test('--player bakes the resolved overflow-marker level into the shipped HTML', () => {
    const dir = tmpDir();
    const src = path.join(dir, 'pl.md');
    const wall = Array.from({ length: 40 }, (_, i) =>
      `- Point ${i + 1}: a deliberately long line of body copy engineered to push this slide's content well past the bottom of the frame so the overflow watcher fires.`,
    ).join('\n');
    fs.writeFileSync(src, `<!-- @meta{layout=content} -->\n\n## A slide that cannot possibly fit\n\n${wall}\n`);

    const play = (level) => {
      const out = path.join(dir, `${level}.pdf`);
      const r = runNodeSync(EMULATOR, [src, out, '--quiet', '--player', `--overflow-marker=${level}`], {
        cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_OVERFLOW_MARKER: '' }, ...WATCH,
      });
      assert.equal(r.status, 0, `player render failed at ${level}: ${r.stderr}`);
      return fs.readFileSync(out.replace(/\.pdf$/, '.html'), 'utf8');
    };

    // The attribute is what base.modifiers.css keys the treatment off, and the tab text
    // is what a recipient actually reads — assert both, so a baked attribute with no tab
    // (or a tab carrying the wrong register's wording) still fails.
    // Every attribute assertion is anchored to `<section …` on purpose. The bare
    // string `data-feybon-overflow-marker="reader"` ALSO occurs in the inlined
    // feybon.css, inside base.modifiers.css's
    //   section.overflow:not([…="reader"]):not([…="off"]) { box-shadow: … }
    // so an unanchored regex passes on a player whose sections carry NO marker
    // attribute at all — which is the one state that renders the 4px red author ring
    // in a reader artifact. The assertion has to prove the SECTION carries it.
    const author = play('author');
    assert.match(author, /<section[^>]*data-feybon-overflow-marker="author"/, 'author level must be baked onto the section');
    assert.match(author, /class="overflow-tab"[^>]*>Overflows</, 'author bakes the "Overflows" flag');
    assert.match(author, /<section[^>]*class="[^"]*\boverflow\b/, 'author bakes the ring class');

    const reader = play('reader');
    assert.match(reader, /<section[^>]*data-feybon-overflow-marker="reader"/, 'reader level must be baked onto the section');
    assert.match(reader, /class="overflow-tab"[^>]*>Content clipped</, 'reader bakes the calm tag');

    // `off` is the level that used to be indistinguishable from every other one here.
    // Match the ELEMENT form (`class="overflow-tab"`), never the bare token: the token
    // appears 4x in the inlined feybon.css, and it is absent from a shipped `off`
    // player only because the P6 CSS prune removed it. That prune is best-effort and
    // silent by design (it launches a second Chromium and gives up on a small
    // container), so the bare-token form would fail a CORRECT `off` bake whenever a
    // size optimization happened not to run.
    const off = play('off');
    assert.match(off, /<section[^>]*data-feybon-overflow-marker="off"/, 'off level must be baked onto the section');
    assert.doesNotMatch(off, /class="overflow-tab"/, 'off bakes no tab element at all');
  });

  // ── PDF portability: SVG-image rasterization, --raster, --embed-source ────

  // A 2-slide deck exercising both SVG image channels: an `image` slide's placed photo (CSS
  // background-image on .feybon-bg) and an inline `![](…)` <img> — plus a
  // speaker note and a marker string for the --embed-source round-trip.
  const SOURCE_MARKER = 'FEYBON-EMBED-SOURCE-MARKER-7f3a';
  const NOTE_MARKER   = 'Raster note marker 9c1d';
  function writeSvgFixture(dir) {
    fs.copyFileSync(
      path.join(ROOT, 'lib', 'samples', 'photo-wide.svg'),
      path.join(dir, 'photo.svg'),
    );
    const src = path.join(dir, 'deck.md');
    fs.writeFileSync(src, [
      '---', 'pagination: true', '---', '',
      '<!-- @meta{layout=image} -->', '',
      '![A photo](photo.svg)', '',
      '# SVG background', '',
      `<!-- @note{${NOTE_MARKER}} -->`, '',
      '---', '',
      '<!-- @meta{layout=content} -->', '',
      '## Inline SVG image', '',
      `${SOURCE_MARKER}`, '',
      '![sample](photo.svg)', '',
    ].join('\n'));
    return src;
  }

  // Parse `pdfimages -list` output into data rows (skip the 2 header lines).
  function pdfImageRows(pdf) {
    const out = execFileSync('pdfimages', ['-list', pdf], { encoding: 'utf8' });
    return out.split('\n').slice(2).filter((l) => l.trim());
  }

  test('rasterizes SVG images in the vector PDF by default (#690 iOS Quartz portability)', () => {
    const dir = tmpDir();
    const src = writeSvgFixture(dir);
    const out = path.join(dir, 'deck.pdf');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    // Every SVG placement must land as a plain raster image XObject — the
    // universally supported construct — not the shading-pattern / transparency-
    // group vectors Quartz mishandles. One image per placement (bg + inline).
    const rows = pdfImageRows(out);
    assert.ok(rows.length >= 2, `expected ≥2 raster image XObjects (bg + inline), got ${rows.length}:\n${rows.join('\n')}`);
    // The rest of the page stays vector: text must remain selectable.
    const text = execFileSync('pdftotext', [out, '-'], { encoding: 'utf8' });
    assert.match(text, /Inline SVG image/, 'vector text should survive the SVG swap');
  });

  test('--keep-vector-images keeps the SVG placements vector (opt-out)', () => {
    const dir = tmpDir();
    const src = writeSvgFixture(dir);
    const out = path.join(dir, 'deck.pdf');
    // --keep-vector-images governs Chrome's printer: the shared writer always lays a photo
    // under the page, so the raster-count assertion below is about --chrome-pdf.
    const r = runNodeSync(EMULATOR, [src, out, '--quiet', '--keep-vector-images', '--chrome-pdf'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    assert.equal(pdfImageRows(out).length, 0, 'opt-out export should carry no raster image XObjects');
  });

  // A finish deck: two finish slides and one opted out.
  function writeFinishFixture(dir) {
    const src = path.join(dir, 'finish.md');
    fs.writeFileSync(src, [
      '---', 'marp: true', 'palette: indaco', 'finish: atrium', '---', '',
      '# Baked finish one', '', 'Body text stays vector.', '', '---', '',
      '<!-- @meta{class=no-finish} -->', '', '# Opted out', '', '---', '',
      '# Baked finish two', '',
    ].join('\n'));
    return src;
  }

  // Page 1 rendered to grayscale at 20 dpi: the mean of a corner region, 0 (black) to 255.
  let cornerRuns = 0;
  function cornerMean(pdf, dir, { right = true, top = true } = {}) {
    const base = path.join(dir, `corner-${++cornerRuns}x`); // a counter (and an end mark), so each raster has its own name
    execFileSync('pdftoppm', ['-gray', '-r', '20', '-f', '1', '-l', '1', pdf, base]);
    const file = fs.readdirSync(dir).map((f) => path.join(dir, f)).find((f) => f.startsWith(base) && f.endsWith('.pgm'));
    const buf = fs.readFileSync(file);
    const [, w, h] = buf.toString('latin1', 0, 20).match(/P5\s+(\d+)\s+(\d+)\s+255\s/).map(Number);
    const data = buf.subarray(buf.length - w * h);
    let sum = 0, n = 0;
    const x0 = right ? Math.floor(w * 0.8) : 0, y0 = top ? 0 : Math.floor(h * 0.8);
    for (let y = y0; y < y0 + Math.floor(h * 0.2); y++) for (let x = x0; x < x0 + Math.floor(w * 0.2); x++) { sum += data[y * w + x]; n++; }
    return sum / n;
  }

  test('composes the PDF with the shared writer: the finish drawn, a photo only where nothing is, real tagged text on top', () => {
    const dir = tmpDir();
    const out = path.join(dir, 'deck.pdf');
    const r = runNodeSync(EMULATOR, [writeFinishFixture(dir), out], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    assert.match(r.stdout, /PDF writer: \d+ words/, `the shared writer must run, not fall back to Chrome:\n${r.stdout}`);
    // The finish pages (1 and 3) draw their finish layer (read-slide.mjs `readFinishLayer`): no slide-sized photo, and the glow
    // as one opaque quarter-resolution picture with no soft mask. The opted-out page keeps its one opaque 1x photo.
    const rows = pdfImageRows(out);
    const cols = rows.map((row) => row.trim().split(/\s+/));
    const onPage = (n) => cols.filter((c) => Number(c[0]) === n);
    for (const page of [1, 3]) {
      assert.deepEqual(onPage(page).filter((c) => c[2] === 'image' && Number(c[3]) >= 1200).map((c) => c.join(' ')), [], `page ${page}: no slide photo over a drawn finish layer:\n${rows.join('\n')}`);
      assert.ok(onPage(page).some((c, i, all) => c[2] === 'image' && c[3] === '320' && all[i + 1]?.[2] !== 'smask'), `page ${page}: the glow is one opaque picture:\n${rows.join('\n')}`);
    }
    const plain = onPage(2);
    assert.equal(plain.length, 1, `the opted-out page has one photo:\n${rows.join('\n')}`);
    assert.match(plain[0].join(' '), /\bimage 1280 720\b/, 'a 1x slide photo');
    assert.equal(rows.filter((r) => r.trim().startsWith('2 ')).some((r) => /\bsmask\b/.test(r)), false, 'the photo is opaque');
    const text = execFileSync('pdftotext', [out, '-'], { encoding: 'utf8' });
    assert.match(text, /Body text stays vector/, 'slide text must be real, selectable text with its spaces');
    const fonts = execFileSync('pdffonts', [out], { encoding: 'utf8' }).split('\n').slice(2).filter((l) => l.trim());
    // Embedded (pdffonts' `emb` column). Every font is also cut to the characters used, but
    // pdf-lib names it without the ABCDEF+ prefix, so the `sub` column cannot show it.
    assert.ok(fonts.length > 0 && fonts.every((l) => /\byes\s+(yes|no)\s+(yes|no)\s+\d+\s+\d+\s*$/.test(l)), `every font embedded:\n${fonts.join('\n')}`);
    const info = execFileSync('pdfinfo', [out], { encoding: 'utf8' });
    assert.match(info, /Tagged:\s+yes/, 'the PDF is tagged, like the one Chrome prints');
    // …and the tags say what each block is: the slide's heading reads as a heading, its
    // body as a paragraph, in slide order.
    const tree = execFileSync('pdfinfo', ['-struct-text', out], { encoding: 'utf8' });
    assert.match(tree, /^Document/m, 'one Document root');
    assert.match(tree, /^\s+H1\b[^\n]*\n\s+"Baked/m, `the first slide's title is an H1:\n${tree.slice(0, 600)}`);
    assert.match(tree, /^\s+P\b[^\n]*\n\s+"Body/m, 'the body copy is a P');
  });

  test('print mode exports no finish at all', () => {
    const dir = tmpDir();
    const src = writeFinishFixture(dir);
    const rich = path.join(dir, 'rich.pdf');
    assert.equal(runNodeSync(EMULATOR, [src, rich, '--quiet'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH }).status, 0);
    fs.writeFileSync(src, fs.readFileSync(src, 'utf8').replace('finish: atrium', 'finish: atrium\ncolor-mode: print'));
    const out = path.join(dir, 'deck.pdf');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    // The finish's corner glow is gone from the photo: the empty top-right corner of a
    // print-mode page is paper white, where the color page carries the finish.
    const printCorner = cornerMean(out, dir), richCorner = cornerMean(rich, dir);
    assert.ok(printCorner > 250, `print mode leaves the corner paper-white, got mean ${printCorner.toFixed(1)}`);
    assert.ok(richCorner < printCorner, `the color page carries a finish there (${richCorner.toFixed(1)} vs ${printCorner.toFixed(1)}) — else this test proves nothing`);
  });

  test('card borders are drawn as vectors, not left in the photo to blur on a big screen', () => {
    const dir = tmpDir();
    const src = path.join(dir, 'cards.md');
    fs.writeFileSync(src, '---\npalette: cuoio\ncolor-mode: dark\n---\n\n<!-- @meta{layout=stats} -->\n\n## Four cards\n\n1. $14.2M\n   - revenue\n2. 118%\n   - retention\n3. 3.1%\n   - churn\n4. 41\n   - logos\n');
    const out = path.join(dir, 'cards.pdf'), rep = path.join(dir, 'report.json');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_PDF_REPORT: rep }, ...WATCH });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const report = JSON.parse(fs.readFileSync(rep, 'utf8'));
    // The slide has no SVG, so every shape is a lifted border: one ring per card at least.
    assert.ok(report.shapes >= 4, `the four card borders are vector shapes (got ${report.shapes})`);
    assert.deepEqual(Object.keys(report.refusedShapes || {}).filter((k) => k.startsWith('border-')), [], 'no card border is left in the photo');
  });

  test('a border the writer cannot draw exactly stays in the photo', () => {
    // Each slide is a case the checker broke (2026-09-27): drawn over the photo, the border
    // came out wrong, so it must be refused and left where the browser painted it.
    const dir = tmpDir();
    const src = path.join(dir, 'refuse.md');
    const slides = [
      // A see-through group: the border blends over the background, not the box's own fill.
      '<div style="background:#f00;padding:40px;width:600px"><div style="opacity:0.5"><div style="background:#fff;border:20px solid #000;height:100px"></div></div></div>',
      // An inline box that wraps: one border piece per line, not one box around them all.
      '<p style="font-size:40px;width:500px">Lead text and then <span style="border:3px solid #e00;padding:0 4px">a bordered inline span that wraps across several lines here</span> and more.</p>',
      // Collapsed table borders are shared between cells.
      '<table style="border-collapse:collapse"><tr><td style="border:6px solid #00c;padding:20px">A</td><td style="border:6px solid #00c;padding:20px">B</td></tr></table>',
      // An overlay with pointer-events:none still paints over the border.
      '<div style="position:relative;width:400px;height:200px"><div style="border:8px solid #0a0;width:300px;height:150px"></div><div style="position:absolute;left:0;top:0;width:400px;height:40px;background:#fc0;pointer-events:none"></div></div>',
    ];
    fs.writeFileSync(src, `---\npalette: cuoio\n---\n\n${slides.map((h, i) => `## Case ${i + 1}\n\n${h}`).join('\n\n---\n\n')}\n`);
    const out = path.join(dir, 'refuse.pdf'), rep = path.join(dir, 'report.json');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_PDF_REPORT: rep }, ...WATCH });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const refused = JSON.parse(fs.readFileSync(rep, 'utf8')).refusedShapes || {};
    for (const why of ['border-opacity', 'border-wrapped', 'border-collapsed-table', 'border-covered']) {
      assert.ok(refused[why] > 0, `${why} is refused (report: ${JSON.stringify(refused)})`);
    }
  });

  test('an empty overlay does not push text out of the text layer, and an escaped SVG is still drawn', () => {
    // Two regressions from the second checker's fixes (caught by the third, 2026-09-27):
    // making everything hit-testable let an empty pointer-events:none SVG (sketch mode's ink
    // layer) 'cover' the words under it; and clipping SVG to every overflow ancestor, rather
    // than its containing-block chain, erased an absolutely positioned SVG that escapes one.
    const dir = tmpDir();
    const src = path.join(dir, 'overlay.md');
    fs.writeFileSync(src, [
      '---\npalette: cuoio\n---\n',
      '## Overlay\n\n<div style="position:relative"><p>Quartzite halyard zephyr marmot.</p><svg style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"></svg></div>\n',
      '---\n\n## Escape\n\n<div style="overflow:hidden;width:200px;height:100px"><div style="position:absolute;left:600px;top:250px"><svg width="80" height="80"><rect width="80" height="80" fill="#c00"/></svg></div></div>\n',
    ].join('\n'));
    const out = path.join(dir, 'overlay.pdf'), rep = path.join(dir, 'report.json');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_PDF_REPORT: rep }, ...WATCH });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const page1 = execFileSync('pdftotext', ['-f', '1', '-l', '1', out, '-'], { encoding: 'utf8' });
    assert.match(page1, /Quartzite halyard zephyr marmot\./, 'the words under an empty overlay stay real text');
    // The red square: its middle, on page 2, at 72 dpi (600+40, 250+40 px, scaled by 0.75).
    const base = path.join(dir, 'p2');
    execFileSync('pdftoppm', ['-r', '72', '-f', '2', '-l', '2', '-singlefile', out, base]);
    const ppm = fs.readFileSync(`${base}.ppm`);
    const [, w, h] = ppm.toString('latin1', 0, 20).match(/P6\s+(\d+)\s+(\d+)\s+255\s/).map(Number);
    const px = ppm.subarray(ppm.length - w * h * 3);
    const at = (x, y) => [...px.subarray((y * w + x) * 3, (y * w + x) * 3 + 3)];
    const [R, G, B] = at(Math.round(640 * 0.75), Math.round(290 * 0.75));
    assert.ok(R > 150 && G < 80 && B < 80, `the escaped SVG square is drawn (rgb ${R},${G},${B})`);
  });

  test('a tall KaTeX matrix bracket leaves the page drawable', () => {
    // Its path data breaks a line after a comma before a negative number. pdf-lib once read
    // that as NaN, and poppler then stopped drawing the rest of the slide: a blank page.
    const dir = tmpDir();
    const src = path.join(dir, 'matrix.md');
    fs.writeFileSync(src, '---\npalette: cuoio\nmath: katex\n---\n\n## Matrix\n\n$$X = \\begin{pmatrix} 1 & x_{11} \\\\ 1 & x_{21} \\\\ \\vdots & \\vdots \\\\ 1 & x_{n1} \\end{pmatrix}$$\n');
    const out = path.join(dir, 'matrix.pdf');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const raster = spawnSync('pdftoppm', ['-r', '20', '-png', out, path.join(dir, 'r')], { encoding: 'utf8' });
    assert.doesNotMatch(raster.stderr, /Error/, `poppler reads every operator on the page:\n${raster.stderr}`);
  });

  test('a card laid over a diagram stays on top of it', () => {
    // SVG shapes are drawn over the photo; one that something paints ABOVE must stay in the
    // photo, or it buries the card (scene.gallery slide 5, found by the thin-line sweep).
    const dir = tmpDir();
    const src = path.join(dir, 'stack.md');
    fs.writeFileSync(src, '---\npalette: cuoio\n---\n\n## Stack\n\n<div style="position:relative;width:600px;height:300px"><svg width="400" height="200"><rect x="0" y="0" width="400" height="200" fill="#c00"/></svg><div style="position:absolute;left:0;top:100px;width:600px;height:200px;background:#fff"></div></div>\n');
    const out = path.join(dir, 'stack.pdf');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const base = path.join(dir, 'p');
    execFileSync('pdftoppm', ['-r', '96', '-singlefile', out, base]);
    const ppm = fs.readFileSync(`${base}.ppm`);
    const [, w, h] = ppm.toString('latin1', 0, 20).match(/P6\s+(\d+)\s+(\d+)\s+255\s/).map(Number);
    const px = ppm.subarray(ppm.length - w * h * 3);
    // Find the red rectangle's top-left on the page, then look 150 px below it (under the card).
    let top = -1, left = -1;
    for (let y = 0; y < h && top < 0; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 3; if (px[o] > 180 && px[o + 1] < 40 && px[o + 2] < 40) { top = y; left = x; break; } }
    assert.ok(top >= 0, 'the red rectangle is on the page');
    const o = ((top + 150) * w + left + 50) * 3;
    assert.ok(px[o] > 230 && px[o + 1] > 230 && px[o + 2] > 230, `the card covers the diagram (rgb ${px[o]},${px[o + 1]},${px[o + 2]})`);
  });

  test('the fourth checker pass: collapsed matrices, nested SVGs, pseudo-element overlays, small badges', () => {
    const dir = tmpDir();
    const src = path.join(dir, 'fourth.md');
    const slides = [
      // A nested <svg> under scale(0): its clip matrix is singular, and inverting it wrote NaN
      // that blanked the rest of the page. The words after it must still be drawn.
      '<svg width="200" height="100"><rect width="200" height="100" fill="#0a0"/><g transform="scale(0)"><svg width="100" height="100"><rect width="100" height="100"/></svg></g></svg>\n\nQuartzite words after the svg.',
      // A nested <svg>: its one half-transparent rect must be drawn once, not twice.
      '<svg width="200" height="100"><svg x="0" y="0" width="200" height="100"><rect width="200" height="100" fill="#00f" fill-opacity=".5"/></svg></svg>',
      // An ancestor ::after bar over text: the words under it stay in the photo.
      '<style>.ov{position:relative}.ov::after{content:"";position:absolute;left:0;top:0;right:0;bottom:0;background:#000}</style><div class="ov"><p>Redacted halyard marmot text.</p></div>',
      // A badge smaller than a grid cell over a big SVG rect: the rect stays in the photo.
      '<div style="position:relative;width:800px;height:400px"><svg width="800" height="400"><rect width="800" height="400" fill="#36c"/></svg><div style="position:absolute;left:130px;top:60px;width:40px;height:20px;background:#e00"></div></div>',
    ];
    fs.writeFileSync(src, `---\npalette: cuoio\n---\n\n${slides.map((h, i) => `## Case ${i + 1}\n\n${h}`).join('\n\n---\n\n')}\n`);
    const out = path.join(dir, 'fourth.pdf'), rep = path.join(dir, 'report.json');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_PDF_REPORT: rep }, ...WATCH });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const raster = spawnSync('pdftoppm', ['-r', '20', '-png', out, path.join(dir, 'r')], { encoding: 'utf8' });
    assert.doesNotMatch(raster.stderr, /Error/, `poppler reads every operator:\n${raster.stderr}`);
    const text = (p) => execFileSync('pdftotext', ['-f', String(p), '-l', String(p), out, '-'], { encoding: 'utf8' });
    assert.match(text(1), /Quartzite words after the svg\./, 'the page after a collapsed SVG is still drawn');
    assert.doesNotMatch(text(3), /Redacted halyard/, 'text under an ancestor ::after bar is not drawn over it');
    const report = JSON.parse(fs.readFileSync(rep, 'utf8'));
    assert.ok(report.refusedShapes['bad-path'] >= 1, 'the collapsed nested SVG is refused, not written');
    assert.ok(report.refusedShapes.covered >= 1, 'the rect under the small badge stays in the photo');
    // Page 2 carries exactly one vector shape: the nested rect, read once.
    const perSlide = report.photoContent || [];
    assert.ok(!perSlide.some((p) => p.slide === 2 && p.why && p.why['bad-path']), 'the nested SVG itself is drawable');
  });

  test('a KaTeX square root keeps its bar inside the root, as the browser clips it', () => {
    // KaTeX draws the bar 400em wide and crops it with the SVG viewport and an overflow:hidden
    // span; the writer once ignored both and ran the bar to the edge of the page.
    const dir = tmpDir();
    const src = path.join(dir, 'root.md');
    fs.writeFileSync(src, '---\npalette: cuoio\nmath: katex\n---\n\n## Root\n\n$$\\sqrt{x^2+1}$$\n');
    // Dark pixels in the right quarter of the page, where the formula does not reach.
    const inkRight = (pdf) => {
      const base = pdf.replace(/\.pdf$/, '-g');
      execFileSync('pdftoppm', ['-gray', '-r', '48', '-f', '1', '-l', '1', pdf, base]);
      const file = fs.readdirSync(dir).map((f) => path.join(dir, f)).find((f) => f.startsWith(base) && f.endsWith('.pgm'));
      const buf = fs.readFileSync(file);
      const [, w, h] = buf.toString('latin1', 0, 20).match(/P5\s+(\d+)\s+(\d+)\s+255\s/).map(Number);
      const px = buf.subarray(buf.length - w * h);
      let n = 0;
      for (let y = Math.round(h * 0.2); y < Math.round(h * 0.9); y++) for (let x = Math.round(w * 0.75); x < w; x++) if (px[y * w + x] < 200) n++;
      return n;
    };
    const mine = path.join(dir, 'writer.pdf'), chrome = path.join(dir, 'chrome.pdf');
    for (const [out, extra] of [[mine, []], [chrome, ['--chrome-pdf']]]) {
      const r = runNodeSync(EMULATOR, [src, out, '--quiet', ...extra], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH });
      assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    }
    assert.ok(inkRight(mine) <= inkRight(chrome) + 5, `no bar runs to the page edge (${inkRight(mine)} dark px vs Chrome's ${inkRight(chrome)})`);
  });

  test('a Mermaid flowchart keeps its edges and arrowheads', () => {
    const dir = tmpDir();
    const src = path.join(dir, 'flow.md');
    fs.writeFileSync(src, '---\npalette: indaco\n---\n\n## Flow\n\n```mermaid\nflowchart LR\n  A[Start] --> B[Middle] --> C[End]\n```\n');
    // Ink on the page, 0-255 gray below 160: the edges and arrowheads are most of a small
    // diagram's dark pixels beyond its labels. Mermaid's `stroke-dasharray: 0` once went into
    // the PDF as `[0] 0 d`, which poppler draws as nothing, and every edge vanished.
    const ink = (pdf) => {
      const base = pdf.replace(/\.pdf$/, '-g');
      execFileSync('pdftoppm', ['-gray', '-r', '48', '-f', '1', '-l', '1', pdf, base]);
      const file = fs.readdirSync(dir).map((f) => path.join(dir, f)).find((f) => f.startsWith(base) && f.endsWith('.pgm'));
      const buf = fs.readFileSync(file);
      const [, w, h] = buf.toString('latin1', 0, 20).match(/P5\s+(\d+)\s+(\d+)\s+255\s/).map(Number);
      return buf.subarray(buf.length - w * h).filter((v) => v < 160).length;
    };
    const mine = path.join(dir, 'writer.pdf'), chrome = path.join(dir, 'chrome.pdf');
    for (const [out, extra] of [[mine, []], [chrome, ['--chrome-pdf']]]) {
      const r = runNodeSync(EMULATOR, [src, out, '--quiet', ...extra], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH });
      assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    }
    const a = ink(mine), b = ink(chrome);
    assert.ok(a >= b * 0.9, `the writer's page carries the diagram's ink (${a} dark px vs Chrome's ${b})`);
  });

  test('when the writer fails mid-compose, the Chrome fallback prints the slides whole, not hidden', () => {
    const dir = tmpDir();
    const out = path.join(dir, 'fallback.pdf');
    // FEYBON_PDF_TEST_FAIL=after-hide throws with every drawn word and shape hidden — the state
    // a watchdog timeout left behind, which printed a blank deck (the checker's repro).
    const r = runNodeSync(EMULATOR, [writeFinishFixture(dir), out], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_PDF_TEST_FAIL: 'after-hide' }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    assert.match(r.stderr, /PDF writer failed[^\n]*printing with Chrome instead/, 'the fallback is announced');
    assert.match(execFileSync('pdftotext', [out, '-'], { encoding: 'utf8' }), /Body text stays vector/, 'the fallback PDF still carries the text');
    assert.equal(pdfImageRows(out).filter((row) => /\bimage\s+1280\s+720\s/.test(row)).length, 0, 'and it is Chrome\'s print, with no slide photo');
  });

  test('text something paints over stays hidden: not drawn on top, not in the text layer', () => {
    const dir = tmpDir();
    const src = path.join(dir, 'covered.md');
    // A redaction bar over the title band. Chrome's printer hides the title; a writer that drew
    // every word on top of the photo would show it — and let a reader copy it out.
    fs.writeFileSync(src, '---\nhtml: true\npalette: indaco\n---\n\n# Classified title\n\n<div style="position:absolute;top:0;left:0;width:100%;height:150px;background:#c0392b;z-index:9"></div>\n');
    const out = path.join(dir, 'covered.pdf');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    assert.doesNotMatch(execFileSync('pdftotext', [out, '-'], { encoding: 'utf8' }), /Classified/, 'covered text must not reach the text layer');
  });

  test('a spotlight restraint fades softly in the PDF (the hard-arc bug this writer began from)', () => {
    const dir = tmpDir();
    const src = path.join(dir, 'spot.md');
    fs.writeFileSync(src, '---\npalette: cuoio\nfinish: nimbus full spot-tr\n---\n\n## A spotlight slide\n\nText.\n');
    // The largest step between neighboring pixels below the heading, right of center, where
    // the spotlight's edge crosses: a soft fade moves a level or two, a drawn arc jumps.
    const maxStep = (pdf) => {
      const base = pdf.replace(/\.pdf$/, '-g');
      execFileSync('pdftoppm', ['-gray', '-r', '48', '-f', '1', '-l', '1', pdf, base]);
      const file = fs.readdirSync(dir).map((f) => path.join(dir, f)).find((f) => f.startsWith(base) && f.endsWith('.pgm'));
      const buf = fs.readFileSync(file);
      const [, w, h] = buf.toString('latin1', 0, 20).match(/P5\s+(\d+)\s+(\d+)\s+255\s/).map(Number);
      const d = buf.subarray(buf.length - w * h);
      let max = 0;
      for (let y = Math.floor(h * 0.3); y < Math.floor(h * 0.6); y++) for (let x = Math.floor(w * 0.6); x < w - 2; x++) max = Math.max(max, Math.abs(d[y * w + x + 1] - d[y * w + x]));
      return max;
    };
    // A control the writer draws itself: a black box across the measured band, a hard vector edge on every platform.
    const edgeSrc = path.join(dir, 'edge.md');
    fs.writeFileSync(edgeSrc, '---\nhtml: true\npalette: cuoio\n---\n\n## A hard edge\n\nText.\n\n<div style="position:absolute;left:68%;top:38%;width:22%;height:14%;background:#000"></div>\n');
    const mine = path.join(dir, 'writer.pdf'), chrome = path.join(dir, 'chrome.pdf'), edge = path.join(dir, 'edge.pdf');
    for (const [from, out, extra] of [[src, mine, []], [src, chrome, ['--chrome-pdf']], [edgeSrc, edge, []]]) {
      const r = runNodeSync(EMULATOR, [from, out, '--quiet', ...extra], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH });
      assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    }
    // Measured 2026-09-27: 1 for the writer (the export face's feathered spotlight), 63 for
    // Chrome's printer (the print face's hard ellipse). The Chrome render is the control that
    // proves this measure can see an arc at all. 2026-11-28, Linux: 1 and 173 (poppler 24.02),
    // 1 and 208 (mupdf 1.23).
    //
    // That control holds only where Chrome's PDF has an arc to see. On Linux, Chrome prints the
    // masked radials as vector shadings (14 ShadingType dictionaries, no image XObjects, 31 KB),
    // and their hard edge is the arc. On macOS (macos-26, 2026-11-28) its PDF has 2 ShadingType
    // dictionaries and 12 image XObjects (350 KB), and neither poppler nor mupdf finds an edge in
    // it for this measure to read. So on every platform the measure is first proven against the
    // edge control, a hard edge the writer draws itself (247 on Linux); the writer's assertion
    // below runs everywhere.
    // disabled: tried the control on macos-26 (harness on #3612): both poppler 26.11 and mupdf 1.28
    // read Chrome's step as 4, and origin/main fails the same way; evidence
    // https://github.com/Laticent/feybon/actions/runs/46141278118 and
    // https://github.com/Laticent/feybon/actions/runs/46137655665; re-enable when Chrome on macOS prints
    // the hard ellipse as vector shading again (the step reads > 20 there).
    if (process.platform === 'linux') assert.ok(maxStep(chrome) > 20, 'control: Chrome\'s print face draws the hard arc');
    assert.ok(maxStep(edge) > 20, `control: the measure sees a hard edge the writer draws, largest step ${maxStep(edge)}`);
    assert.ok(maxStep(mine) <= 6, `the writer's spotlight fades softly, largest step ${maxStep(mine)}`);
  });

  test('an image is embedded at its own bytes unless something paints over it — on any slide', () => {
    const dir = tmpDir();
    // A 4x4 opaque blue PNG, well formed (every CRC and the zlib checksum right), so the export's metadata cleaner keeps it.
    fs.writeFileSync(path.join(dir, 'blue.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGNgYPiPhIjiAACOsw/xs6MvMwAAAABJRU5ErkJggg==', 'base64'));
    const src = path.join(dir, 'images.md');
    fs.writeFileSync(src, [
      '---', 'html: true', 'pagination: false', '---', '',
      '## Plain image', '',
      '<img src="blue.png" style="width:200px;height:200px">', '',
      '---', '',
      // The second slide is the case that matters: the CLI stacks slides vertically, and a
      // paint-over check that samples an off-screen point would wave this image through.
      '## Covered image', '',
      '<div style="position:relative;width:200px;height:200px"><img src="blue.png" style="width:200px;height:200px"><div style="position:absolute;inset:0;background:rgba(255,0,0,0.5)"></div></div>', '',
    ].join('\n'));
    const out = path.join(dir, 'images.pdf');
    const report = path.join(dir, 'report.json');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_PDF_REPORT: report }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const rep = JSON.parse(fs.readFileSync(report, 'utf8'));
    assert.equal(rep.images, 1, 'the uncovered image is embedded natively');
    assert.equal(rep.refusedImages.covered, 1, 'the covered image stays in the photo, under its scrim');
    // The native one is the 4x4 original; the covered slide's photo is taken at 2x.
    const rows = pdfImageRows(out);
    assert.ok(rows.some((row) => /\bimage\s+4\s+4\b/.test(row)), `the original 4x4 PNG is embedded:\n${rows.join('\n')}`);
    assert.ok(rows.some((row) => /^\s*2\s.*\bimage\s+2560\s+1440\b/.test(row)), `slide 2's photo is 2x:\n${rows.join('\n')}`);
  });

  test('a damaged PNG a browser still draws stays in the photo, never embedded unchecked', () => {
    const dir = tmpDir();
    // A 4x4 PNG with a wrong IDAT CRC, a wrong zlib checksum and a cut IEND. Chromium draws it; lastra's cleaner
    // refuses it, so the PDF keeps its pixels in the slide's photo instead of shipping bytes nobody checked.
    fs.writeFileSync(path.join(dir, 'damaged.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGNgYPiPhEAcTAEAAHEgD/GQJqEAAAAASUVORK5CYII=', 'base64'));
    const src = path.join(dir, 'damaged.md');
    fs.writeFileSync(src, ['---', 'html: true', 'pagination: false', '---', '', '## Damaged image', '', '<img src="damaged.png" style="width:200px;height:200px">', ''].join('\n'));
    const out = path.join(dir, 'damaged.pdf');
    const report = path.join(dir, 'report.json');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_PDF_REPORT: report }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const rep = JSON.parse(fs.readFileSync(report, 'utf8'));
    assert.equal(rep.images, 0, 'the damaged PNG is not embedded');
    assert.equal(rep.refusedImages.uncleanable, 1, 'it is refused as uncleanable, once');
    assert.ok(!pdfImageRows(out).some((row) => /\bimage\s+4\s+4\b/.test(row)), 'no 4x4 image stream reaches the PDF');
  });

  test('a small JPEG stored rotated (EXIF Orientation 6) is embedded and drawn through its turn, not left in the photo', () => {
    const dir = tmpDir();
    // The same sample twice: once as shipped (Orientation 6), once with its Exif segment removed.
    // Both are embedded at their own bytes, and the rotated one is drawn through its turn (the eight-orientation test
    // below checks the turn on the rasterized page). One image
    // per slide, so neither can be refused for sharing a line with the other.
    const rotated = fs.readFileSync(path.join(ROOT, 'lib/samples/photo-tall-rotated.jpg'));
    fs.writeFileSync(path.join(dir, 'rotated.jpg'), rotated);
    const sof = rotated.indexOf(Buffer.from([0xff, 0xc0]));
    const app1 = rotated.indexOf(Buffer.from([0xff, 0xe1]));
    assert.ok(app1 > 0 && app1 < sof, 'fixture: the sample has an Exif segment ahead of its frame header');
    const app1End = app1 + 2 + rotated.readUInt16BE(app1 + 2);
    fs.writeFileSync(path.join(dir, 'plain.jpg'), Buffer.concat([rotated.subarray(0, app1), rotated.subarray(app1End)]));
    const src = path.join(dir, 'rotated.md');
    fs.writeFileSync(src, [
      '---', 'html: true', 'pagination: false', '---', '',
      '## Rotated', '',
      '<img src="rotated.jpg" style="width:200px;height:300px">', '',
      '---', '',
      '## Plain', '',
      '<img src="plain.jpg" style="width:200px;height:300px">', '',
    ].join('\n'));
    const out = path.join(dir, 'rotated.pdf');
    const report = path.join(dir, 'report.json');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_PDF_REPORT: report }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const rep = JSON.parse(fs.readFileSync(report, 'utf8'));
    assert.equal(rep.turnedImages, 1, `the rotated copy is drawn through its turn: ${JSON.stringify(rep)}`);
    assert.equal(rep.images, 2, `both copies are embedded at their own bytes, none in the photo: ${JSON.stringify(rep)}`);
    assert.equal(rep.refusedImages.rotated, undefined);
  });

  test('a JPEG whose Exif sits after its frame header is drawn through its turn; a PNG turned by eXIf stays in the photo', () => {
    // Every engine turns the JPEG, so the writer draws it through its turn (write-pdf.mjs `turnMatrix`). Chromium and
    // Firefox turn the PNG but WebKit does not (docs/src/lib/lastra/read.test.ts), and the Studio exports in WebKit too,
    // so the PNG stays in the photo, which is what the browser painted (compose.mjs `drawableTurned`).
    const dir = tmpDir();
    const zlib = require('node:zlib');
    const chunk = (type, data) => {
      const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
      const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
      const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body));
      return Buffer.concat([len, body, crc]);
    };
    const W = 60; const H = 40;
    const rows = Buffer.alloc((W * 3 + 1) * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) rows.set([x * 4, y * 6, 120], y * (W * 3 + 1) + 1 + x * 3);
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
    const tiff6 = Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]);
    const png = (extra) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk('IHDR', ihdr), ...extra, chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
    fs.writeFileSync(path.join(dir, 'turned.png'), png([chunk('eXIf', tiff6)]));
    fs.writeFileSync(path.join(dir, 'plain.png'), png([]));
    // The shipped rotated sample with its Exif segment moved from ahead of the frame header to just after it.
    const sample = fs.readFileSync(path.join(ROOT, 'lib/samples/photo-tall-rotated.jpg'));
    const app1 = sample.indexOf(Buffer.from([0xff, 0xe1]));
    const app1End = app1 + 2 + sample.readUInt16BE(app1 + 2);
    const noExif = Buffer.concat([sample.subarray(0, app1), sample.subarray(app1End)]);
    const sof = noExif.indexOf(Buffer.from([0xff, 0xc0]));
    const sofEnd = sof + 2 + noExif.readUInt16BE(sof + 2);
    fs.writeFileSync(path.join(dir, 'late-exif.jpg'), Buffer.concat([noExif.subarray(0, sofEnd), sample.subarray(app1, app1End), noExif.subarray(sofEnd)]));
    const src = path.join(dir, 'turned.md');
    fs.writeFileSync(src, [
      '---', 'html: true', 'pagination: false', '---', '',
      '## Turned PNG', '', '<img src="turned.png" style="width:200px;height:300px">', '', '---', '',
      '## Late Exif', '', '<img src="late-exif.jpg" style="width:200px;height:300px">', '', '---', '',
      '## Plain PNG', '', '<img src="plain.png" style="width:300px;height:200px">', '',
    ].join('\n'));
    const out = path.join(dir, 'turned.pdf');
    const report = path.join(dir, 'report.json');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_PDF_REPORT: report }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const rep = JSON.parse(fs.readFileSync(report, 'utf8'));
    assert.equal(rep.turnedImages, 1, `the late-Exif JPEG is drawn through its turn: ${JSON.stringify(rep)}`);
    assert.equal(rep.refusedImages.rotated, 1, `the eXIf PNG stays in the photo: WebKit does not turn it: ${JSON.stringify(rep)}`);
    assert.equal(rep.images, 2, `the late-Exif JPEG and the plain PNG are embedded at their own bytes: ${JSON.stringify(rep)}`);
  });

  test('a JPEG in each of the eight EXIF orientations lands upright and unmirrored in the PDF, drawn from its own bytes', () => {
    // Each JPEG stores its pixels turned the inverse of its EXIF orientation, so all eight SHOW the same picture: red top
    // left, green top right, blue bottom left, yellow bottom right. The PDF is rasterized and each color's center found.
    const dir = tmpDir();
    const { createJpegEncoder } = require('@laticent/lastra');
    const COLORS = { red: [230, 30, 30], green: [30, 200, 30], blue: [30, 30, 230], yellow: [230, 230, 30] };
    const shown = (dx, dy) => (dy < 0.5 ? (dx < 0.5 ? COLORS.red : COLORS.green) : dx < 0.5 ? COLORS.blue : COLORS.yellow);
    // Where a stored pixel (sx, sy in 0..1, y down) shows, for each EXIF orientation.
    const SHOW = {
      1: (x, y) => [x, y], 2: (x, y) => [1 - x, y], 3: (x, y) => [1 - x, 1 - y], 4: (x, y) => [x, 1 - y],
      5: (x, y) => [y, x], 6: (x, y) => [1 - y, x], 7: (x, y) => [1 - y, 1 - x], 8: (x, y) => [y, 1 - x],
    };
    // An Exif APP1 segment holding one IFD0 entry, Orientation (0x0112) = o, big-endian.
    const exif = (o) => {
      const tiff = Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, o, 0, 0, 0, 0, 0, 0]);
      const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
      const len = Buffer.alloc(2); len.writeUInt16BE(body.length + 2);
      return Buffer.concat([Buffer.from([0xff, 0xe1]), len, body]);
    };
    const DW = 160; const DH = 96; // the shown size: big even blocks, so JPEG's ringing stays at the edges
    const slides = [];
    for (let o = 1; o <= 8; o++) {
      const [W, H] = o >= 5 ? [DH, DW] : [DW, DH];
      const px = new Uint8ClampedArray(W * H * 4);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set([...shown(...SHOW[o]((x + 0.5) / W, (y + 0.5) / H)), 255], (y * W + x) * 4);
      const enc = createJpegEncoder({ width: W, height: H, quality: 95 });
      enc.addRows(px, H);
      const jpeg = Buffer.from(enc.finish());
      // The Exif block goes right after the start-of-image marker, where a camera writes it.
      fs.writeFileSync(path.join(dir, `t${o}.jpg`), o === 1 ? jpeg : Buffer.concat([jpeg.subarray(0, 2), exif(o), jpeg.subarray(2)]));
      slides.push(`## O${o}`, '', `<img src="t${o}.jpg" style="width:500px;height:300px">`);
      if (o < 8) slides.push('', '---', '');
    }
    const src = path.join(dir, 'turns.md');
    fs.writeFileSync(src, ['---', 'html: true', 'pagination: false', '---', '', ...slides].join('\n'));
    const out = path.join(dir, 'turns.pdf');
    const report = path.join(dir, 'report.json');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_PDF_REPORT: report }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const rep = JSON.parse(fs.readFileSync(report, 'utf8'));
    assert.equal(rep.images, 8, `every picture is embedded at its own bytes: ${JSON.stringify(rep)}`);
    assert.equal(rep.turnedImages, 7, `seven are drawn through a turn: ${JSON.stringify(rep)}`);
    // The same deck printed by Chrome itself (`--chrome-pdf`) is what the browser paints: both must pass the same check,
    // so the writer's turn is held to Chromium's, not only to the EXIF table.
    const chromeOut = path.join(dir, 'turns-chrome.pdf');
    const rc = runNodeSync(EMULATOR, [src, chromeOut, '--quiet', '--chrome-pdf'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH });
    assert.equal(rc.status, 0, `emulator --chrome-pdf failed: ${rc.stderr}`);
    for (const [pdf, prefix, who] of [[out, 'p', 'the writer'], [chromeOut, 'c', 'Chrome']]) {
    execFileSync('pdftoppm', ['-r', '36', pdf, path.join(dir, prefix)]);
    const pages = fs.readdirSync(dir).filter((f) => new RegExp(`^${prefix}-\\d+\\.ppm$`).test(f)).sort();
    assert.equal(pages.length, 8, `${who}: eight pages`);
    pages.forEach((f, i) => {
      // A binary PPM: "P6", width, height, max value, then RGB triplets.
      const buf = fs.readFileSync(path.join(dir, f));
      const head = buf.toString('latin1', 0, 64).match(/^P6\s+(\d+)\s+(\d+)\s+(\d+)\s/);
      const [w, h] = [Number(head[1]), Number(head[2])];
      const px = buf.subarray(head[0].length);
      const sums = Object.fromEntries(Object.keys(COLORS).map((k) => [k, { x: 0, y: 0, n: 0 }]));
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const at = (y * w + x) * 3;
        for (const [k, c] of Object.entries(COLORS)) {
          if (Math.abs(px[at] - c[0]) + Math.abs(px[at + 1] - c[1]) + Math.abs(px[at + 2] - c[2]) < 60) { sums[k].x += x; sums[k].y += y; sums[k].n++; }
        }
      }
      const c = Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, v.n ? { x: v.x / v.n, y: v.y / v.n, n: v.n } : null]));
      for (const k of Object.keys(COLORS)) assert.ok(c[k]?.n > 20, `${who}, orientation ${i + 1}: ${k} is on the page (${JSON.stringify(c)})`);
      const where = JSON.stringify(c);
      assert.ok(c.red.x < c.green.x && c.blue.x < c.yellow.x, `${who}, orientation ${i + 1}: left is left, not mirrored: ${where}`);
      assert.ok(c.red.y < c.blue.y && c.green.y < c.yellow.y, `${who}, orientation ${i + 1}: top is top, not flipped: ${where}`);
      // A quarter turn drawn into the wrong box would squash the picture: the four quadrants stay the same size.
      const ns = Object.values(c).map((v) => v.n);
      assert.ok(Math.max(...ns) / Math.min(...ns) < 1.3, `${who}, orientation ${i + 1}: the quadrants are even: ${where}`);
    });
    }
  });

  test('a turned picture the PDF cannot draw safely stays in the photo: a large one under the policy, a background, orientation none, an Exif after XMP', () => {
    // compose.mjs `drawableTurned`. Under `images: optimized` the policy never re-encodes a turned picture, so a phone
    // photo larger than the policy's size would go in at full size; it stays in the photo, which is capped, unless the
    // deck asks for originals. A CSS background's box and an `image-orientation: none` are not trusted to match the turn.
    const dir = tmpDir();
    const { createJpegEncoder } = require('@laticent/lastra');
    // Seeded noise (a fixed linear congruential generator), so the file is large and the same on every run.
    let seed = 12345;
    const rand = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed >>> 24; };
    const W = 900; const H = 600;
    const px = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < px.length; i += 4) px.set([rand(), rand(), rand(), 255], i);
    const enc = createJpegEncoder({ width: W, height: H, quality: 95 });
    enc.addRows(px, H);
    const big = Buffer.from(enc.finish());
    const tiff6 = Buffer.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0]);
    const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff6]);
    const len = Buffer.alloc(2); len.writeUInt16BE(body.length + 2);
    const turnedBig = Buffer.concat([big.subarray(0, 2), Buffer.from([0xff, 0xe1]), len, body, big.subarray(2)]);
    assert.ok(turnedBig.length > 150 * 1024 && turnedBig.length / (W * H) > 0.5, `fixture: a file the policy would re-encode were it upright (${turnedBig.length} bytes)`);
    fs.writeFileSync(path.join(dir, 'big.jpg'), turnedBig);
    fs.copyFileSync(path.join(ROOT, 'lib/samples/photo-tall-rotated.jpg'), path.join(dir, 'small.jpg'));
    // The same small photo with an XMP APP1 ahead of its Exif block: Chromium and WebKit turn it, Firefox does not.
    const small = fs.readFileSync(path.join(dir, 'small.jpg'));
    const xmpBody = Buffer.from('http://ns.adobe.com/xap/1.0/\0<x/>', 'latin1');
    const xmpLen = Buffer.alloc(2); xmpLen.writeUInt16BE(xmpBody.length + 2);
    fs.writeFileSync(path.join(dir, 'xmp-first.jpg'), Buffer.concat([small.subarray(0, 2), Buffer.from([0xff, 0xe1]), xmpLen, xmpBody, small.subarray(2)]));
    const render = (name, front, slides) => {
      const src = path.join(dir, `${name}.md`);
      fs.writeFileSync(src, ['---', 'html: true', 'pagination: false', ...front, '---', '', ...slides].join('\n'));
      const report = path.join(dir, `${name}.json`);
      const r = runNodeSync(EMULATOR, [src, path.join(dir, `${name}.pdf`), '--quiet'], {
        cwd: ROOT, encoding: 'utf8', env: { ...process.env, FEYBON_PDF_REPORT: report }, ...WATCH,
      });
      assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
      return JSON.parse(fs.readFileSync(report, 'utf8'));
    };
    const bigSlide = ['## Big', '', '<img src="big.jpg" style="width:200px;height:300px">'];
    const optimized = render('optimized', [], bigSlide);
    assert.equal(optimized.refusedImages.rotated, 1, `a large turned photo stays in the capped photo: ${JSON.stringify(optimized)}`);
    assert.equal(optimized.turnedImages, undefined);
    const original = render('original', ['images: original'], bigSlide);
    assert.equal(original.turnedImages, 1, `asked for originals, it is drawn from its own bytes: ${JSON.stringify(original)}`);
    const others = render('others', [], [
      '## Background', '', '<div style="width:300px;height:200px;background:url(small.jpg) center/cover no-repeat"></div>', '', '---', '',
      '## None', '', '<img src="small.jpg" style="width:300px;height:200px;image-orientation:none">', '', '---', '',
      '## XMP first', '', '<img src="xmp-first.jpg" style="width:200px;height:300px">',
    ]);
    assert.equal(others.refusedImages.rotated, 3, `a background, an orientation-none picture and an Exif after an XMP block stay in the photo: ${JSON.stringify(others)}`);
    assert.equal(others.turnedImages, undefined);
  });

  test('--chrome-pdf prints with Chrome: the finish stays vector drawing, nothing is photographed', () => {
    const dir = tmpDir();
    const out = path.join(dir, 'deck.pdf');
    const r = runNodeSync(EMULATOR, [writeFinishFixture(dir), out, '--quiet', '--chrome-pdf'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    // Chrome rasterizes the blurred `clear` layer on its own (#2400); what it never does is
    // lay a whole-slide photo under the page, which is the shared writer's signature.
    const photos = pdfImageRows(out).filter((row) => /\bimage\s+1280\s+720\s/.test(row));
    assert.equal(photos.length, 0, `Chrome's printer lays no slide photo under the page:\n${photos.join('\n')}`);
    const text = execFileSync('pdftotext', [out, '-'], { encoding: 'utf8' });
    assert.match(text, /Body text stays vector/);
  });

  test('--raster prints one full-page JPEG per slide; notes + --embed-source still apply', async () => {
    const dir = tmpDir();
    const src = writeSvgFixture(dir);
    const out = path.join(dir, 'deck.pdf');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet', '--raster', '--embed-source'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);

    // One JPEG per page at the 2× raster size, and no fonts (no vector text).
    const rows = pdfImageRows(out);
    assert.equal(rows.length, 2, `expected exactly 1 image per page (2 pages), got:\n${rows.join('\n')}`);
    for (const row of rows) {
      assert.match(row, /\bjpeg\b/, `page image should be JPEG-encoded: ${row}`);
      assert.match(row, /\b2560\s+1440\b/, `page image should be the 2× HD raster: ${row}`);
    }
    const fonts = execFileSync('pdffonts', [out], { encoding: 'utf8' }).split('\n').slice(2).filter((l) => l.trim());
    assert.equal(fonts.length, 0, 'raster PDF should embed no fonts');

    // The speaker note survives as a page-1 annotation on the assembled PDF
    // (pdf-lib writes object streams, so inspect structurally — not raw bytes).
    const { PDFDocument, PDFName } = require('pdf-lib');
    const doc = await PDFDocument.load(fs.readFileSync(out));
    assert.equal(doc.getPageCount(), 2, 'one PDF page per slide');
    const annots = doc.getPage(0).node.Annots();
    assert.ok(annots && annots.size() > 0, 'page 1 should carry the speaker-note annotation');
    const annot = doc.context.lookup(annots.get(0));
    const contents = annot.get(PDFName.of('Contents'));
    const noteText = contents.decodeText ? contents.decodeText() : contents.asString();
    assert.ok(noteText.includes(NOTE_MARKER), `annotation should carry the note, got: ${noteText}`);

    // --embed-source round-trips: extract the attachment and compare bytes. Read with pdf-lib, as the
    // Studio reads it (reopenable.test.js `pdfPayload`), not poppler's `pdfdetach`: a sandbox image
    // that leaves out that one binary made this test crash with ENOENT (PR #3491's render run).
    const extracted = embeddedFileText(doc, 'deck.md');
    assert.ok(extracted !== null, 'the PDF should carry a deck.md attachment');
    assert.ok(extracted.includes(SOURCE_MARKER), 'extracted attachment should be the deck source');
    assert.equal(extracted, fs.readFileSync(src, 'utf8'), 'attachment must be byte-identical to the source');
  });

  test('SVG swap is layout-neutral and robust: <img> box pinned, gradient scrims survive, malformed URLs skipped', () => {
    // Three checker-found failure modes pinned by one render:
    //  (a) an intrinsically-sized <img> must NOT re-lay-out at the twin's 2×
    //      natural size — pass 3 pins the element to its laid-out box;
    //  (b) a layered `linear-gradient(...), url(x.svg)` declaration must keep
    //      the gradient scrim — only the url() token is replaced;
    //  (c) one malformed background-image URL must not kill the export —
    //      URL resolution is guarded per token.
    const dir = tmpDir();
    fs.writeFileSync(
      path.join(dir, 'small-red.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60"><rect width="100" height="60" fill="#ff0000"/></svg>',
    );
    const src = path.join(dir, 'robust.md');
    fs.writeFileSync(src, [
      '---', 'html: true', 'pagination: false', '---', '',
      '<!-- @meta{layout=content} -->', '',
      '## Intrinsic pin', '',
      '![red](small-red.svg)', '',
      '---', '',
      '<!-- @meta{layout=content} -->', '',
      '## Scrim and bad URL', '',
      `<div style="width:200px;height:150px;background-image:linear-gradient(rgba(0,0,255,0.5),rgba(0,0,255,0.5)),url('small-red.svg')"></div>`, '',
      `<div style="width:10px;height:10px;background-image:url('http://[bad/x.svg')"></div>`, '',
    ].join('\n'));
    const out = path.join(dir, 'robust.pdf');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    // (c) the malformed URL must not abort the render.
    assert.equal(r.status, 0, `emulator failed (malformed URL should be skipped, not fatal): ${r.stderr}`);
    assert.ok(pdfImageRows(out).length >= 2, 'both SVG placements should have been swapped for raster twins');

    // Rasterize at 96 dpi → 1 raster px per CSS px on the 1280×720 page.
    execFileSync('pdftoppm', ['-r', '96', out, path.join(dir, 'page')]);
    const isRed  = (d, i) => d[i] > 215 && d[i + 1] < 40 && d[i + 2] < 40;
    const isBlend = (d, i) => Math.abs(d[i] - 128) < 45 && d[i + 1] < 40 && Math.abs(d[i + 2] - 128) < 45;
    const count = (ppm, pred) => {
      const { w, h, data } = readPPM(ppm);
      let n = 0;
      for (let p = 0; p < w * h; p++) if (pred(data, p * 3)) n++;
      return n;
    };
    // (a) the 100×60 image must cover ~6000 px, not ~24000 (the 2× twin's box).
    const red1 = count(path.join(dir, 'page-1.ppm'), isRed);
    assert.ok(red1 > 4000 && red1 < 12000, `intrinsically-sized <img> should keep its 100×60 box (~6000 red px), got ${red1}`);
    // (b) the scrim must still blend the red tile (→ ~purple, ~0 pure red).
    const red2 = count(path.join(dir, 'page-2.ppm'), isRed);
    const blend2 = count(path.join(dir, 'page-2.ppm'), isBlend);
    assert.ok(red2 < 1000, `gradient scrim should survive the swap (pure-red pixels ≈ 0), got ${red2}`);
    assert.ok(blend2 > 15000, `scrim-over-image blend should cover the 200×150 box, got ${blend2}`);
  });

  // `.html` used to fall through the format switch to 'pdf', so this exact command
  // wrote PDF BYTES into `deck.html` and put the real HTML in a second
  // `deck.html.html`. Both halves are asserted: the deliverable is HTML, and the
  // doubled-extension file does not exist.
  test('.html output is HTML, not a PDF wearing an .html name, and writes no deck.html.html', () => {
    const dir = tmpDir();
    const out = path.join(dir, 'deck.html');
    const r = run(out);
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    assert.ok(fs.existsSync(out), 'html should exist');

    const head = fs.readFileSync(out).subarray(0, 5).toString();
    assert.notEqual(head, '%PDF-', 'the .html file must not contain PDF bytes');
    assert.match(fs.readFileSync(out, 'utf8').slice(0, 200), /<!DOCTYPE html>/i, 'not an HTML document');

    assert.ok(!fs.existsSync(`${out}.html`), 'must not write a doubled-extension deck.html.html');
    assert.ok(!fs.existsSync(path.join(dir, 'deck.pdf')), 'must not write a PDF at all');
    assert.deepEqual(fs.readdirSync(dir).sort(), ['deck.html'], 'the .html render writes exactly one file');
  });

  // The .html path skips `page.pdf`, NOT the browser — auto-split runs over laid-out
  // DOM, and its result must reach the written file. Same fixture, both formats: the
  // HTML's rendered-section count has to equal the PDF's page count, or the .html
  // deliverable is a pre-split document masquerading as a finished render.
  // MUST use a deck that actually splits. The `run()` fixture is `size: hd`, and
  // AUTOSPLIT_APPLIES is false for the `wide` family — so on that deck the pre-split and
  // post-split documents are byte-identical and this test asserted 3 === 3, passing
  // happily against the very regression it is named for (red-team, this PR).
  // examples/auto-split.md is `size: portrait` and logs "1 slide(s) divided to fit",
  // taking 6 authored slides to 9 rendered pages — so the counts only agree if the
  // written .html is genuinely the post-split document.
  test('.html carries the post-split render — section count equals the PDF page count', () => {
    const dir = tmpDir();
    const html = path.join(dir, 'deck.html');
    const pdf = path.join(dir, 'out.pdf');
    const SPLIT_DECK = path.join(ROOT, 'examples', 'auto-split.md');
    const renderSplit = (out) =>
      runNodeSync(EMULATOR, [SPLIT_DECK, out, '--quiet'], {
        cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
      });
    assert.equal(renderSplit(html).status, 0, 'html render failed');
    assert.equal(renderSplit(pdf).status, 0, 'pdf render failed');

    // Count only TOP-LEVEL slide sections. A bare `data-feybon-slide` regex also matches
    // a `<section>` an author wrote inside their own markdown, which would inflate the
    // count and make this pass for the wrong reason.
    const doc = fs.readFileSync(html, 'utf8');
    const deck = doc.slice(doc.indexOf('<main id="deck"'), doc.indexOf('</main>'));
    const sections = (deck.match(/<section[^>]*\sdata-feybon-slide/g) || []).length;
    const pages = Number(
      execFileSync('pdfinfo', [pdf], { encoding: 'utf8' }).match(/^Pages:\s+(\d+)/m)[1],
    );
    assert.ok(pages > 6, `expected auto-split to add pages beyond the 6 authored slides, got ${pages}`);
    assert.equal(sections, pages, 'the .html render must page identically to the .pdf render');
  });

  // --strip-notes is the privacy strip: "scrubs them from EVERY baked copy". The .html
  // branch shipped `writeNotesSidecar(outFile, slideNotes)` where the PDF path passes
  // `materializedNotes` (all-null under the flag), so the same deck+flags STRIPPED as
  // .pdf and LEAKED the full note text as .html. Both arms are asserted, because the
  // bug is precisely that the two formats disagreed.
  test('--strip-notes scrubs the notes sidecar for .html exactly as it does for .pdf', () => {
    const dir = tmpDir();
    const deck = path.join(dir, 'deck.md');
    const SECRET = 'CONFIDENTIAL board compensation figure';
    fs.writeFileSync(deck, `${fs.readFileSync(FIXTURE, 'utf8')}\n\n<!-- @note{${SECRET}} -->\n`);
    const render = (out) =>
      runNodeSync(EMULATOR, [deck, out, '--notes', '--strip-notes', '--quiet'], {
        cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
      });

    for (const ext of ['html', 'pdf']) {
      const out = path.join(dir, `s.${ext}`);
      assert.equal(render(out).status, 0, `${ext} render failed`);
      const sidecar = path.join(dir, 's.notes.txt');
      assert.ok(fs.existsSync(sidecar), `expected a notes sidecar for .${ext}`);
      assert.ok(
        !fs.readFileSync(sidecar, 'utf8').includes(SECRET),
        `--strip-notes leaked the note text into the .${ext} run's sidecar`,
      );
      fs.unlinkSync(sidecar);
    }
  });

  test('renders one PNG per slide at the 2× raster size', () => {
    const dir = tmpDir();
    const out = path.join(dir, 'deck.png');
    const r = run(out);
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);

    for (const n of ['001', '002', '003']) {
      const f = path.join(dir, `deck.${n}.png`);
      assert.ok(fs.existsSync(f), `expected ${f}`);
      const { width, height } = readPngDimensions(f);
      assert.equal(width, 2560, 'HD slide should rasterize at 2× width');
      assert.equal(height, 1440, 'HD slide should rasterize at 2× height');
      assert.ok(fs.statSync(f).size > 5000, 'PNG should be non-trivial (catches blank screenshots)');
    }
  });

  test('renders a .zip image set — slides + thumbnails + manifest, defaults to lossless PNG', async () => {
    const dir = tmpDir();
    const out = path.join(dir, 'deck.zip');
    const r = run(out);
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    assert.ok(fs.existsSync(out), 'zip should exist');
    assert.equal(fs.readFileSync(out).subarray(0, 4).toString('hex'), '504b0304', 'not a zip');

    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
    const slides = names.filter((n) => /^deck\/slides\/deck-\d+\.png$/.test(n));
    const thumbs = names.filter((n) => /^deck\/thumbnails\/deck-\d+\.png$/.test(n));
    assert.equal(slides.length, 3, `expected 3 slide images, got ${slides.length}`);
    assert.equal(thumbs.length, 3, `expected 3 thumbnails, got ${thumbs.length}`);
    assert.ok(names.includes('deck/manifest.json'), 'manifest.json present');

    // The full raster is the 2× HD box; the thumbnail is a faithful shrink.
    const fullBuf = await zip.file(slides.sort()[0]).async('nodebuffer');
    assert.equal(fullBuf.readUInt32BE(16), 2560, 'full slide at 2× width');
    const thumbBuf = await zip.file(thumbs.sort()[0]).async('nodebuffer');
    assert.equal(thumbBuf.readUInt32BE(16), 480, 'thumbnail at the default 480px width');

    const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    assert.equal(manifest.kind, 'feybon-image-set');
    assert.equal(manifest.format, 'png');
    assert.equal(manifest.counts.slides, 3);
    assert.equal(manifest.counts.thumbnails, 3);
    // The manifest self-describes the RESOLVED scheme, not the raw `inherit` default — a
    // downstream tool can tell these are light images without opening the pixels.
    assert.equal(manifest.colorMode, 'light');
  });

  test('--image-mode dark with no dark companion renders light and the manifest says so (no lie)', async () => {
    // a11y-* palettes ship no `-dark` companion; the export falls back to the base (light) palette.
    const out = path.join(tmpDir(), 'deck.zip');
    const r = runNodeSync(EMULATOR, [FIXTURE, out, '--quiet', '--image-mode', 'dark', '-p', 'a11y-deuteranopia'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    assert.equal(manifest.colorMode, 'light', 'manifest must record the scheme actually rendered, not the requested dark');
  });

  test('image set honors --image-format jpeg, --image-size 1x, and --no-thumbnails', async () => {
    const dir = tmpDir();
    const out = path.join(dir, 'deck.zip');
    const r = runNodeSync(EMULATOR, [FIXTURE, out, '--quiet', '--image-format', 'jpeg', '--image-size', '1x', '--no-thumbnails'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);

    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
    assert.ok(names.some((n) => /slides\/deck-\d+\.jpeg$/.test(n)), 'jpeg slides');
    assert.ok(!names.some((n) => n.includes('thumbnails/')), '--no-thumbnails omits the folder');

    const jpeg = await zip.file(names.filter((n) => n.endsWith('.jpeg')).sort()[0]).async('nodebuffer');
    assert.equal(jpeg[0], 0xff, 'JPEG SOI byte 0');
    assert.equal(jpeg[1], 0xd8, 'JPEG SOI byte 1');
    const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    assert.equal(manifest.format, 'jpeg');
    assert.equal(manifest.pixel.scale, 1, '--image-size 1x rasters at 1×');
  });

  test('image set extracts standalone SVGs for BOTH keyed charts and Mermaid diagrams', async () => {
    const dir = tmpDir();
    const out = path.join(dir, 'deck.zip');
    const r = runNodeSync(EMULATOR, [CHART_DIAGRAM_FIXTURE, out, '--quiet'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);

    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
    const assets = names.filter((n) => /^deck\/assets\/deck-s\d+-c\d+\.svg$/.test(n)).sort();
    // One chart (slide 1) + one diagram (slide 2) → two standalone SVGs.
    assert.equal(assets.length, 2, `expected 2 SVG assets, got ${assets.join(', ')}`);
    assert.deepEqual(assets, ['deck/assets/deck-s01-c00.svg', 'deck/assets/deck-s02-c00.svg']);

    // Each is a real, self-contained SVG document (xmlns + embedded @font-face so it
    // opens with the right type outside the deck — the standalone contract).
    for (const a of assets) {
      const svg = await zip.file(a).async('string');
      assert.match(svg, /<svg[\s>]/, `${a} is not an <svg>`);
      assert.match(svg, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, `${a} missing xmlns`);
      assert.match(svg, /@font-face/, `${a} missing embedded fonts`);
    }

    const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    assert.equal(manifest.counts.assets, 2);
    assert.deepEqual(manifest.assets.map((x) => x.kind).sort(), ['chart', 'diagram']);
  });

  test('--no-svg omits the standalone SVG assets', async () => {
    const dir = tmpDir();
    const out = path.join(dir, 'deck.zip');
    const r = runNodeSync(EMULATOR, [CHART_DIAGRAM_FIXTURE, out, '--quiet', '--no-svg'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
    assert.ok(!names.some((n) => n.includes('/assets/')), '--no-svg should omit assets/');
    const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    assert.equal(manifest.counts.assets, 0);
  });

  test('--image-mode dark renders the dark palette; --svg-background bakes a canvas', async () => {
    const dir = tmpDir();
    const out = path.join(dir, 'deck.zip');
    const r = runNodeSync(EMULATOR, [CHART_DIAGRAM_FIXTURE, out, '--quiet', '--image-mode', 'dark', '--svg-background', 'dark'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    assert.equal(manifest.colorMode, 'dark');
    assert.equal(manifest.svgBackground, 'dark');
    // Every extracted SVG carries the full-bleed dark background rect.
    const svgNames = Object.keys(zip.files).filter((n) => /assets\/.+\.svg$/.test(n));
    assert.ok(svgNames.length >= 1, 'expected at least one SVG asset');
    for (const n of svgNames) {
      const svg = await zip.file(n).async('string');
      assert.match(svg, /<rect x="0" y="0" width="100%" height="100%" fill="#111317"\/>/, `${n} missing dark background`);
    }
  });

  test('SVG look renders the chart/diagram independent of the slides (color slides + print SVGs)', async () => {
    const JSZip = require('jszip');
    // The chart slide alone. Every assertion below reads the pie chart; the fixture's Mermaid
    // slide added a diagram render, plus a print re-bake, to each export: two of the three
    // Chromium launches a print export makes. The print look's diagram re-bake has its own
    // tests further down ("a dark-source deck exports a print-safe (B&W) Mermaid diagram").
    const chartOnly = path.join(tmpDir(), 'chart.md');
    const chartSlide = fs.readFileSync(CHART_DIAGRAM_FIXTURE, 'utf8').split(/\n---\n\n<!-- @meta\{layout=diagram\}/)[0];
    assert.match(chartSlide, /@meta\{layout=piechart\}/, 'the fixture still opens with its pie chart');
    assert.doesNotMatch(chartSlide, /```mermaid/, 'the chart-only deck carries no diagram');
    fs.writeFileSync(chartOnly, chartSlide);
    const chartSvg = async (svgBackground) => {
      const out = path.join(tmpDir(), 'deck.zip');
      const r = runNodeSync(EMULATOR, [chartOnly, out, '--quiet', '--image-mode', 'light', '--svg-background', svgBackground], {
        cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
      });
      assert.equal(r.status, 0, `emulator failed (${svgBackground}): ${r.stderr}`);
      const zip = await JSZip.loadAsync(fs.readFileSync(out));
      const name = Object.keys(zip.files).find((n) => /assets\/deck-s01-c00\.svg$/.test(n)); // the piechart
      const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
      return { svg: await zip.file(name).async('string'), manifest };
    };
    const printLook = await chartSvg('print');
    const inheritLook = await chartSvg('inherit');

    // Same deck, same slide mode (light) — but the print-look chart is RE-RENDERED B&W, so it
    // differs from the as-slides (inherit) chart. This is the whole point of the look.
    assert.notEqual(printLook.svg, inheritLook.svg, 'print look should re-render the chart, not just repaint its background');
    // Print charts reference the B&W texture patterns (an id from one of the kernel's texture
    // sets); the color as-slides chart does not. The bare `fey-` prefix is no test since the
    // rename (#4223): layout classes share it.
    const { TEXTURE_SET_PREFIXES } = require('../../../lib/core/accessibility-textures.js');
    const textureId = new RegExp(`(?:${TEXTURE_SET_PREFIXES.join('|')})-\\d`);
    assert.match(printLook.svg, new RegExp(`#${textureId.source}`), 'print-look chart should carry the B&W texture refs');
    assert.doesNotMatch(inheritLook.svg, textureId, 'the as-slides (color) chart has no print textures');
    // Print bakes the white paper canvas; inherit bakes none.
    assert.match(printLook.svg, /<rect [^>]*fill="#ffffff"\/>/);
    assert.doesNotMatch(inheritLook.svg, /<rect [^>]*width="100%"[^>]*fill=/);
    assert.equal(printLook.manifest.colorMode, 'light');
    assert.equal(printLook.manifest.svgBackground, 'print');
  });

  test('--image-mode print stamps the B&W handout canvas', async () => {
    const dir = tmpDir();
    const out = path.join(dir, 'deck.zip');
    const r = runNodeSync(EMULATOR, [CHART_DIAGRAM_FIXTURE, out, '--quiet', '--image-mode', 'print'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    assert.equal(manifest.colorMode, 'print');
    // transparent background by default → no background rect baked
    const svgNames = Object.keys(zip.files).filter((n) => /assets\/.+\.svg$/.test(n));
    for (const n of svgNames) {
      assert.doesNotMatch(await zip.file(n).async('string'), /<rect [^>]*width="100%"[^>]*fill=/);
    }
  });

  test('a dark-source deck exports a print-safe (B&W) Mermaid diagram under --svg-background print', async () => {
    // The gap this closes: mmdc bakes diagram colors at render time, so a dark deck's diagram used to
    // export in its dark scheme (light text) even when the SVG look is print. The CLI now RE-BAKES the
    // diagram print-safe. Assert the standalone diagram carries dark ink, not the dark-scheme light text.
    const dir = tmpDir();
    const src = path.join(dir, 'darkdeck.md');
    fs.writeFileSync(src, '---\npalette: indaco\ncolor-mode: dark\n---\n\n# Dark deck\n\n```mermaid\nflowchart LR\n  A[Start] --> B{Go}\n  B -->|yes| C[Ship]\n```\n');
    const out = path.join(dir, 'deck.zip');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet', '--image-mode', 'dark', '--svg-background', 'print'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    // Select the DIAGRAM asset by manifest kind (not the first svg), so a future chart asset
    // can't be picked by accident.
    const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    const diagram = manifest.assets.find((a) => a.kind === 'diagram');
    assert.ok(diagram, 'a standalone Mermaid diagram asset was exported');
    const svg = await zip.file(`deck/${diagram.file}`).async('string');
    // Print re-bake proof. `saturatedRe` is the real discriminator: the deck's saturated category
    // color (indaco's node blue) is prominent in the dark bake and GONE after a print re-bake, so its
    // absence proves grayscale conversion (not just "some dark ink"). `inkRe` is a non-vacuous sanity
    // check that print ink is present. Both regexes match the `fill="…"` attribute and `fill:…` style
    // forms (hex or rgb) so serialization tweaks don't make the test brittle. (A print diagram
    // legitimately keeps white NODE fills, so "no white" is not a valid signal.)
    const inkRe = /fill\s*[:=]\s*["']?\s*(?:rgb\(\s*26\s*,\s*26\s*,\s*26\s*\)|#1a1a1a|#000000|black)\b/i;
    const saturatedRe = /fill\s*[:=]\s*["']?\s*(?:rgb\(\s*0\s*,\s*99\s*,\s*152\s*\)|#006398)\b/i;
    assert.match(svg, inkRe, 'diagram carries print B&W ink (attribute or style form)');
    assert.doesNotMatch(svg, saturatedRe, 'the dark/color node color was converted to grayscale by the print re-bake');
  });

  test('multi-diagram dark deck → print: each plain diagram converts; an author-themed one is flagged not converted', async () => {
    // Exercises per-index alignment across MULTIPLE diagrams AND the honesty guard: a plain diagram
    // re-bakes to grayscale, while an author `%%{init}%%`-themed diagram keeps its colors and the CLI
    // warns rather than claiming a conversion it can't make.
    const dir = tmpDir();
    const src = path.join(dir, 'multi.md');
    fs.writeFileSync(src,
      '---\npalette: indaco\ncolor-mode: dark\n---\n\n' +
      '# One\n\n```mermaid\nflowchart LR\n  A[Alpha] --> B[Beta]\n```\n\n' +
      '---\n\n# Two\n\n```mermaid\nflowchart LR\n  C[Gamma] --> D[Delta]\n```\n\n' +
      "---\n\n# Three\n\n```mermaid\n%%{init: {'theme':'forest'}}%%\nflowchart LR\n  E[Epsilon] --> F[Zeta]\n```\n");
    const out = path.join(dir, 'deck.zip');
    const r = runNodeSync(EMULATOR, [src, out, '--image-mode', 'dark', '--svg-background', 'print'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    // The author-themed diagram is flagged, ungated by --quiet (it was NOT passed here anyway).
    assert.match(r.stderr + r.stdout, /kept their own colors .* override the print look/, 'CLI warns the themed diagram kept its own colors');
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    const diagrams = manifest.assets.filter((a) => a.kind === 'diagram').sort((a, b) => a.slide - b.slide);
    assert.equal(diagrams.length, 3, 'all three diagrams exported (per-index alignment held)');
    const saturatedRe = /fill\s*[:=]\s*["']?\s*(?:rgb\(\s*0\s*,\s*99\s*,\s*152\s*\)|#006398)\b/i;
    const forestRe = /#13540c|#6eaa49|#cde498|#cdffb2/i; // mermaid 'forest' greens
    // Slides 1 & 2: plain diagrams → grayscale (no indaco blue).
    for (const d of diagrams.slice(0, 2)) {
      assert.doesNotMatch(await zip.file(`deck/${d.file}`).async('string'), saturatedRe, `slide ${d.slide} diagram converted to grayscale`);
    }
    // Slide 3: author 'forest' theme survives (proves it was NOT falsely converted).
    assert.match(await zip.file(`deck/${diagrams[2].file}`).async('string'), forestRe, 'the author-themed diagram kept its own colors');
  });

  test('a dark-source deck re-renders its Mermaid diagram to the LIGHT look (dark ink on light)', async () => {
    // Light/dark cross-scheme parity: mmdc bakes diagram colors from the deck's palette, so a dark
    // deck's diagram is baked with WHITE text. Under `--svg-background light` the CLI re-renders the
    // diagram with the LIGHT palette's theme vars in an isolated light-scheme page, so it exports as
    // dark ink on light — matching a natively light-rendered diagram, not the dark bake.
    const dir = tmpDir();
    const src = path.join(dir, 'darkdeck.md');
    fs.writeFileSync(src, '---\npalette: indaco\ncolor-mode: dark\n---\n\n# Dark deck\n\n```mermaid\nflowchart LR\n  A[Start] --> B{Go}\n  B -->|yes| C[Ship]\n```\n');
    const out = path.join(dir, 'deck.zip');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet', '--image-mode', 'dark', '--svg-background', 'light'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    const diagram = manifest.assets.find((a) => a.kind === 'diagram');
    assert.ok(diagram, 'a standalone diagram was exported');
    const svg = await zip.file(`deck/${diagram.file}`).async('string');
    // The light re-render carries DARK ink text (the dark bake has none — it is white text on a dark
    // fill), proving the diagram was recolored to the light look rather than left in the slide scheme.
    const darkInkRe = /fill\s*[:=]\s*["']?\s*(?:rgb\(\s*26\s*,\s*26\s*,\s*26\s*\)|rgb\(\s*10\s*,\s*22\s*,\s*40\s*\)|#1a1a1a|#0a1628)\b/i;
    assert.match(svg, darkInkRe, 'the light-look diagram carries dark ink (recolored to light, not the dark bake)');
  });

  test('a `color-mode: dark` deck re-renders its diagram to light even WITHOUT --image-mode dark', async () => {
    // Regression guard: the re-render is keyed on the diagram's real BAKE scheme (the deck's
    // `color-mode:`), not the palette-derived scheme. Without `--image-mode dark` the palette is the
    // light `indaco`, so a palette-keyed guard reads 'light' == the look and would SKIP the re-render,
    // shipping the dark-baked diagram (white text) on a white canvas. It must still re-render to light.
    const dir = tmpDir();
    const src = path.join(dir, 'darkdeck.md');
    fs.writeFileSync(src, '---\npalette: indaco\ncolor-mode: dark\n---\n\n# Dark deck\n\n```mermaid\nflowchart LR\n  A[Start] --> B{Go}\n  B -->|yes| C[Ship]\n```\n');
    const out = path.join(dir, 'deck.zip');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet', '--svg-background', 'light'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    const diagram = manifest.assets.find((a) => a.kind === 'diagram');
    const svg = await zip.file(`deck/${diagram.file}`).async('string');
    // Dark ink present is itself the discriminator: the dark bake carries NO dark ink (its node text
    // is white on dark fills), so a dark-ink fill can only come from a genuine re-render to light —
    // proving the diagram was re-rendered, not left in the slide scheme. (A light diagram legitimately
    // keeps some white node/label BACKGROUND fills, so "no white" is not a valid signal.)
    const darkInkRe = /fill\s*[:=]\s*["']?\s*(?:rgb\(\s*26\s*,\s*26\s*,\s*26\s*\)|rgb\(\s*10\s*,\s*22\s*,\s*40\s*\)|#1a1a1a|#0a1628)\b/i;
    assert.match(svg, darkInkRe, 'the diagram was re-rendered to light despite the palette-derived scheme matching the look');
  });

  test('a light-source deck re-renders its Mermaid diagram to the DARK look', async () => {
    // The symmetric direction: a light deck's diagram is baked with dark ink; `--svg-background dark`
    // re-renders it with the dark palette's theme vars, so it exports as light text on a dark scheme.
    const dir = tmpDir();
    const src = path.join(dir, 'lightdeck.md');
    fs.writeFileSync(src, '---\npalette: indaco\n---\n\n# Light deck\n\n```mermaid\nflowchart LR\n  A[Start] --> B{Go}\n  B -->|yes| C[Ship]\n```\n');
    const out = path.join(dir, 'deck.zip');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet', '--svg-background', 'dark'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    const diagram = manifest.assets.find((a) => a.kind === 'diagram');
    const svg = await zip.file(`deck/${diagram.file}`).async('string');
    // The dark re-render carries WHITE node text (the light bake has dark ink) — proving the recolor.
    assert.match(svg, /fill\s*[:=]\s*["']?\s*(?:rgb\(\s*255\s*,\s*255\s*,\s*255\s*\)|#ffffff|#fff\b|white)\b/i, 'the dark-look diagram carries light text (recolored to dark)');
  });

  test('the standalone --print flag (not --image-mode) is authoritative for the manifest scheme', async () => {
    // `deck.md out.zip --print` stamps the print canvas (WANT_PRINT) but leaves --image-mode at
    // its 'inherit' default — the manifest must still record 'print' to match the ink-on-white
    // pixels, not the palette-derived light/dark.
    const dir = tmpDir();
    const out = path.join(dir, 'deck.zip');
    const r = runNodeSync(EMULATOR, [CHART_DIAGRAM_FIXTURE, out, '--quiet', '--print'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const manifest = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    assert.equal(manifest.colorMode, 'print', 'manifest must record print when --print rendered the print canvas');
  });

  test('image set writes a v2 manifest (metadata, dpi, orientation) + embeds DPI in the PNG bytes', async () => {
    const dir = tmpDir();
    const out = path.join(dir, 'deck.zip');
    const r = runNodeSync(EMULATOR, [CHART_DIAGRAM_FIXTURE, out, '--quiet'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const m = JSON.parse(await zip.file('deck/manifest.json').async('string'));

    assert.equal(m.version, 2);
    assert.ok(m.title && typeof m.title === 'string', 'has a deck title');
    assert.equal(m.palette, 'indaco');
    assert.equal(m.engine.name, 'feybon');
    assert.ok(m.engine.version, 'has an engine version');
    assert.match(m.createdAt, /^\d{4}-\d\d-\d\dT/, 'ISO createdAt');
    assert.equal(m.orientation, 'landscape');           // hd fixture
    assert.deepEqual(m.physical, { width: 13.333, height: 7.5, unit: 'in' });
    assert.equal(m.dpi, 192);                            // hd @2× → 192 dpi
    assert.deepEqual(m.thumbnail, { width: 480, height: 270 });
    // per-slide title + bytes; per-asset chartType + bytes
    assert.ok(m.slides[0].title, 'slide has a title');
    assert.ok(m.slides[0].bytes > 0 && m.slides[0].thumbnailBytes > 0, 'per-file bytes recorded');
    const chart = m.assets.find((a) => a.kind === 'chart');
    assert.equal(chart.chartType, 'piechart');
    assert.ok(chart.bytes > 0);

    // The full slide PNG carries a pHYs chunk at 192 dpi, and still decodes as a valid PNG.
    // (manifest paths are relative to the deck root folder; the zip prefixes them with the slug.)
    const png = await zip.file(`deck/${m.slides[0].image}`).async('nodebuffer');
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'valid PNG signature');
    assert.equal(png.subarray(12, 16).toString(), 'IHDR', 'IHDR intact');
    const pHYs = png.indexOf(Buffer.from('pHYs'));
    assert.ok(pHYs > 0, 'pHYs chunk present');
    const ppm = png.readUInt32BE(pHYs + 4);
    assert.equal(Math.round(ppm * 0.0254), 192, 'pHYs encodes 192 dpi');
    assert.equal(png[pHYs + 12], 1, 'pHYs unit = meter');
  });

  test('--image-format webp + --image-quality + --thumb-width produce the requested set', async () => {
    const dir = tmpDir();
    const out = path.join(dir, 'deck.zip');
    const r = runNodeSync(EMULATOR, [CHART_DIAGRAM_FIXTURE, out, '--quiet',
      '--image-format', 'webp', '--image-quality', '70', '--thumb-width', '640'], {
      cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH,
    });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(fs.readFileSync(out));
    const m = JSON.parse(await zip.file('deck/manifest.json').async('string'));
    // Format + quality land in the manifest and the file extensions.
    assert.equal(m.format, 'webp');
    assert.equal(m.mime, 'image/webp');
    assert.equal(m.quality, 70);
    assert.ok(m.slides[0].image.endsWith('.webp'), 'slides are .webp');
    // The bytes are a real WebP (RIFF....WEBP container).
    const img = await zip.file(`deck/${m.slides[0].image}`).async('nodebuffer');
    assert.equal(img.subarray(0, 4).toString('latin1'), 'RIFF', 'RIFF container');
    assert.equal(img.subarray(8, 12).toString('latin1'), 'WEBP', 'WEBP form');
    // --thumb-width 640 on a 1280px HD slide → a 0.5× thumb: 640×360, reflected in the manifest.
    assert.deepEqual(m.thumbnail, { width: 640, height: 360 });
    // …and the thumbnail is never bigger than the full raster.
    assert.ok(m.thumbnail.width <= m.pixel.width, 'thumb no wider than the full image');
  });

  // THE EXTENSION TABLE IS CLOSED. It used to end in a fallthrough to PDF, so an
  // extension nobody implemented still produced a PDF — written under the name the
  // caller asked for. `feybon deck.md out.webp` wrote PDF bytes into `out.webp`, and
  // nothing anywhere said so: exit 0, a file at the requested path, `file(1)` reading
  // "PDF document". Every assertion below is about the REFUSAL, and refusing has to be
  // cheap: the check runs before Chromium is launched, so each refusal returns in well
  // under a second.
  describe('an unsupported output extension is refused, never mislabeled', () => {
    test('.webp exits non-zero, names the supported set, and writes nothing', () => {
      const out = path.join(tmpDir(), 'deck.webp');
      const r = run(out);
      assert.notEqual(r.status, 0, 'should exit non-zero on an unsupported extension');
      assert.equal(fs.existsSync(out), false, 'no artifact may be written under a name we cannot honor');
      assert.match(r.stderr, /unsupported output extension '\.webp'/);
      // The supported set is named IN the message — a bare "unsupported" makes the
      // caller go read the source to find out what is supported.
      for (const ext of ['.pdf', '.pptx', '.odp', '.png', '.zip', '.html']) {
        assert.ok(r.stderr.includes(ext), `error should name ${ext} as supported`);
      }
    });

    test('.webp / .jpeg / .jpg point at the image-set route that does support them', () => {
      for (const [ext, fmt] of [['webp', 'webp'], ['jpeg', 'jpeg'], ['jpg', 'jpeg']]) {
        const out = path.join(tmpDir(), `deck.${ext}`);
        const r = run(out);
        assert.notEqual(r.status, 0, `.${ext} should be refused`);
        assert.match(r.stderr, new RegExp(`--image-format ${fmt}`),
          `.${ext} is a format the image set DOES encode — say how to ask for it`);
        // The suggestion has to RUN as printed: full paths, not basenames resolved
        // against whatever the caller's cwd happens to be.
        assert.ok(r.stderr.includes(`${out.slice(0, -(ext.length + 1))}.zip`),
          'the suggested command carries the output path the caller actually asked for');
        assert.ok(r.stderr.includes(FIXTURE), 'and the source path they actually gave');
      }
    });

    test('the extension is reported as TYPED, not as lowercased for the lookup', () => {
      const r = run(path.join(tmpDir(), 'deck.WEBP'));
      assert.notEqual(r.status, 0, 'should exit non-zero');
      assert.match(r.stderr, /unsupported output extension '\.WEBP'/);
      assert.match(r.stderr, /--image-format webp/, 'still routed to the image set');
    });

    test('a plain unknown extension is refused with no image-set advice', () => {
      const r = run(path.join(tmpDir(), 'deck.docx'));
      assert.notEqual(r.status, 0, 'should exit non-zero');
      assert.match(r.stderr, /unsupported output extension '\.docx'/);
      assert.ok(!/--image-format/.test(r.stderr), 'docx is not an image set — do not suggest one');
    });

    // NO extension is the sidecar idiom, not an unknown format, and it stays on the PDF
    // path. `tools/verify-player-input.mjs` and `tools/verify-narrated-player.mjs` render
    // `.scratch/out/<name> --player` and read `<name>.html`: the deliverable is the
    // sidecar and the PDF is a byproduct, so the output path carries no extension on
    // purpose. Nothing is mislabeled when nothing is labeled — and refusing it broke both
    // tools, which are the committed HARD RULE #23 evidence for the exported player.
    test('an output path with NO extension still renders (the sidecar idiom)', () => {
      const out = path.join(tmpDir(), 'sidecar-deck');
      const r = run(out);
      assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
      assert.equal(fs.readFileSync(out).subarray(0, 5).toString(), '%PDF-', 'extensionless output is the PDF');
      assert.ok(fs.existsSync(`${out}.html`), 'and the HTML sidecar the player verifiers read');
    });

    // The byproduct sidecar used to be `<out>.html`: an author's `deck.html` beside `deck.md`
    // was overwritten and then deleted by every .pdf/.pptx/.odp/.png export, and two exports
    // of one deck raced on it. It now carries a name only this run owns.
    test('an export never overwrites or deletes a sibling deck.html, and parallel exports both succeed', async () => {
      const dir = tmpDir();
      const md = path.join(dir, 'd.md');
      fs.copyFileSync(FIXTURE, md);
      const SENTINEL = 'author file, not ours';
      // Async, so the two parallel exports below really overlap; watched for a hang like every run here.
      const exportOnce = (out, extra = []) => runNode(EMULATOR, [md, out, '--quiet', ...extra], { cwd: ROOT, ...WATCH });
      for (const [name, extra] of [['d.pptx', ['--editable']], ['d.pdf', []], ['d.odp', ['--editable']]]) {
        fs.writeFileSync(path.join(dir, 'd.html'), SENTINEL);
        const r = await exportOnce(path.join(dir, name), extra);
        assert.equal(r.status, 0, `${name} failed: ${r.stderr}`);
        assert.equal(fs.readFileSync(path.join(dir, 'd.html'), 'utf8'), SENTINEL, `${name} export touched d.html`);
      }
      const both = await Promise.all([exportOnce(path.join(dir, 'a.pdf')), exportOnce(path.join(dir, 'b.pdf'))]);
      for (const r of both) assert.equal(r.status, 0, `parallel export failed: ${r.stderr}`);
      assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.html')), ['d.html'], 'no sidecar left behind');
    });

    test('a failed export leaves no unique-named sidecar behind', () => {
      const dir = tmpDir();
      const md = path.join(dir, 'f.md');
      fs.copyFileSync(FIXTURE, md);
      const r = runNodeSync(EMULATOR, [md, path.join(dir, 'f.pdf'), '--quiet'], {
        cwd: ROOT, encoding: 'utf8', ...WATCH,
        env: { ...process.env, CHROME_PATH: '/bin/false', PUPPETEER_EXECUTABLE_PATH: '/bin/false' },
      });
      assert.notEqual(r.status, 0, 'the export was meant to fail');
      assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.html')), [], 'a failed run left its sidecar');
    });

    // That the table is CLOSED but not EMPTY is proven by the render tests above rather
    // than here: .pdf, .pptx, .png, .zip and .html each render end-to-end in this file,
    // and every one of them now has to pass the dispatch to do it.
  });

  // Accessibility: the exported PDF shell must carry the deck's title + language, so a
  // screen reader announces both (was a tracked gap — untagged PDF, no /Lang, no title;
  // semantic-html-accessibility.md G1/G2). Chrome's print-to-PDF lifts them from the
  // shell's <title> + <html lang>.
  test('the exported PDF carries an accessible /Lang + title (WCAG 2.4.2 / 3.1.1)', async () => {
    const dir = tmpDir();
    const src = path.join(dir, 'titled.md');
    fs.writeFileSync(src, '---\ntitle: Q3 Board Review\nlang: fr\npalette: indaco\n---\n\n# Hello\n\nSome text.\n');
    const out = path.join(dir, 'titled.pdf');
    const r = runNodeSync(EMULATOR, [src, out, '--quiet'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH });
    assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
    // Read through a PDF parser: the shared writer packs the catalog into an object stream.
    const { PDFDocument, PDFName } = require('pdf-lib');
    const doc = await PDFDocument.load(fs.readFileSync(out), { updateMetadata: false });
    assert.equal(String(doc.catalog.lookup(PDFName.of('Lang'))?.decodeText?.() ?? doc.catalog.lookup(PDFName.of('Lang'))), 'fr', 'PDF should carry /Lang from the deck lang: front-matter');
    assert.equal(doc.getTitle(), 'Q3 Board Review', 'PDF should carry the deck title from title: front-matter');
  });

  // The deck's `author:` reaches every writer's metadata and never a slide: the composed PDF (pdf-compose reads the
  // page's author meta), Chrome's printed PDF and the raster PDF (feybon.js `setPdfAuthor`), and the HTML and player
  // shells (the author meta). A deck with no `author:` names nobody: no writer invents one.
  test('the deck author reaches every PDF writer and the HTML shells, and only when set', async () => {
    const dir = tmpDir();
    const src = path.join(dir, 'authored.md');
    fs.writeFileSync(src, '---\ntitle: Q3 Board Review\nauthor: "Ada  Lovelace & Co"\npalette: indaco\n---\n\n# Hello\n\nSome text.\n');
    const bare = path.join(dir, 'bare.md');
    // A `<meta name="author">` written inside a slide is content, not the deck's author: no writer may take it.
    fs.writeFileSync(bare, '---\ntitle: Q3 Board Review\npalette: indaco\n---\n\n# Hello\n\n<meta name="author" content="Mallory">\n\nSome text.\n');
    const { PDFDocument } = require('pdf-lib');
    const render = (input, name, flags) => {
      const out = path.join(dir, name);
      const r = runNodeSync(EMULATOR, [input, out, '--quiet', ...flags], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, ...WATCH });
      assert.equal(r.status, 0, `emulator failed on ${name}: ${r.stderr}`);
      return fs.readFileSync(out);
    };
    const pdfAuthor = async (bytes) => (await PDFDocument.load(bytes, { updateMetadata: false })).getAuthor();
    for (const [name, flags] of [['composed.pdf', []], ['chrome.pdf', ['--chrome-pdf']], ['raster.pdf', ['--raster']]]) {
      assert.equal(await pdfAuthor(render(src, name, flags)), 'Ada Lovelace & Co', `${name} should carry the deck author as /Author`);
    }
    assert.equal(await pdfAuthor(render(bare, 'bare.pdf', [])), undefined, 'a deck with no author: names nobody');
    const meta = '<meta name="author" content="Ada Lovelace &amp; Co">';
    assert.ok(render(src, 'page.html', []).toString('utf8').includes(meta), 'the HTML shell carries the author meta');
    assert.ok(render(src, 'player.html', ['--player']).toString('utf8').includes(meta), 'the player carries the author meta');
    assert.ok(!/<head>[\s\S]*name="author"[\s\S]*<\/head>/.test(render(bare, 'bare.html', ['--player']).toString('utf8').split('<body')[0] + '</head>'), 'no head author meta without author:');
    // The office files: the picture .pptx (pptx-export.js) and the OpenDocument writer (office-export.js) name the
    // deck's author as the creator; a deck with none names no creator in the .pptx, and never this author in the .odp.
    const JSZip = require('jszip');
    const part = async (bytes, name) => (await JSZip.loadAsync(bytes)).file(name).async('string');
    const core = await part(render(src, 'deck.pptx', []), 'docProps/core.xml');
    assert.match(core, /<dc:creator>Ada Lovelace &amp; Co<\/dc:creator>/, 'the .pptx names the deck author as its creator');
    assert.doesNotMatch(await part(render(bare, 'bare.pptx', []), 'docProps/core.xml'), /<dc:creator>/, 'a .pptx of a deck with no author: names no creator');
    assert.match(await part(render(src, 'deck.odp', []), 'meta.xml'), /<meta:initial-creator>Ada Lovelace &amp; Co<\/meta:initial-creator>/, 'the .odp names the deck author as its creator');
    assert.doesNotMatch(await part(render(bare, 'bare.odp', []), 'meta.xml'), /Ada Lovelace/, 'an .odp of a deck with no author: does not name one');
  });
});

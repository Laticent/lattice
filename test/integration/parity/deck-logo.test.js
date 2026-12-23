/**
 * Integration: convenience `logo:` directive injects `<img class="deck-logo">`
 * as the first child of every section selected by the `logo:` scope word and `no-logo`.
 *
 * Three render paths must agree:
 *   1. the engine's `applyDeckLogoToHtml` (HTML path)
 *   2. lattice.js's HTML post-process (emulator path)
 *   3. lattice-runtime.js's `applyDeckLogoFromFrontMatter` (browser path)
 *
 * The first two run at build time. The third runs at view time and
 * gracefully no-ops in the vscode-webview sandbox per its sibling
 * `applyDeckClassFromFrontMatter`. The unit suite covers (1) via
 * `applyDeckLogoToHtml` directly; this integration pins (2) by
 * rendering through the emulator and inspecting the HTML sidecar.
 *
 * Slow tier because the emulator always runs the Chromium PDF stage
 * as part of its pipeline.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path   = require('path');
const fs     = require('fs');
const { ROOT, runEmulator } = require('../../helpers/render');

function readSidecar(pdfPath) {
  const htmlPath = pdfPath.replace(/\.pdf$/, '.html');
  if (!fs.existsSync(htmlPath)) throw new Error(`HTML sidecar missing: ${htmlPath}`);
  return fs.readFileSync(htmlPath, 'utf8');
}

describe('deck-logo', () => {
  const FIXTURE = path.join(ROOT, 'test', 'fixtures', 'deck-logo.md');

  test('emulator: `logo:` injects <img class="deck-logo"> as the first child of every section', { timeout: 60000 }, () => {
    const pdf = runEmulator(FIXTURE, { timeout: 60000 });
    const html = readSidecar(pdf);

    // Body of each <section>...</section>. Capture inner HTML so we can
    // assert position (first child).
    const bodies = [...html.matchAll(/<section\b[^>]*\bid="(\d+)"[^>]*>([\s\S]*?)<\/section>/g)]
      .map(m => ({ id: m[1], inner: m[2] }));
    assert.equal(bodies.length, 4, 'expected 4 sections');

    for (const s of bodies) {
      assert.match(s.inner, /^<img[^>]*\bclass="deck-logo"/,
        `slide ${s.id} should start with <img class="deck-logo">; got inner="${s.inner.slice(0, 120)}"`);
      // The CLI passes the deck's folder as `baseUrl`, so the author's `./acme-logo.svg` is written as
      // the absolute file:// URL of the same file; a relative src would resolve against the `-o`
      // folder and break the logo whenever the output is written elsewhere.
      assert.match(s.inner, /src="(?:\.\/|file:\/\/\/[^"]*\/test\/fixtures\/)acme-logo\.svg"/,
        `slide ${s.id} should reference the logo path`);
      assert.match(s.inner, /aria-hidden="true"/,
        `slide ${s.id} logo should be aria-hidden`);
      // EXACTLY ONE. The first-child assertion above cannot see a duplicate — a second
      // mark injected behind the finish `.finish-layer` wrapper still leaves a `.deck-logo`
      // in first position, so the deck rendered green while slide 4 carried two stacked
      // logos at ~0.70 composite opacity. Count, don't just look at the front.
      assert.equal((s.inner.match(/class="deck-logo/g) || []).length, 1,
        `slide ${s.id} should carry exactly ONE deck logo`);
    }
    // And the finish slide really is one — otherwise the case above is untested and the
    // whole fixture reverts to the shape that missed the duplicate.
    assert.match(bodies[3].inner, /<div class="finish-layer"/, 'slide 4 must be a finish slide, with its finish layer wrapper');
  });
});

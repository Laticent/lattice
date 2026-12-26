// The export metadata names the product from the one brand constant (lib/core/brand.mjs), never a literal
// (#4223, S1). Each writer is loaded with BRAND stubbed to a name no file holds, and Calco stubbed to keep
// the deck it is handed, so the test reads what the writer would put in the file. A literal product name
// coming back makes the stubbed name go missing, and the test fails.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const STUB = 'Zebrastripe';
const EXPORT_DIR = path.join(__dirname, '..', '..', '..', 'lib', 'export');

/** Require `file` fresh, with `brand.mjs` and `@laticent/calco` answered by stubs; `seen` collects each deck Calco gets. */
function loadWithStubs(file, seen) {
  const calco = {
    writePptx: async (_zip, deck) => {
      seen.push(deck);
      return Buffer.from('pptx');
    },
    writeOdp: async (_zip, deck) => {
      seen.push(deck);
      return Buffer.from('odp');
    },
  };
  const original = Module._load;
  Module._load = function load(request, parent, isMain) {
    if (request.endsWith('/brand.mjs')) return { BRAND: Object.freeze({ product: STUB }) };
    if (request === '@laticent/calco') return calco;
    return original.call(this, request, parent, isMain);
  };
  const resolved = require.resolve(path.join(EXPORT_DIR, file));
  delete require.cache[resolved];
  try {
    return { mod: require(resolved), restore: () => (Module._load = original) };
  } catch (err) {
    Module._load = original;
    throw err;
  }
}

const tmpFile = (name) => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brand-meta-')), name);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

test('the picture .pptx names the brand as its company when the deck names none', async () => {
  const seen = [];
  const { mod, restore } = loadWithStubs('pptx-export.js', seen);
  try {
    await mod.writePptx(tmpFile('a.pptx'), [PNG], { title: 'T' });
    assert.equal(seen.length, 1);
    assert.equal(seen[0].company, STUB);
    await mod.writePptx(tmpFile('b.pptx'), [PNG], { title: 'T', company: 'Acme' });
    assert.equal(seen[1].company, 'Acme', "the deck's own company still wins");
  } finally {
    restore();
  }
});

test('the office export names the brand as its company when the deck names none', async () => {
  const seen = [];
  const { mod, restore } = loadWithStubs('office-export.js', seen);
  try {
    const captured = { slides: [{ image: new Uint8Array(PNG), frames: [], shapes: [] }], backgrounds: [] };
    await mod.writeOffice(tmpFile('a.odp'), 'odp', captured, { width: 1280, height: 720, title: 'T' }, [], [], process.cwd());
    assert.equal(seen.length, 1);
    assert.equal(seen[0].company, STUB);
  } finally {
    restore();
  }
});

test("the Marp bundle's AGENTS.md stamps the brand, with and without a version", () => {
  const { mod, restore } = loadWithStubs('marp-bundle.js', []);
  try {
    assert.match(mod.agentsMd({ name: 'Deck', version: '1.2.3' }), new RegExp(`${STUB} 1\\.2\\.3`));
    const bare = mod.agentsMd({ name: 'Deck' });
    assert.ok(bare.includes(STUB), 'the unversioned stamp is the brand alone');
  } finally {
    restore();
  }
});

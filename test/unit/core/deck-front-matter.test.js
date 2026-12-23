/**
 * Unit: the baked deck front matter (lib/core/deck-front-matter.js).
 *
 * Marp strips front matter, so the runtime had no way to see the deck-wide
 * registers (`color-mode:`, `class:`, `logo:`, `meta:`, …) in a rendered document
 * and recovered them by FETCHING the source `.md` beside it. `fetch` does not
 * work on `file://` — which is how a recipient double-clicking the exported HTML
 * AND marp-cli rendering the PDF both load the deck — so every one of those
 * registers was silently lost on exactly the surface the export documents. A
 * `class: dark` deck came out light.
 *
 * Baking the front matter into the document as an inert data block removes the
 * network from the path. What has to hold: the payload survives a round trip
 * byte-exact, it cannot close its own `<script>`, reading it REMOVES it (so a
 * consumed snapshot doesn't linger where something may copy or serialize it), and
 * a re-export REPLACES the block rather than stacking a staler one beside it.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const {
  FRONT_MATTER_TYPE, BLOCK_NOTE, readFrontMatterBlock, frontMatterBlock,
  withoutFrontMatterBlock, withoutLocalAssetRefs, readBakedFrontMatter,
} = require('../../../lib/core/deck-front-matter');
const { SETTINGS_TYPE, readSettingsBlock } = require('../../../lib/core/settings-block');
const { foldSettingsBlock } = require('../../../lib/core/settings-block-fold');
const { foldSettingsBlockCompact } = require('../../../lib/export/bundle-front-matter');
const { withRuntimeScripts } = require('../../../lib/export/marp-bundle');

const DECK = ['---', 'marp: true', 'palette: indaco', 'color-mode: dark', 'logo: assets/mark.svg', '---', '', '# A', ''].join('\n');

describe('deck front matter — reading the source block', () => {
  test('reads the YAML between the leading fences, without them', () => {
    assert.equal(readFrontMatterBlock(DECK), 'marp: true\npalette: indaco\ncolor-mode: dark\nlogo: assets/mark.svg');
  });

  test('CRLF sources read the same', () => {
    assert.equal(readFrontMatterBlock('---\r\na: 1\r\n---\r\n# B\r\n'), 'a: 1');
  });

  test('no front matter, or none at the very top, reads as empty', () => {
    assert.equal(readFrontMatterBlock('# A\n\n---\na: 1\n---\n'), '');
    assert.equal(readFrontMatterBlock(''), '');
    assert.equal(readFrontMatterBlock(null), '');
  });
});

describe('deck front matter — the baked block', () => {
  test('carries the YAML as a JSON payload under its own type', () => {
    const block = frontMatterBlock(DECK);
    // The note leads, so the file says the block is generated where an editor is
    // looking — the snapshot OVERRIDES the front matter it was copied from.
    assert.ok(block.startsWith(`${BLOCK_NOTE}\n`), 'the generated-file note leads');
    assert.match(BLOCK_NOTE, /re-export/, 'and it says what to do about it');
    assert.match(block, new RegExp(`<script type="${FRONT_MATTER_TYPE}">`));
    assert.match(block, /<\/script>\n$/);
    // Read the payload through a real HTML parser rather than by stripping the
    // tags with a regex: what matters is what a BROWSER sees in that element, and
    // a tag-shaped regex answers a different question (CodeQL is right to flag
    // the pattern, even in a test — it is never the tool for this job).
    const el = new JSDOM(`<section>${block}</section>`).window.document.querySelector('script');
    assert.equal(el.getAttribute('type'), FRONT_MATTER_TYPE);
    assert.equal(JSON.parse(el.textContent), readFrontMatterBlock(DECK));
  });

  test('a deck with no front matter bakes nothing', () => {
    assert.equal(frontMatterBlock('# A\n'), '');
    assert.equal(frontMatterBlock('---\n\n---\n# A\n'), '', 'blank front matter is nothing to carry');
  });

  // The one character that could turn a data block into markup.
  test('a payload cannot close its own script element', () => {
    const block = frontMatterBlock('---\nmeta: "</script><img src=x onerror=alert(1)>"\n---\n# A\n');
    // Case-insensitively: `frontMatterBlock` escapes EVERY `<`, so `</SCRIPT>`
    // cannot close the element either.
    const beforeTheRealClose = block.slice(0, -'</script>\n'.length).toLowerCase();
    assert.ok(!beforeTheRealClose.includes('</script'), 'only the real closing tag is present');
    assert.match(block, /\\u003c\/script>/, 'the payload\'s `<` is escaped');
    const doc = new JSDOM(`<article><section>${block}</section></article>`).window.document;
    assert.equal(doc.querySelectorAll('img').length, 0, 'the browser parses no injected element');
    assert.match(readBakedFrontMatter(doc), /^meta: "<\/script>/, 'and it still round-trips exactly');
  });

  test('round-trips every YAML shape a deck carries', () => {
    for (const fm of [
      'a: 1',
      'meta: "Q3 — 2026 · Board"',
      "class: dark\nlogo-x: 92.5",
      'meta: |\n  line one\n  line two',
      'meta: "he said \\"hi\\""',
      'meta: "π ≤ ∞ — em—dash"',
    ]) {
      const doc = new JSDOM(`<section>${frontMatterBlock(`---\n${fm}\n---\n# A\n`)}</section>`).window.document;
      assert.equal(readBakedFrontMatter(doc), fm, `round trip failed for ${JSON.stringify(fm)}`);
    }
  });
});

describe('deck front matter — reading it back out of a document', () => {
  const docWith = (fm) => new JSDOM(
    `<article><section id="1"><h1>A</h1>${frontMatterBlock(`---\n${fm}\n---\n# A\n`)}</section></article>`,
  ).window.document;

  test('returns the YAML and REMOVES the block', () => {
    const doc = docWith('class: dark');
    assert.equal(doc.querySelectorAll('script').length, 1);
    assert.equal(readBakedFrontMatter(doc), 'class: dark');
    assert.equal(doc.querySelectorAll('script').length, 0, 'the block is out of the DOM');
    assert.equal(doc.querySelector('section').children.length, 1, 'only the real content is left');
  });

  test('a second read finds nothing — which is why the caller caches', () => {
    const doc = docWith('class: dark');
    readBakedFrontMatter(doc);
    assert.equal(readBakedFrontMatter(doc), null);
  });

  test('a document with no block, and a corrupt payload, both read as null', () => {
    assert.equal(readBakedFrontMatter(new JSDOM('<section><h1>A</h1></section>').window.document), null);
    const bad = new JSDOM(`<section><script type="${FRONT_MATTER_TYPE}">{not json</script></section>`).window.document;
    assert.equal(readBakedFrontMatter(bad), null, 'a corrupt payload is a missing one — fall back to the fetch');
    const notString = new JSDOM(`<section><script type="${FRONT_MATTER_TYPE}">{"a":1}</script></section>`).window.document;
    assert.equal(readBakedFrontMatter(notString), null);
  });

  test('survives a null / non-DOM argument', () => {
    assert.equal(readBakedFrontMatter(null), null);
    assert.equal(readBakedFrontMatter({}), null);
  });
});

describe('deck front matter — the snapshot cannot go stale in duplicate', () => {
  // Re-exporting a bundle's own deck is ordinary (edit what a recipient sent back,
  // re-export). It used to stack a SECOND block, and the reader took the FIRST —
  // so a re-export was read through the stalest snapshot in the file.
  test('re-exporting a bundle is byte-identical: one settings block, no baked copy', () => {
    const once = withRuntimeScripts(DECK);
    const twice = withRuntimeScripts(once);
    assert.equal(once, twice, 'the second export is byte-identical');
    assert.equal((twice.match(new RegExp(SETTINGS_TYPE, 'g')) || []).length, 1);
    assert.equal((twice.match(new RegExp(FRONT_MATTER_TYPE, 'g')) || []).length, 0, 'the trailer carries no second copy');
    // …and the runtime tags too, which were also duplicating.
    assert.equal((twice.match(/lattice-runtime-min\.js/g) || []).length, 1);
  });

  test('an edit to the settings block survives a re-export, with no trace of the old value', () => {
    const first = withRuntimeScripts(DECK);
    const edited = first.replace('color-mode: dark', 'color-mode: light');
    const doc = new JSDOM(`<section>${withRuntimeScripts(edited)}</section>`).window.document;
    const fm = readSettingsBlock(doc);
    assert.match(fm, /color-mode: light/);
    assert.doesNotMatch(fm, /color-mode: dark/);
  });

  test('a re-export of an OLDER bundle drops its baked trailer copy', () => {
    const old = `${DECK}<script type="${FRONT_MATTER_TYPE}">"palette: indaco\\ncolor-mode: dark"</script>\n`;
    const out = withRuntimeScripts(old);
    assert.equal((out.match(new RegExp(FRONT_MATTER_TYPE, 'g')) || []).length, 0);
    assert.match(out, /color-mode: dark/, 'the deck\'s own front matter is kept');
  });

  test('when a document somehow holds two blocks, the LAST wins and both go', () => {
    const doc = new JSDOM(
      `<section>${frontMatterBlock('---\nclass: dark\n---\n# A\n')}`
      + `${frontMatterBlock('---\nclass: light\n---\n# A\n')}</section>`,
    ).window.document;
    assert.equal(readBakedFrontMatter(doc), 'class: light', 'the newest snapshot is the one to trust');
    assert.equal(doc.querySelectorAll('script').length, 0, 'neither is left behind');
  });

  test('withoutFrontMatterBlock strips the block and its note, and nothing else', () => {
    const deck = `${DECK.replace(/\s*$/, '')}\n`;
    assert.equal(withoutFrontMatterBlock(`${deck}${frontMatterBlock(DECK)}`), deck);
    assert.equal(withoutFrontMatterBlock(deck), deck, 'a deck with no block is untouched');
  });
});

describe('deck front matter — a producer that cannot carry local files', () => {
  // The in-browser producer has no filesystem, so it cannot copy a deck's local
  // images into the bundle. Baking a relative `logo:` would render a broken image
  // where the register previously just never fired.
  test('localAssets:false drops a relative logo, keeps a remote or data one', () => {
    const payload = (src, opts) => {
      const doc = new JSDOM(`<section>${frontMatterBlock(src, opts)}</section>`).window.document;
      return readBakedFrontMatter(doc) || '';
    };
    const local = '---\nclass: dark\nlogo: brand/mark.svg\n---\n# A\n';
    assert.match(payload(local), /logo: brand\/mark\.svg/, 'the CLI keeps it — it copies the file');
    assert.doesNotMatch(payload(local, { localAssets: false }), /logo:/);
    assert.match(payload(local, { localAssets: false }), /class: dark/, 'other keys survive');
    for (const remote of ['https://x.test/m.svg', 'data:image/svg+xml,<svg/>', '//x.test/m.svg', '/abs/m.svg']) {
      const src = `---\nlogo: ${remote}\n---\n# A\n`;
      assert.ok(payload(src, { localAssets: false }).includes(`logo: ${remote}`), `kept: ${remote}`);
    }
  });

  test('localAssets:false keeps a relative logo the producer bundled (bundledAssets)', () => {
    // The in-browser producer fetches `sample:` art into assets/ (lib/export/marp-bundle.js
    // withSampleAssets), so that one relative path is in the bundle and must survive.
    const doc = (src, opts) => new JSDOM(`<section>${frontMatterBlock(src, opts)}</section>`).window.document;
    const src = '---\nlogo: assets/logo-acme-mark.svg\n---\n# A\n';
    assert.match(readBakedFrontMatter(doc(src, { localAssets: false, bundledAssets: ['assets/logo-acme-mark.svg'] })) || '', /logo: assets\/logo-acme-mark\.svg/);
    assert.doesNotMatch(readBakedFrontMatter(doc(src, { localAssets: false, bundledAssets: ['assets/other.svg'] })) || '', /logo:/);
  });

  test('withoutLocalAssetRefs leaves a front matter with no asset key alone', () => {
    assert.equal(withoutLocalAssetRefs('class: dark'), 'class: dark');
  });
});

describe('deck front matter — the export bundle carries it', () => {
  test('Marp keys stay on top, Lattice keys move into the settings block under it', () => {
    const out = withRuntimeScripts(DECK);
    // The deck's `palette:` is written in Marp's spelling, `theme:`, on its own line: Marp picks the theme from it.
    // The one addition on top is Marp's `paginate: true` (the deck's `pagination:`, in Marp's spelling): Lattice numbers by default and Marp does not, so the Marp
    // bridge says so (lib/core/marp-bundle-scope.js).
    assert.ok(out.startsWith([
      '---', 'marp: true', 'theme: indaco', 'paginate: true', '---',
      `<script type="${SETTINGS_TYPE}">`, 'color-mode: dark', 'logo: assets/mark.svg', '</script>', '', '# A',
    ].join('\n')), out.slice(0, 200));
    assert.match(out, /<script src="lattice-runtime-min\.js"><\/script>/);
    // A deck that already says, either way, is left as written.
    const off = DECK.replace('palette: indaco', 'palette: indaco\npagination: false');
    assert.match(withRuntimeScripts(off), /^---\nmarp: true\ntheme: indaco\npaginate: false\n---\n/);
  });

  test('a front-matter-less deck gets marp: true and a front matter that numbers it, as Lattice does', () => {
    const out = withRuntimeScripts('# A\n');
    assert.match(out, /lattice-runtime-min\.js/);
    assert.ok(out.startsWith('---\nmarp: true\npaginate: true\n---\n\n# A'), out.slice(0, 80));
  });

  test('a deck with front matter but no marp: true gets it — VS Code opens nothing else as slides', () => {
    assert.match(withRuntimeScripts('---\npalette: indaco\n---\n# A\n'), /^---\nmarp: true\ntheme: indaco\n/);
  });

  test('folding the bundle back gives Lattice the deck it exported, at the same line numbers', () => {
    const out = withRuntimeScripts(DECK);
    const folded = foldSettingsBlock(out);
    const fm = readFrontMatterBlock(folded);
    for (const k of ['marp: true', 'palette: indaco', 'pagination: true', 'color-mode: dark', 'logo: assets/mark.svg']) {
      assert.match(fm, new RegExp(`^${k}$`, 'm'), k);
      // Marp's `paginate:` and `theme:` come back as `pagination:` and `palette:`, on the same line.
      assert.equal(folded.split('\n').indexOf(k), out.split('\n').indexOf(k.replace(/^pagination/, 'paginate').replace(/^palette/, 'theme')), `${k} keeps its line`);
    }
    assert.equal(folded.split('\n').indexOf('# A'), out.split('\n').indexOf('# A'), 'the first slide keeps its line');
    assert.equal(foldSettingsBlockCompact(out).split('\n').slice(0, 7).join('\n'),
      '---\nmarp: true\npalette: indaco\npagination: true\ncolor-mode: dark\nlogo: assets/mark.svg\n---', 'the compact form, for re-export');
  });
});

// The page-number key survives a Marp round trip whether or not the bundle has a settings block (#3506's checker found a
// no-block deck whose `pagination: false` came back as an ignored `paginate: false`, numbers on).
describe('pagination: a Marp round trip keeps the deck\'s setting', () => {
  const { createEngine } = require('../../../lib/engine');
  const engine = createEngine();
  const numbered = (src) => (engine.render(src).html.match(/data-lattice-pagination="\d+"/g) || []).length;
  const body = '\n\n# A\n\n---\n\n# B\n\n---\n\n# C\n';
  for (const fm of ['palette: indaco\npagination: false', 'palette: indaco\npagination: false\nfit: report', 'palette: indaco\npagination: true\npagination: false']) {
    test(JSON.stringify(fm), () => {
      const deck = `---\n${fm}\n---${body}`;
      const out = withRuntimeScripts(deck);
      assert.match(out, /\npaginate: false\n/, 'the export writes Marp\'s key');
      assert.equal(numbered(foldSettingsBlock(out)), numbered(deck), 'reopened in Lattice, the same slides are numbered');
      assert.equal(numbered(deck), 0);
      assert.match(withRuntimeScripts(foldSettingsBlockCompact(out)), /\npaginate: false\n/, 'a re-export keeps it off');
    });
  }
  test('a plain Marp deck is not an export: its paginate: stays for lint to report', () => {
    const marp = '---\nmarp: true\npaginate: false\n---\n\n# A\n';
    assert.equal(foldSettingsBlock(marp), marp);
  });
});

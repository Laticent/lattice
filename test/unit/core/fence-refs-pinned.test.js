/**
 * What each runtime-drawn plugin must KEEP refusing in its fence text, pinned OUTSIDE its manifest. A manifest row's own
 * `refuses` examples (test/unit/core/fence-refs.test.js) live in the row they test: deleting the row deletes its test,
 * and an author who weakens a pattern writes the example that still passes. So this list is reviewed as a test: each
 * label a plugin declares, with several spellings an attacker would try, every one refused through a drawn block. A
 * row that is removed, renamed or narrowed fails here, in a file someone has to edit on purpose (the inversion review
 * of #3666 S4 PR 3b).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const rr = require('../../../lib/core/remote-ref.js');
const { mergeFenceRefs } = require('../../../lib/core/web-ref-readers.js');

/** By plugin: each label it must keep, and spellings that must each be refused under that label. */
const PINNED = {
  mermaid: {
    'an image shape (`img:`)': ['A@{ img: "p.png" }', 'A@{ img : "p.png" }', 'A@{ IMG:"p.png" }', 'A@{img\t:"p.png"}'],
    'a `click` directive': ['A-->B\nclick A "p.html"', 'A-->B; click A "p.html"', 'A-->B\n   click A call x()', 'A-->B\nCLICK A "p"'],
    '`themeCSS`': ['%%{init: {"themeCSS": ".x{}"}}%%', "%%{init: {'themeCSS': '.x{}'}}%%", '%%{init:{themecss:".x{}"}}%%'],
  },
};

/** Spellings the HOST'S FLOOR must refuse by label in every drawn block, whatever any plugin declares. */
const PINNED_FLOOR = {
  'an entity code': ['A["x&#58;y"]', 'A["x&colon;y"]', 'A["x#58;y"]', 'A["x#colon;y"]', 'A["x#x3a;y"]'],
  'a url()': ['style A fill:url(p.png)', 'style A fill:URL ( p.png )'],
  'an HTML media tag in a label': ['A["<img src=p.png>"]', 'A["< svg >"]'],
};

/** Addresses a plugin's library decodes in its own ampersand-less spelling, which must still read as remote: each spelling of `ADDRESS`. */
const ADDRESS = 'http://example.com/p.png';
const PINNED_SPELLED_ADDRESSES = {
  mermaid: ['A["http#58;#47;#47;example.com/p.png"]', 'A["http#colon;#sol;#sol;example.com/p.png"]'],
};

test('every pinned plugin still draws a fence and declares every pinned label', () => {
  for (const [plugin, labels] of Object.entries(PINNED)) {
    assert.ok(rr.DRAWN.some((d) => d.plugin === plugin), `${plugin} draws no fence any more: update this list on purpose`);
    const declared = rr.FENCE_REFS[plugin]?.forbidden.map(([what]) => what) ?? [];
    for (const label of Object.keys(labels)) assert.ok(declared.includes(label), `${plugin} no longer declares ${JSON.stringify(label)}`);
  }
});

for (const [plugin, labels] of Object.entries(PINNED)) {
  const fences = rr.DRAWN.filter((d) => d.plugin === plugin);
  for (const [label, spellings] of Object.entries(labels)) {
    test(`${plugin}: ${label} — every pinned spelling is refused`, () => {
      for (const d of fences) {
        for (const text of spellings) {
          const refs = rr.drawnFenceRemoteRefs(`language-${d.fence}`, `flowchart LR\n${text}`);
          assert.ok(refs.includes(`policy:${label}`), `${JSON.stringify(text)} in a ${d.fence} block: ${JSON.stringify(refs)}`);
        }
      }
    });
  }
}

test('the floor refuses its pinned spellings in every drawn block and with no plugin at all', () => {
  for (const [label, spellings] of Object.entries(PINNED_FLOOR)) {
    for (const text of spellings) {
      assert.ok(rr.fenceRemoteRefs(`flowchart LR\n${text}`, mergeFenceRefs([])).includes(`policy:${label}`), `floor: ${JSON.stringify(text)}`);
      for (const d of rr.DRAWN) assert.ok(rr.drawnFenceRemoteRefs(`language-${d.fence}`, `flowchart LR\n${text}`).includes(`policy:${label}`), `${d.fence}: ${JSON.stringify(text)}`);
    }
  }
});

test('each plugin row does work the floor does not: the floor alone does not refuse its pinned spellings under that label', () => {
  for (const [plugin, labels] of Object.entries(PINNED)) {
    for (const [label, spellings] of Object.entries(labels)) {
      const floorRefuses = spellings.filter((t) => rr.fenceRemoteRefs(`flowchart LR\n${t}`, mergeFenceRefs([])).includes(`policy:${label}`));
      assert.deepEqual(floorRefuses, [], `${plugin}: the floor alone already refuses these under ${JSON.stringify(label)}, so the row proves nothing for them`);
    }
  }
});

test('a library\'s own spelling of an address still reads as remote', () => {
  for (const [plugin, texts] of Object.entries(PINNED_SPELLED_ADDRESSES)) {
    for (const d of rr.DRAWN.filter((x) => x.plugin === plugin)) {
      for (const text of texts) {
        const refs = rr.drawnFenceRemoteRefs(`language-${d.fence}`, `flowchart LR\n${text}`);
        assert.ok(refs.includes(ADDRESS), `${JSON.stringify(text)}: ${JSON.stringify(refs)}`);
      }
    }
  }
});

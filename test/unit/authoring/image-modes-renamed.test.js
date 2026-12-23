'use strict';
// The pre-1.0 image modes `full`, `contain` and `museum` (owner, 2026-12-04: Lattice 1.0 reads 1.0 forms only). The
// engine reads none of them; on an `image` slide lint reports each as an `unknown-class` error whose fix writes the
// composition it became. Failing arm: drop the three words from lint-core's RENAMED_VARIANTS `image` row and the
// findings lose their fix, so the first test fails.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const core = require('../../../lib/authoring/lint-core.js');
const { buildVocab } = require('../../../lib/authoring/lint');
const { compositionFromClass } = require('../../../lib/core/image-aspect.js');

const vocab = buildVocab();
const deck = (cls) => `---\npalette: indaco\n---\n\n<!-- @meta{layout=image, class=${cls}} -->\n\n![A harbor at dawn](harbor.jpg)\n\n## The harbor opens at six.\n`;

test('each old mode is an error whose fix writes its composition', () => {
  for (const [old, to] of [['full', 'full-bleed'], ['contain', 'gallery'], ['museum', 'gallery']]) {
    const src = deck(old);
    const f = core.lintTextWith(src, vocab).find((x) => x.classToken === old);
    assert.ok(f, old);
    assert.equal(f.rule, 'unknown-class', old);
    assert.equal(f.severity, 'error', old);
    assert.equal(f.autofixable, true, old);
    assert.match(core.applyAllFixes(src, vocab), new RegExp(`class=${to}\\b`), old);
  }
});

test('a scene slide gets the same fix', () => {
  const src = deck('full').replace('layout=image', 'layout=scene');
  const f = core.lintTextWith(src, vocab).find((x) => x.classToken === 'full');
  assert.equal(f?.autofixable, true);
});

test('the engine reads none of them as a composition', () => {
  for (const old of ['full', 'contain', 'museum']) assert.equal(compositionFromClass(`image ${old}`), null, old);
  assert.equal(compositionFromClass('image gallery'), 'gallery');
});

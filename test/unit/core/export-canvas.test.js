const test = require('node:test');
const assert = require('node:assert/strict');
const { RASTER_FORMATS, FOUR_K_FACTOR, is4k, exportCanvas } = require('../../../lib/core/export-canvas.js');

test('a 4K deck exports PDF, PPTX and ODP at 4K when nobody asks otherwise, and says what 4K costs', () => {
  for (const format of RASTER_FORMATS) {
    assert.deepEqual(exportCanvas({ deckSize: '4k', format }), { size: null, cost4k: FOUR_K_FACTOR[format] });
    assert.deepEqual(exportCanvas({ deckSize: '4K', format }), { size: null, cost4k: FOUR_K_FACTOR[format] });
  }
});

test('--size names the canvas, over the deck, and then the cost line is silent', () => {
  assert.deepEqual(exportCanvas({ deckSize: '4k', requested: 'hd', format: 'pdf' }), { size: 'hd', cost4k: null });
  assert.deepEqual(exportCanvas({ deckSize: '4k', requested: '4k', format: 'pdf' }), { size: '4k', cost4k: null });
  assert.deepEqual(exportCanvas({ deckSize: 'hd', requested: 'square', format: 'pptx' }), { size: 'square', cost4k: null });
});

test('--size deck is the deck\'s own canvas, said out loud', () => {
  assert.deepEqual(exportCanvas({ deckSize: '4k', requested: 'deck', format: 'pdf' }), { size: null, cost4k: null });
  assert.deepEqual(exportCanvas({ deckSize: '4k', requested: 'DECK', format: 'pptx' }), { size: null, cost4k: null });
});

test('a deck that is not 4K, and a format that does not carry rasters, keep the deck\'s canvas with no cost line', () => {
  assert.deepEqual(exportCanvas({ deckSize: 'hd', format: 'pdf' }), { size: null, cost4k: null });
  assert.deepEqual(exportCanvas({ format: 'pdf' }), { size: null, cost4k: null });
  assert.deepEqual(exportCanvas({ deckSize: 'square', format: 'pptx' }), { size: null, cost4k: null });
  for (const format of ['html', 'imageset', 'png']) assert.deepEqual(exportCanvas({ deckSize: '4k', format }), { size: null, cost4k: null });
  assert.ok(FOUR_K_FACTOR.pdf > 1 && FOUR_K_FACTOR.pptx > 1 && FOUR_K_FACTOR.odp > 1);
});

test('is4k reads the size name the way the deck writes it', () => {
  assert.equal(is4k('4k'), true);
  assert.equal(is4k(' 4K '), true);
  assert.equal(is4k('hd'), false);
  assert.equal(is4k(undefined), false);
});

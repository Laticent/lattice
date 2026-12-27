/**
 * lib/runtime/parts/shared.js — the modules the preview runtime carries anyway and LENDS to its parts (./parts-lazy.js).
 *
 * A part is a function the runtime calls on first use with a `require` that answers from this table, so a page holds one
 * copy of each of these, and one copy of any state they keep. Keyed by path from the repo root or package name; tools/runtime-parts.js
 * leaves every module named here out of every part. List only what the runtime needs for itself: a module here is always
 * in the startup file.
 */
module.exports = {
  '@laticent/ordito': () => require('@laticent/ordito'),
  '@laticent/segno/read': () => require('@laticent/segno/read'),
  './lib/core/bg-image.js': () => require('../../core/bg-image.js'),
  './lib/core/coda.js': () => require('../../core/coda.js'),
  './lib/core/css-tokens.js': () => require('../../core/css-tokens.js'),
  './lib/core/css-url.js': () => require('../../core/css-url.js'),
  './lib/core/legend-key.js': () => require('../../core/legend-key.js'),
  './lib/core/legend-limits.js': () => require('../../core/legend-limits.js'),
  './lib/core/measure-kit.js': () => require('../../core/measure-kit.js'),
  './lib/core/render-ids.js': () => require('../../core/render-ids.js'),
  './lib/adaptive/families.js': () => require('../../adaptive/families.js'),
};

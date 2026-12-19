// The boot tier's measurement, run by test/benchmark/engine-bench.mjs `bootTier` in a process of its own:
// loading the engine is a one-time cost, so it can only be measured cold, once per process. Not a CLI of its
// own: it loads the engine once and prints ONE line of JSON, `{ row }` or `{ skipped }`.
//
//   node test/benchmark/engine-boot-timer.mjs
//
// It loads lib/playground/index.js, the entry the docs site's engine bundle is built from
// (tools/build-playground.js), and counts two kinds of work done before the first render:
//   modules  the source files loaded at import, ESM and CommonJS alike (a `module.registerHooks` load
//            hook; `require.cache` misses every ES module that only other ES modules import, about a
//            fifth of the graph). A stand-in for the compile and top-level work every page that loads
//            the engine pays at boot. Node's count, not the browser bundle's: Node loads the `qrcode`
//            server build with `pngjs`, which the browser build leaves out;
//   intl     Intl formatters built at import with `new Intl.X(...)`. The first one loads locale data,
//            about 35 ms at 4x CPU in a browser (engineering/decisions/2026-12-19-studio-engine-eval.md),
//            so the engine builds them on first use. A top-level `toLocaleString` or `localeCompare`
//            also loads locale data and is not counted.
// Both are the same on every machine, so they gate; `ms` is the cost record. A Node without
// `module.registerHooks` (before 22.15) reports `skipped`, since a count from require.cache would not compare.
// A namespace import, not a named one: a named import of an export this Node lacks fails before any line runs, and
// the skip below would never be reached.
import * as nodeModule from 'node:module';

const require = nodeModule.createRequire(import.meta.url);
const { registerHooks } = nodeModule;
let intl = 0;
for (const name of ['NumberFormat', 'DateTimeFormat', 'Collator', 'PluralRules', 'RelativeTimeFormat', 'ListFormat', 'Segmenter', 'DisplayNames']) {
  const Real = Intl[name];
  if (typeof Real !== 'function') continue;
  // A subclass, so `new` and `instanceof` behave as before; the count is the only change.
  Intl[name] = class extends Real {
    constructor(...args) {
      super(...args);
      intl++;
    }
  };
}
if (typeof registerHooks !== 'function') {
  console.log(JSON.stringify({ skipped: 'this Node has no module.registerHooks, so it cannot count ES modules' }));
} else {
  const loaded = new Set();
  registerHooks({
    load(url, context, nextLoad) {
      if (url.startsWith('file:')) loaded.add(url);
      return nextLoad(url, context);
    },
  });
  const t = process.hrtime.bigint();
  let api;
  try {
    api = require('../../lib/playground/index.js');
  } catch (e) {
    api = null;
    console.log(JSON.stringify({ skipped: `the engine did not load: ${String(e.message).split('\n')[0]}` }));
  }
  if (api) {
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    console.log(JSON.stringify({ row: { modules: loaded.size, intl, ms } }));
  }
}

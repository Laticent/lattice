// The boot tier's measurement, run by test/benchmark/engine-bench.mjs `bootTier` in a process of its own:
// loading the engine is a one-time cost, so it can only be measured cold, once per process. Not a CLI of its
// own: it loads the engine once and prints ONE line of JSON, `{ row }` or `{ skipped }`.
//
//   node test/benchmark/engine-boot-timer.mjs
//
// It loads lib/playground/index.js, the entry the docs site's engine bundle is built from
// (tools/build-playground.js), and counts two kinds of work done before the first render:
//   modules  the source files evaluated at import (require.cache), a stand-in for the compile and
//            top-level work every page that loads the engine pays at boot;
//   intl     Intl formatters built at import. The first one loads locale data, about 35 ms at 4x CPU in a
//            browser (engineering/decisions/2026-12-19-studio-engine-eval.md), so the engine builds
//            them on first use.
// Both are the same on every machine, so they gate; `ms` is the cost record.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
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
const before = new Set(Object.keys(require.cache));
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
  const modules = Object.keys(require.cache).filter((k) => !before.has(k)).length;
  console.log(JSON.stringify({ row: { modules, intl, ms } }));
}

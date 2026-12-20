// THE SLIDE FACTS TIER'S OWN PROCESS (test/benchmark/engine-bench.mjs `slideFactsTier`).
//
// `slideFacts` reads one slide's HTML for a code package, and a hostile slide must not make it rescan. This prints each
// case's work count (test/helpers/work-count.js `charReads`) and median ms as one JSON line.
//
// WHY ITS OWN PROCESS: `charReads` counts regex work by patching `RegExp.prototype.exec`, and restores it after. V8
// turns off its regex fast paths for the rest of a process the first time that prototype changes, and never turns them
// back on. Run inside the bench, every regex `replace`, `split` and `match` after this tier took the slow path: Lente's
// regex-heavy cold deck-facts pass read 8.6 ms against its 5 ms budget there, and 3.7 ms in a fresh process
// (2026-12-12-lente-deck-facts.md §6). Measured: the old word-count chain cost 6.0 µs a slide before one `charReads`
// call and 32.9 µs after it. The patch now lives and dies in this process.
//
//   node test/benchmark/slide-facts-timer.mjs     # one JSON line: { summary } or { skipped }

import { createRequire } from 'node:module';

const CASES = {
  'a `<` that opens no tag': (n) => `<section><p>${'<"'.repeat(n)}</p></section>`,
  'raw elements': (n) => `<section>${'<xmp></xmp>'.repeat(n)}</section>`,
  'closes that match nothing': (n) => `<section>${'<svg>'.repeat(n)}${'</b>'.repeat(n)}</section>`,
  'an unterminated quote': (n) => `<section><p a="${'<b>'.repeat(n)}</p></section>`,
  'one tag with many quoted attributes': (n) => `<section><p ${'a="x" '.repeat(n)}>t</p></section>`,
};

let slideFacts;
try {
  ({ slideFacts } = await import('../../lib/core/slide-facts.mjs'));
} catch {
  slideFacts = null;
}
if (!slideFacts) {
  console.log(JSON.stringify({ skipped: 'absent' }));
} else {
  const { charReads } = createRequire(import.meta.url)('../helpers/work-count.js');
  const summary = [];
  for (const [label, make] of Object.entries(CASES)) {
    const html = make(40000);
    const { scanned, reads } = charReads(() => slideFacts(html));
    for (let i = 0; i < 2; i++) slideFacts(html); // warm
    const ms = [];
    for (let i = 0; i < 7; i++) {
      const t0 = process.hrtime.bigint();
      slideFacts(html);
      ms.push(Number(process.hrtime.bigint() - t0) / 1e6);
    }
    ms.sort((a, b) => a - b);
    summary.push({ dataset: `slide facts · ${label}`, chars: html.length, work: scanned + reads, ms: ms[ms.length >> 1] });
  }
  console.log(JSON.stringify({ summary }));
}

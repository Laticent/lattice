#!/usr/bin/env node
/**
 * fit-ratchet-join — join the fit nightly's legs into one baseline and one ratchet verdict.
 *
 * WHY. `fit-nightly.yml` sweeps each venue in its own job, because one job doing all three ran
 * past its time cap on 3 of 8 nights (2026-11-28 to 2026-12-06). Each leg's `fit-harness.js
 * --bless` writes only its own venue's cells. This joins them (`ratchet.joinBaselines`), writes
 * the joined file as the run's baseline, and compares it against the committed one over EVERY
 * cell the committed baseline names. So a leg that died writes no file, its cells come back NOT
 * SCORED, and the night reads as "no verdict", never as clean.
 *
 *   node tools/fit-ratchet-join.js --ratchet test/fit/baseline.json --venues laptop,hall,phone \
 *     --out joined.json legs/a.json legs/b.json …
 *
 * A PARTIAL JOIN IS NEVER WRITTEN. With `--venues`, a venue no leg carries is named, and with `--legs N`,
 * fewer than N leg files (a venue's legs are shards, so a venue can be carried by one shard while
 * another died) is named; either way `--out` is left unwritten: a re-bless copied from a night whose leg died would delete that venue's cells
 * from the committed baseline, and the next clean night would report every one of them as ROSE.
 *
 * Exit codes are fit-harness.js's: 0 clean, 1 a count rose, 3 a cell not scored, 2 this tool failing.
 * Loads only the pure ratchet module, so the report job needs no `npm ci`.
 */
const fs = require('node:fs');
const ratchet = require('./lib/fit-harness/ratchet');

function main(argv) {
  const files = [];
  let base = '';
  let out = '';
  let venues = [];
  let legs = 0;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--ratchet') base = argv[++i] ?? '';
    else if (argv[i] === '--out') out = argv[++i] ?? '';
    else if (argv[i] === '--venues') venues = (argv[++i] ?? '').split(',').filter(Boolean);
    else if (argv[i] === '--legs') legs = Number(argv[++i]);
    else files.push(argv[i]);
  }
  if (!base) throw new Error('fit-ratchet-join: --ratchet <committed baseline> is required');
  if (argv.includes('--legs') && !(Number.isInteger(legs) && legs > 0)) throw new Error('fit-ratchet-join: --legs needs a positive whole number, the legs the matrix runs');
  if (argv.includes('--venues') && !venues.length) throw new Error('fit-ratchet-join: --venues needs a comma-separated list; an empty one would check no venue');
  const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
  const joined = ratchet.joinBaselines(files.map(read));
  console.log(`fit ratchet: joined ${files.length} leg baseline(s), ${Object.keys(joined).length} sources`);
  const carried = new Set(Object.values(joined).flatMap((cells) => Object.keys(cells).map((c) => c.split('@')[1])));
  const lost = venues.filter((v) => !carried.has(v));
  for (const v of lost) console.log(`fit ratchet: venue ${v} has no leg baseline — no joined baseline written; do not re-bless from this night`);
  const short = legs && files.length < legs ? legs - files.length : 0;
  if (short) console.log(`fit ratchet: ${short} of ${legs} legs have no baseline — no joined baseline written; do not re-bless from this night`);
  if (out && !lost.length && !short) fs.writeFileSync(out, `${JSON.stringify(joined, null, 2)}\n`);
  const result = ratchet.compare(read(base), joined);
  console.log(ratchet.format(result));
  return ratchet.exitCode(result);
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  console.error(e.message);
  process.exitCode = 2;
}

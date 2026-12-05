#!/usr/bin/env node
/**
 * Write the venue type rules into lib/base/base.modifiers.css, between its GENERATED VENUE TYPE markers, from
 * lib/typography/venue-type.js: the one table of what a venue and a deck shape do to type, which the venue resolver
 * and the design voice also read, so the CSS and a diagram's label size cannot drift apart (#3829).
 *
 *   node tools/build-venue-type.js           rewrite the region
 *   node tools/build-venue-type.js --check   exit 1 when the committed region is stale (a hand edit, or a table change
 *                                            not rebuilt)
 */
const fs = require('node:fs');
const path = require('node:path');
const { withVenueTypeRegion } = require('../lib/typography/venue-type.js');

const FILE = path.join(__dirname, '..', 'lib', 'base', 'base.modifiers.css');

function main(argv) {
  const current = fs.readFileSync(FILE, 'utf8');
  const next = withVenueTypeRegion(current);
  const rel = path.relative(path.join(__dirname, '..'), FILE);
  if (argv.includes('--check')) {
    if (next !== current) {
      process.stderr.write(`venue-type STALE — ${rel} does not match lib/typography/venue-type.js.\nRun \`node tools/build-venue-type.js\` and commit the result.\n`);
      return 1;
    }
    process.stdout.write(`venue-type OK — ${rel} matches the table.\n`);
    return 0;
  }
  if (next !== current) fs.writeFileSync(FILE, next);
  process.stdout.write(`venue-type: ${next === current ? 'up to date' : 'wrote'} ${rel}\n`);
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { main };

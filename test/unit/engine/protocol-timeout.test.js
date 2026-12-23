/**
 * Unit: the CLI lets the PDF writer finish before puppeteer gives up on it.
 *
 * Puppeteer's own per-call limit (`protocolTimeout`) is 180 s. `composePdfInPage` runs
 * the whole shared PDF writer inside ONE `page.evaluate`, with its own watchdog of
 * slides x 4 s. On a deck big enough to compose in more than 180 s (palettes/palette-audit.md,
 * 151 slides, ~4 minutes) puppeteer's limit fired first, the writer was abandoned and
 * Chrome printed the deck instead: Type 3 fonts, a different PDF. Whether that happened
 * depended on machine speed, so one commit rendered two ways in the nightly golden bless.
 *
 * Pinned from the source (lattice.js sets the ceiling; lib/export/cli-pdf.js runs the writer)
 * because lattice.js is a script, not a module, and the failure needs a four-minute render to
 * reproduce. The numbers are read from the source, so a change to the per-slide budget moves
 * the check with it.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'lattice.js'), 'utf8');
const writer = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'lib', 'export', 'cli-pdf.js'), 'utf8');

test('the render launch passes protocolTimeout, and nothing overrides it', () => {
  const launch = src.match(/const launchOpts = \{[\s\S]*?\n  \};/);
  assert.ok(launch, 'renderExport builds launchOpts');
  assert.match(launch[0], /protocolTimeout:\s*PROTOCOL_TIMEOUT_MS/);
  assert.equal(src.match(/launchOpts\.protocolTimeout\s*=/g), null, 'no later reassignment');
  assert.equal(src.match(/\.\.\.launchOpts/g), null, 'no spread that could override it');
});

test('the ceiling sits above the compose watchdog, which is capped under it', () => {
  const ceiling = src.match(/const PROTOCOL_TIMEOUT_MS = Math\.max\((\d+), RENDER_WATCHDOG_MS \+ (\d+)\);/);
  assert.ok(ceiling, 'ceiling is derived from the guard');
  assert.ok(Number(ceiling[1]) > 180000, 'above puppeteer default');
  assert.match(src, /const COMPOSE_MAX_MS = PROTOCOL_TIMEOUT_MS - \d+;/);
  assert.match(src, /composeMaxMs: COMPOSE_MAX_MS\b/, 'lattice.js hands the ceiling to the writer');
  assert.match(writer, /const composeMs = Math\.min\(composeMaxMs, Math\.max\(watchdogMs, handles\.length \* (\d+)\)\);/);
  // An ordinary large deck's watchdog must fit under the hour: 500 slides at the source's per-slide budget.
  const perSlide = Number(writer.match(/handles\.length \* (\d+)\)\);/)[1]);
  assert.ok(500 * perSlide <= Number(ceiling[1]) - 60000, '500 slides fit under the ceiling');
});

test('the evaluates around the PDF writer are guarded, not left to protocolTimeout', () => {
  const at = writer.indexOf('async function composePdfInPage');
  assert.ok(at >= 0, 'lib/export/cli-pdf.js defines composePdfInPage');
  const body = writer.slice(at);
  // The function is nested in createCliPdf, so it ends at its own two-space closing brace.
  const fn = body.slice(0, body.indexOf('\n  }\n'));
  assert.match(fn, /page\.evaluate\(/, 'the slice holds the writer\'s evaluates, so the check below is not vacuous');
  const bare = fn.match(/^\s*await page\.evaluate\(/gm);
  assert.equal(bare, null, 'every page.evaluate in composePdfInPage goes through g()');
});

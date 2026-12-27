'use strict';
// Every engine stylesheet keeps its pseudo-element fonts readable by the slide camera.
//
// The camera ships each slide's picture with only the @font-face rules that slide draws (onlyUsedFontFaces in
// lib/core/slide-camera.mjs). Where a slide cannot have its own sheet, it reads the families the page's sheet sets on ::before/::after
// with pseudoElementFamilies, and when one is unreadable it keeps EVERY face, for every slide of every deck: a `font:` shorthand on a
// pseudo-element is unreadable.
// One such rule (compare-prose's axis numerals, #3944) took a 6-slide export to 54 faces a shot (30 with the rule as
// longhands), and only the Studio e2e caught it (studio-export-shot-weight.spec.ts). This catches it at the unit tier, naming the file and the rule.
// The lookup answers every custom property, so a failure here is a shorthand, not a missing token: write the longhands.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '../../..');
const engineSheets = () =>
  execFileSync('git', ['ls-files', 'lib/**/*.css', 'palettes/**/*.css', 'lib/*.css'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);

test('no engine stylesheet sets a pseudo-element font the slide camera cannot read (a `font:` shorthand)', async () => {
  const { pseudoElementFamilies } = await import(path.join(ROOT, 'lib/core/slide-camera.mjs'));
  const files = engineSheets();
  assert.ok(files.length > 50, `found the engine sheets (${files.length})`);
  const unreadable = files.filter((f) => pseudoElementFamilies(fs.readFileSync(path.join(ROOT, f), 'utf8'), () => 'x').unresolved);
  assert.deepEqual(unreadable, [], 'these sheets set a pseudo-element font with a `font:` shorthand; write font-family (and the rest) as longhands');
});

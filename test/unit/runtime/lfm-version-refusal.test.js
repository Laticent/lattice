// EXTENDING-1.0 §6: every reader refuses a deck whose `lfm:` line names another major or is not a version. The engine
// refuses (test/unit/core/lfm-version.test.js); a Marp render and the VS Code preview never reach it, so the runtime
// refuses with the same reader (HARD RULE #1). Failing arm: remove `refuseOtherLfmVersion()` from lib/runtime/index.js
// (both call sites) and rebuild, and the deck's own heading renders.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { closeQuietly } = require('../../helpers/jsdom-close');
const { virtualClock } = require('../../helpers/runtime-boot');
const { skipUnlessCI } = require('../../helpers/chrome');
const { frontMatterBlock } = require('../../../lib/core/deck-front-matter');

const RUNTIME = path.join(__dirname, '..', '..', '..', 'dist', 'lattice-runtime.js');
const skip = skipUnlessCI(!fs.existsSync(RUNTIME), 'dist/ not built');

async function boot(frontMatter) {
  const svg = (inner) => `<svg data-marpit-svg="" viewBox="0 0 1280 720"><foreignObject width="1280" height="720">${inner}</foreignObject></svg>`;
  const body = `<div class="marpit">${svg('<section class="content"><h1>Secret plan</h1></section>')}${svg('<section class="content"><p>Two</p></section>')}</div>${frontMatterBlock(frontMatter)}`;
  const dom = new JSDOM(`<!doctype html><html><head></head><body>${body}</body></html>`, { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  w.console.log = () => {};
  w.console.warn = () => {};
  const clock = virtualClock(w);
  w.eval(fs.readFileSync(RUNTIME, 'utf8'));
  await clock.settle();
  return w;
}

test('a Marp render refuses a deck whose lfm: line is not a version, or names another major', { skip }, async () => {
  for (const [line, kind] of [['two', 'version'], ['2.0', 'major']]) {
    const w = await boot(`---\nmarp: true\nlfm: ${line}\n---\n`);
    const sections = [...w.document.querySelectorAll('section')];
    assert.ok(sections.length >= 1);
    for (const s of sections) {
      assert.equal(s.getAttribute('data-lfm-refused'), kind, line);
      assert.doesNotMatch(s.textContent, /Secret plan|Two/, line);
      assert.match(s.textContent, /This deck can.t be shown/, line);
    }
    closeQuietly(w);
  }
});

test('the author\'s value is text, never markup, and a 1.x line renders the deck', { skip }, async () => {
  const hostile = await boot('---\nmarp: true\nlfm: <img src=x onerror=alert(1)>\n---\n');
  assert.equal(hostile.document.querySelector('section img'), null);
  closeQuietly(hostile);
  const fine = await boot('---\nmarp: true\nlfm: 1.0\n---\n');
  assert.match(fine.document.querySelector('section').textContent, /Secret plan/);
  assert.equal(fine.document.querySelector('[data-lfm-refused]'), null);
  closeQuietly(fine);
});

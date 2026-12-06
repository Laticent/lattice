// The plain `.html` export carries only its deck's rules (engineering/decisions/2026-12-05-css-architecture.md §10
// item 5): the player's prune kernel runs on the finished page with a one-view connector, and its computed-style gate
// ships the full sheet on any difference. `--fluid` keeps the full sheet, because its runtime adds classes after load
// that the probe does not see. Both entries: source and the published bundle (dist/lattice.js, the npm bin).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { readStartMark } = require('../../../lib/core/export-shell-marks.js');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const BUNDLE = path.join(ROOT, 'dist', 'lattice.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lat-plain-prune-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const DECK = '# Quarterly review\n\nRevenue grew in every region.\n\n---\n\n## Regions\n\n| Region | Growth |\n|---|---|\n| North | 12% |\n| South | 9% |\n';

/** The rule count of the deck sheet: the largest `<style>` that is not the embedded-font block. */
function deckSheetRules(html) {
  const blocks = [...html.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/gi)].filter((b) => !/lattice-embedded-fonts/.test(b[1]));
  const sheet = blocks.reduce((a, b) => (b[2].length > a.length ? b[2] : a), '');
  return (sheet.match(/\{/g) || []).length;
}

function render(entry, args, name, env = {}) {
  const deck = path.join(tmp, `${name}.md`);
  fs.writeFileSync(deck, DECK);
  const out = path.join(tmp, `${name}.html`);
  const r = spawnSync(process.execPath, [entry, deck, out, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 240000, env: { ...process.env, ...env } });
  assert.equal(r.status, 0, r.stderr);
  return { html: fs.readFileSync(out, 'utf8'), stdout: r.stdout };
}

for (const [label, entry] of [['source', path.join(ROOT, 'lattice.js')], ['the published bundle', BUNDLE]]) {
  const slug = label.replace(/\W+/g, '-');
  test(`${label}: a plain .html keeps only the deck's rules`, () => {
    assert.ok(fs.existsSync(entry), `${entry} is missing: run \`npm run build\``);
    const { html, stdout } = render(entry, [], `${slug}-plain`);
    assert.match(stdout, /pruned unused CSS: \d+\/\d+ rules kept/, 'the run reports the prune');
    const rules = deckSheetRules(html);
    assert.ok(rules < 1500, `${rules} rules in the deck sheet; the full sheet carries about 5,800`);
  });

  // The page's overflow watcher writes `.overflow`, `.clip-marked`, `.illegible` and `data-lattice-overflow-marker` after its fonts settle,
  // and the prune probes at DOMContentLoaded, so their rules must survive whatever the probe saw
  // (lib/export/player-prune.js OVERFLOW_WATCH_SAFELIST). This deck overflows nowhere, so the probe never sees the
  // classes: before the keep list the reader's "Content clipped" tab lost its rules on every such export.
  test(`${label}: a plain .html keeps the overflow watcher's rules though no slide carries its classes yet`, () => {
    const { html } = render(entry, [], `${slug}-watcher`);
    assert.doesNotMatch(html, /class="[^"]*\bclip-marked\b|<section[^>]*data-lattice-overflow-marker/, 'witness: no slide is marked in the markup');
    const blocks = [...html.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/gi)].filter((b) => !/lattice-embedded-fonts/.test(b[1]));
    const sheet = blocks.reduce((a, b) => (b[2].length > a.length ? b[2] : a), '');
    // Selectors that NEED the class: a `:not(.clip-marked)` rule matches an unmarked slide, so it survives either way.
    const selectors = [...sheet.matchAll(/([^{}]+)\{/g)].flatMap((m) => m[1].split(','));
    for (const mark of ['.overflow', '.clip-marked', '.illegible', '[data-lattice-overflow-marker']) {
      const esc = mark.replace(/[.[\]]/g, (c) => `\\${c}`);
      const needs = new RegExp(`(?<!:not\\()${esc}(?![\\w-])`);
      assert.ok(selectors.some((s) => needs.test(s)), `the trimmed sheet dropped every rule that needs ${mark}`);
    }
  });

  test(`${label}: --fluid keeps the full sheet`, () => {
    const { html } = render(entry, ['--fluid'], `${slug}-fluid`);
    const rules = deckSheetRules(html);
    assert.ok(rules > 4000, `${rules} rules: --fluid's runtime adds classes the prune cannot see, so it must not prune`);
  });

  // The tools that swap or measure the whole sheet (tools/conformance-render.js's palette sweep) opt out.
  test(`${label}: LATTICE_CSS_TRIM=off keeps the full sheet and its sentinels`, () => {
    const { html, stdout } = render(entry, [], `${slug}-untrimmed`, { LATTICE_CSS_TRIM: 'off' });
    assert.doesNotMatch(stdout, /pruned unused CSS/, 'the opt-out still ran the trim');
    const rules = deckSheetRules(html);
    assert.ok(rules > 4000, `${rules} rules: the opt-out must ship the whole sheet`);
    assert.ok(readStartMark(html), 'the sheet sentinel must survive, for palette-sweep');
  });
}

// `lattice css` (lib/cli/css.mjs): the exact CSS one deck uses, from the plain `.html` export's own prune
// (engineering/decisions/2026-12-12-lente-deck-facts.md §5; slice F5). That prune's computed-style gate, full sheet
// against pruned, is test/integration/export/plain-html-prune.test.js; this file holds the download to what it keeps.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { deckCss, pageStyles } from '../../../lib/cli/css.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const DECK = path.join(ROOT, 'test/fixtures/facts/decks/settings-and-lenses.md');
const CLI = path.join(ROOT, 'lib/cli/css.mjs');
const ACCENT = /--accent:\s*light-dark\(var\(--brand-accent\),\s*(#[0-9A-Fa-f]{6})\)/.exec(fs.readFileSync(path.join(ROOT, 'palettes/cuoio/cuoio.css'), 'utf8'))[1];

describe('lattice css: the exact sheet of a deck (§5)', () => {
  const pruned = deckCss(DECK);
  it('keeps a fraction of the sheet, and says how many rules it kept', () => {
    const full = deckCss(DECK, { env: { ...process.env, LATTICE_CSS_TRIM: 'off' } });
    assert.match(pruned.rules, /^\d+\/\d+ rules kept/);
    assert.ok(pruned.css.length * 5 < full.css.length, `${pruned.css.length} pruned against ${full.css.length} full`);
    assert.ok(/\.kpi\b/.test(pruned.css), 'the kpi slide keeps its component rules');
  });
  it('carries a non-default theme: the deck\'s cuoio tokens are in the sheet (§5\'s open question)', () => {
    assert.ok(pruned.css.toUpperCase().includes(ACCENT.toUpperCase()), `cuoio's accent ${ACCENT}`);
  });
  it('leaves the fonts out unless asked, and adds the faces the deck uses with --fonts', () => {
    assert.equal(/@font-face/.test(pruned.css), false);
    assert.ok(/@font-face/.test(deckCss(DECK, { fonts: true }).css));
  });
  it('the command writes the same sheet; --lens refuses a lens no one approved', () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'css-cli-')), 'deck.css');
    const r = spawnSync(process.execPath, [CLI, DECK, '-o', out], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(fs.readFileSync(out, 'utf8'), pruned.css);
    const lens = spawnSync(process.execPath, [CLI, DECK, '--lens', 'exec'], { encoding: 'utf8' });
    assert.equal(lens.status, 1);
    assert.match(lens.stderr, /never been approved/);
  });
  it('--lens gives one approved lens its own sheet, no larger than the deck\'s', () => {
    const deck = path.join(ROOT, 'examples/lens-export.md');
    const rules = (s) => Number(/^(\d+)\//.exec(s)[1]);
    const lens = deckCss(deck, { lens: 'board' });
    const whole = deckCss(deck);
    assert.ok(rules(lens.rules) <= rules(whole.rules), `${lens.rules} against ${whole.rules}`);
    assert.ok(lens.css.length > 0);
  });
  it('reads every stylesheet of a page through the spine reader, ids included', () => {
    assert.deepEqual(pageStyles('<head><style id="a">x{}</style><style>y{}</style></head>'), [
      { id: 'a', css: 'x{}' },
      { id: '', css: 'y{}' },
    ]);
  });
});

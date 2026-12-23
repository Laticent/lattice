/**
 * Unit: the `status-shape:` register resolver (lib/core/resolve-status-shape.js).
 *
 * Pure mapping from the deck front-matter `status-shape:` value (the tone-marker SHAPE —
 * stripe / edge / glow) to the `tone-<style>` class token the three render paths append
 * to every section. Orthogonal to the SEMANTIC tone (`tone-pass`/`tone-warn`/…, which
 * sets the color): this sets the shape. All three tone styles are box-shadow-shaped, so
 * they never collide with the state `::before` or the pagination `::after`.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  STATUS_SHAPE_NAMES,
  STATUS_SHAPE_TOKENS,
  readFrontMatterStatusShape,
  isKnownStatusShape,
  statusShapeClass,
  statusShapeClassFromSource,
} = require('../../../lib/core/resolve-status-shape');

describe('resolve-status-shape', () => {
  test('statusShapeClass maps each known name to its class token', () => {
    assert.equal(statusShapeClass('stripe'), 'tone-stripe');
    assert.equal(statusShapeClass('edge'), 'tone-edge');
    assert.equal(statusShapeClass('glow'), 'tone-glow');
  });

  test('omitted / unrecognized resolve to no class', () => {
    assert.equal(statusShapeClass(''), '');
    assert.equal(statusShapeClass('   '), '');
    assert.equal(statusShapeClass('stripee'), '', 'typo → no class (deck-lint flags it)');
    assert.equal(statusShapeClass(undefined), '');
    assert.equal(statusShapeClass(null), '');
  });

  test('value is case- and whitespace-insensitive', () => {
    assert.equal(statusShapeClass('  Edge  '), 'tone-edge');
    assert.equal(statusShapeClass('GLOW'), 'tone-glow');
  });

  test('isKnownStatusShape recognizes the register names only', () => {
    assert.ok(isKnownStatusShape('stripe'));
    assert.ok(isKnownStatusShape('glow'));
    assert.ok(!isKnownStatusShape('stripee'));
    // The SEMANTIC tone words are NOT tone styles — the two axes are orthogonal.
    assert.ok(!isKnownStatusShape('pass'));
    assert.ok(!isKnownStatusShape(''));
    assert.ok(!isKnownStatusShape(undefined));
  });

  test('STATUS_SHAPE_NAMES / STATUS_SHAPE_TOKENS list exactly the three shapes', () => {
    assert.deepEqual([...STATUS_SHAPE_NAMES], ['stripe', 'edge', 'glow']);
    assert.deepEqual([...STATUS_SHAPE_TOKENS], ['tone-stripe', 'tone-edge', 'tone-glow']);
  });

  test('readFrontMatterStatusShape extracts the value from the front-matter block only', () => {
    const md = '---\nmarp: true\nstatus-shape: edge\n---\n\n# H\n\n`status-shape: not-this` in body\n';
    assert.equal(readFrontMatterStatusShape(md), 'edge');
    assert.equal(statusShapeClassFromSource(md), 'tone-edge');
  });

  test('readFrontMatterStatusShape accepts quotes and returns null when absent', () => {
    assert.equal(readFrontMatterStatusShape('---\nstatus-shape: "glow"\n---\n'), 'glow');
    assert.equal(readFrontMatterStatusShape("---\nstatus-shape: 'stripe'\n---\n"), 'stripe');
    assert.equal(readFrontMatterStatusShape('---\npalette: carta\n---\n'), null);
    assert.equal(readFrontMatterStatusShape(''), null);
  });

  // Rot-guard: every tone style token must have a real CSS rule in base.variants.css.
  test('every tone style token resolves to a real CSS rule in base.variants.css', () => {
    const css = fs.readFileSync(path.join(__dirname, '../../../lib/base/base.variants.css'), 'utf8');
    for (const cls of STATUS_SHAPE_TOKENS) {
      assert.ok(new RegExp(`\\.${cls}\\b`).test(css), `${cls} is registered but base.variants.css has no rule`);
    }
  });

  // `status-shape: edge` RECOLORS the spectrum (border-top), it does NOT paint a separate top
  // box-shadow band that would fight the brand bar (the Respect+Recolor decision,
  // 2026-07-03 §9). Guard the mechanism so a refactor can't silently reintroduce the band.
  test('tone-edge recolors the spectrum border, gated on a semantic tone', () => {
    const css = fs.readFileSync(path.join(__dirname, '../../../lib/base/base.variants.css'), 'utf8');
    const rule = css.match(/section:is\([^)]*\)\.tone-edge[^{]*\{[^}]*\}/);
    assert.ok(rule, 'tone-edge should be gated on a semantic tone via section:is(...).tone-edge');
    assert.match(rule[0], /border-top:[^;]*var\(--tone-color\)/, 'tone-edge should recolor the top border with --tone-color');
    assert.match(rule[0], /border-image:\s*none/, 'tone-edge should clear the spectrum border-image');
    assert.match(rule[0], /--tone-rail:\s*0 0 transparent/, 'tone-edge should suppress the box-shadow band');
  });
});

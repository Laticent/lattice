/**
 * The theme-alone gate: every theme meets every pair in the theme contract, in both modes.
 *
 * lib/theme/contract.js is the one list of (ink, ground, bar) pairs a theme promises. This scores
 * all of it on every shipped theme, light and dark, with the engine's own resolver
 * (tools/composed-contrast.js `mergedVars` + `evalSurface`: base defaults under the palette chain,
 * light-dark() arms, color-mix, translucent inks composited over their ground). Both modes, for every
 * theme, as composed-contrast does: a light-pinned palette still has a reachable dark face (a per-slide
 * `_class: dark`, the player toggle; themes/a11y-base/a11y-base.css explains how). contrast-audit scores
 * each theme's default side only; this is the both-modes half, and it replaces the indaco + cuoio
 * subset contrast.test.js used to carry for the categorical and card-tag pairs.
 *
 * A RATCHET. The misses that ship today are frozen in theme-contract.baseline.json with the ratio each
 * measured; a new miss fails, a frozen miss that gets worse fails, and so does an entry that no longer misses. It must be able to fail: the last test feeds it a
 * palette that breaks one pair and expects that pair, and only that pair, back. Design: engineering/decisions/2026-11-29-check-the-seam.md §6 (T1).
 */
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { contractPairs, FAMILIES, SURFACE_PAIRS } = require('../../../lib/theme/contract.js');
const cc = require('../../../tools/composed-contrast.js');
const FROZEN = require('./theme-contract.baseline.json').known; // key → the ratio it measured, a floor
const KNOWN = new Set(Object.keys(FROZEN));

/** The pairs of one resolved palette that miss their bar (or do not resolve): [{ink, ground, why}]. */
function misses(vars, isDark) {
  const out = [];
  for (const [ink, ground, , bar] of contractPairs()) {
    const r = cc.evalSurface(vars, { base: `--${ground}`, groups: [], ink: `var(--${ink})` }, isDark);
    if (!r) out.push({ ink, ground, ratio: 0, why: `${ink} on ${ground}: does not resolve` });
    else if (r.ratio < bar) out.push({ ink, ground, ratio: r.ratio, why: `${ink} on ${ground}: ${r.ratio.toFixed(2)}:1 < ${bar}` });
  }
  return out;
}

const key = (theme, mode, m) => `${theme}|${mode}|${m.ink}|${m.ground}`;

describe('theme contract: every theme, both modes', () => {
  const themes = cc.listAllThemes();

  test('there are themes to score, and the contract is not empty', () => {
    assert.ok(themes.length >= 30, `only ${themes.length} themes found`);
    assert.ok(SURFACE_PAIRS.length >= 20 && FAMILIES.length >= 3);
  });

  for (const theme of themes) {
    for (const [mode, isDark] of cc.MODES) {
      test(`${theme} (${mode}) meets every contract pair it met before`, () => {
        const found = misses(cc.mergedVars(theme), isDark);
        const fresh = found.filter((m) => !KNOWN.has(key(theme, mode, m)));
        assert.deepEqual(fresh.map((m) => m.why), [], `${theme} (${mode}) breaks the theme contract`);
        // A frozen miss may improve, never get worse: its measured ratio is a floor.
        const worse = found.filter((m) => KNOWN.has(key(theme, mode, m)) && m.ratio < FROZEN[key(theme, mode, m)]);
        assert.deepEqual(worse.map((m) => `${m.why} (frozen at ${FROZEN[key(theme, mode, m)]})`), [], `${theme} (${mode}): a frozen miss got worse`);
      });
    }
  }

  test('every frozen miss still misses: a fixed pair deletes its baseline line', () => {
    const now = new Set();
    for (const theme of themes) for (const [mode, isDark] of cc.MODES) for (const m of misses(cc.mergedVars(theme), isDark)) now.add(key(theme, mode, m));
    assert.deepEqual([...KNOWN].filter((k) => !now.has(k)), [], 'stale entries in theme-contract.baseline.json');
  });

  test('a graphic pair carries the 3:1 bar and is marked graphic, so the seam gate can refuse it as text', () => {
    const graphic = contractPairs().filter((p) => p[4] === 'graphic');
    assert.ok(graphic.some(([ink, ground]) => ink === 'cat-1-mark' && ground === 'bg'));
    assert.ok(graphic.every((p) => p[3] < 4.5));
    assert.ok(contractPairs().filter((p) => p[4] === 'text').every((p) => p[3] >= 4.5));
  });

  test('the failing arm: a palette that breaks one pair is caught, and only that pair', () => {
    const vars = { ...cc.mergedVars('indaco') };
    vars['text-label'] = vars.bg; // label ink identical to the canvas: 1:1
    const found = misses(vars, false).map((m) => m.why);
    assert.ok(found.some((m) => m.startsWith('text-label on bg:')), found.join('\n'));
    assert.ok(found.every((m) => m.startsWith('text-label on ')), `unexpected misses:\n${found.join('\n')}`);
  });
});

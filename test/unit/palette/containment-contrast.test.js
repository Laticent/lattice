/**
 * Unit: the containment tier is legible in every theme, in both schemes.
 *
 * WHY THIS GATE EXISTS. `--mermaid-container` shipped in the 91-token contract with
 * ZERO readers for its whole life — every theme author curated it and nothing
 * rendered it. The moment #1311 pointed Mermaid's `clusterBkg` at it, two latent
 * defects surfaced at once:
 *
 *   - onyx's dark arms were `#020202` / `#0B0B0B` — a 2/255 "step up" from its
 *     `#000000` canvas. The subgraph box was invisible (1.01:1), and so was it on
 *     the four a11y palettes that `@import` onyx.
 *   - The box was outlined in `--mermaid-stroke`, a flat saturated DARK hex that
 *     does not flip with color-scheme. On a light container it reads 8-18:1; on a
 *     dark one it is dark-on-dark. No edge of a dark cluster box reached 3:1 in
 *     12 of the 14 themes.
 *
 * Neither was caught by anything, because "the token is declared" was the only
 * thing under test (`token-parity`). Declaring a color is not the same as it
 * being usable. This asserts the tier is actually READABLE:
 *
 *   ink  >= 4.5:1 on the surface it sits on   — WCAG 1.4.3, it is label text
 *   edge >= 3.0:1 on the fill it outlines     — WCAG 1.4.11, the box boundary
 *                                               carries the GROUPING semantic;
 *                                               lose it and the diagram's
 *                                               structure is unreadable
 *
 * The fill itself is deliberately low-contrast against the canvas (it is a
 * surface, not an accent), which is exactly why the EDGE has to carry
 * perceivability and is gated instead.
 *
 * Both schemes are checked because `light-dark()` means one token is two colors
 * and a theme can be correct on one arm and broken on the other — which is
 * precisely how onyx shipped.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveTokenExpr } = require('../../../lib/core/resolve-token-expr');
const { baseThemeNames } = require('../../helpers/palette');

const ROOT = path.join(__dirname, '..', '..', '..');

// The base themes — every other palette (`*-dark`, the a11y family) reaches
// these through `@import`, so fixing a base fixes its dependants.
const THEMES = baseThemeNames();

// ink-on-surface is body-size label text; edge-on-fill is a graphical object.
const AA_TEXT = 4.5;
const AA_NON_TEXT = 3.0;

/** Raw `:root` token map — mirrors the emulator's own extraction. */
function rawRootVars(css) {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const vars = {};
  for (const block of stripped.match(/:root\s*\{[^}]*\}/g) || []) {
    for (const decl of block.match(/--[a-z0-9-]+\s*:\s*[^;}]+/gi) || []) {
      const m = decl.match(/--([a-z0-9-]+)\s*:\s*(.+)$/i);
      if (m) vars[m[1]] = m[2].trim();
    }
  }
  return vars;
}

function toRgb(value) {
  let h = String(value).trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

/**
 * `toRgb` answers null for anything that isn't a hex triplet — a token left as a
 * raw `color-mix()`, an unresolved `var()`, a typo. Going straight into the
 * luminance math would throw a TypeError naming nothing; this fails as an
 * assertion that names the token instead.
 */
function rgbOrFail(value, what) {
  const rgb = toRgb(value);
  assert.ok(rgb, `${what} did not resolve to a hex color (got ${JSON.stringify(value)})`);
  return rgb;
}

function relativeLuminance(rgb) {
  const a = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
}

function contrast(a, b) {
  const [ra, rb] = [rgbOrFail(a, 'foreground'), rgbOrFail(b, 'background')];
  const [hi, lo] = [relativeLuminance(ra), relativeLuminance(rb)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `rgba(r,g,b,a)` over an opaque hex, as the browser paints it (sRGB source-over); a hex passes through. */
function composite(value, belowHex) {
  const m = String(value).match(/^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/);
  if (!m) return value;
  const a = Number(m[4]);
  const under = rgbOrFail(belowHex, 'the surface under a wash');
  return `#${[1, 2, 3].map((i, k) => Math.round(Number(m[i]) * a + under[k] * (1 - a)).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The stroke each containment depth PAINTS, read off what ships. Depth 1 is a box on the page; depth 2
 * is a box one wash in (a nested flowchart or class cluster, a state composite's body, a nested composite),
 * which stands for every deeper one too. A rule that is missing fails here, by name.
 */
const PAINTED_EDGES = (() => {
  const { MERMAID_VAR_MAP } = require('../../../lib/plugins/mermaid/shared/mermaid-theme-map');
  const css = fs.readFileSync(path.join(ROOT, 'lib', 'plugins', 'mermaid', 'mermaid.styles.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  // The token a stylesheet rule strokes with, for the rule whose selector contains `needle`.
  const strokeOf = (needle) => {
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!m[1].includes(needle)) continue;
      const s = /(?:^|;)\s*stroke\s*:\s*var\(--([\w-]+)\)/.exec(m[2]);
      if (s) return s[1];
    }
    assert.fail(`mermaid.styles.css has no rule stroking \`${needle}\`: that depth paints Mermaid's default edge`);
  };
  return [
    { where: 'a flowchart or class cluster', depth: 1, token: MERMAID_VAR_MAP.clusterBorder.var },
    { where: 'a state composite title band', depth: 1, token: MERMAID_VAR_MAP.nodeBorder.var },
    { where: 'a nested cluster', depth: 2, token: strokeOf('g.cluster[data-lattice-nested]') },
    { where: 'a state composite body', depth: 2, token: strokeOf('.statediagram-cluster rect.inner') },
    { where: 'a nested state composite', depth: 2, token: strokeOf('~ g.nodes .statediagram-cluster rect') },
  ];
})();

const BASE_VARS = rawRootVars(fs.readFileSync(path.join(ROOT, 'dist', 'lattice.css'), 'utf8'));

/** Every containment token in `theme`, resolved for one color scheme. */
function resolveTier(theme, isDark) {
  const themeCss = fs.readFileSync(path.join(ROOT, 'palettes', theme, `${theme}.css`), 'utf8');
  const vars = { ...BASE_VARS, ...rawRootVars(themeCss) };
  const get = (token) => {
    assert.ok(vars[token], `palettes/${theme}/${theme}.css does not define --${token}`);
    return resolveTokenExpr(vars[token], vars, isDark);
  };
  // Both rungs are a see-through wash (`rgba`) since token system 1.0 (#3562): a cluster over the
  // page, a nested one over its parent. Every pair below is measured on the COLOR A VIEWER SEES, so each
  // wash is composited over what is under it first: the container over --bg, the sub-container over the
  // composited container. An opaque value passes through unchanged.
  const canvas = resolveTokenExpr(vars.bg, vars, isDark);
  const container = composite(get('mermaid-container'), canvas);
  return {
    container,
    subcontainer: composite(get('mermaid-subcontainer'), container),
    containerEdge: get('mermaid-container-edge'),
    subcontainerEdge: get('mermaid-subcontainer-edge'),
    onContainer: get('mermaid-on-container'),
    onSubcontainer: get('mermaid-on-subcontainer'),
  };
}

describe('containment-contrast', () => {
  for (const theme of THEMES) {
    for (const isDark of [false, true]) {
      const scheme = isDark ? 'dark' : 'light';

      test(`${theme} / ${scheme}: label ink clears AA on both containment rungs`, () => {
        const t = resolveTier(theme, isDark);
        const onContainer = contrast(t.onContainer, t.container);
        const onSub = contrast(t.onSubcontainer, t.subcontainer);
        assert.ok(onContainer >= AA_TEXT,
          `--mermaid-on-container ${t.onContainer} on --mermaid-container ${t.container} is ${onContainer.toFixed(2)}:1, needs ${AA_TEXT}`);
        assert.ok(onSub >= AA_TEXT,
          `--mermaid-on-subcontainer ${t.onSubcontainer} on --mermaid-subcontainer ${t.subcontainer} is ${onSub.toFixed(2)}:1, needs ${AA_TEXT}`);
      });

      test(`${theme} / ${scheme}: a kanban ticket's ink clears AA on its card`, () => {
        const themeCss = fs.readFileSync(path.join(ROOT, 'palettes', theme, `${theme}.css`), 'utf8');
        const vars = { ...BASE_VARS, ...rawRootVars(themeCss) };
        const get = (token) => resolveTokenExpr(vars[token], vars, isDark);
        const ratio = contrast(get('mermaid-on-ticket'), get('mermaid-ticket'));
        assert.ok(ratio >= AA_TEXT, `--mermaid-on-ticket on --mermaid-ticket is ${ratio.toFixed(2)}:1, needs ${AA_TEXT}`);
      });

      test(`${theme} / ${scheme}: every depth's PAINTED edge is perceivable on the fill under it`, () => {
        // Measured on the stroke each depth actually paints, read off the shipped map and stylesheet,
        // not on the token named for the job: Mermaid strokes every `.cluster rect` with `clusterBorder`
        // and every state-composite rect with `stateBorder`/`nodeBorder`, so a sub-container token that
        // no rule paints is a promise nobody keeps (the checker's finding, 2026-12-04).
        const t = resolveTier(theme, isDark);
        const themeCss = fs.readFileSync(path.join(ROOT, 'palettes', theme, `${theme}.css`), 'utf8');
        const vars = { ...BASE_VARS, ...rawRootVars(themeCss) };
        const get = (token) => resolveTokenExpr(vars[token], vars, isDark);
        for (const { where, depth, token } of PAINTED_EDGES) {
          const fill = depth === 1 ? t.container : t.subcontainer;
          const ratio = contrast(get(token), fill);
          assert.ok(ratio >= AA_NON_TEXT, `${where} (depth ${depth}) paints --${token} ${get(token)} on ${fill}: ${ratio.toFixed(2)}:1, needs ${AA_NON_TEXT}`);
        }
      });

      test(`${theme} / ${scheme}: the box edge is perceivable against the fill it outlines`, () => {
        // The fill is deliberately a barely-there step from the canvas, so the
        // EDGE is what makes the grouping readable. This is the assertion that
        // would have caught `--mermaid-stroke` going dark-on-dark.
        const t = resolveTier(theme, isDark);
        const edge = contrast(t.containerEdge, t.container);
        const subEdge = contrast(t.subcontainerEdge, t.subcontainer);
        assert.ok(edge >= AA_NON_TEXT,
          `--mermaid-container-edge ${t.containerEdge} on --mermaid-container ${t.container} is ${edge.toFixed(2)}:1, needs ${AA_NON_TEXT}`);
        assert.ok(subEdge >= AA_NON_TEXT,
          `--mermaid-subcontainer-edge ${t.subcontainerEdge} on --mermaid-subcontainer ${t.subcontainer} is ${subEdge.toFixed(2)}:1, needs ${AA_NON_TEXT}`);
      });
    }
  }

  // A kanban ticket is not on this ladder: it is an opaque `--mermaid-ticket` card on a category column (gated below).
  test('the ladder is monotonic — the second rung never steps back toward the canvas', () => {
    // The tier's doc comment promises "a monotonic luminance ladder away from the
    // canvas". Direction is NOT asserted as light-steps-down / dark-steps-up:
    // that reads the deck, not the token, and two themes break the shortcut —
    // concrete's light canvas is a mid gray (#B8B8B5) and carbone is dark-canvas
    // on BOTH arms. What must hold regardless is that the two rungs move the same
    // way: a subcontainer stepping back toward the canvas inverts the nesting cue
    // and reads as a box floating above its own parent. (Perceptibility is the
    // edge gate's job above — the fill is meant to be subtle, so a small step is
    // fine as long as the boundary carries.)
    for (const theme of THEMES) {
      for (const isDark of [false, true]) {
        const scheme = isDark ? 'dark' : 'light';
        const t = resolveTier(theme, isDark);
        const vars = { ...BASE_VARS, ...rawRootVars(fs.readFileSync(path.join(ROOT, 'palettes', theme, `${theme}.css`), 'utf8')) };
        const canvas = resolveTokenExpr(vars.bg, vars, isDark);
        const [lc, l1, l2] = [
          [canvas, `${theme}/${scheme} --bg`],
          [t.container, `${theme}/${scheme} --mermaid-container`],
          [t.subcontainer, `${theme}/${scheme} --mermaid-subcontainer`],
        ].map(([c, what]) => relativeLuminance(rgbOrFail(c, what)));
        assert.notEqual(l1, lc,
          `${theme}/${scheme}: --mermaid-container ${t.container} is the canvas ${canvas} — no ladder at all`);
        assert.ok((l1 - lc) * (l2 - l1) > 0,
          `${theme}/${scheme}: --mermaid-subcontainer ${t.subcontainer} steps back toward the canvas `
          + `(canvas ${canvas} → container ${t.container} → sub ${t.subcontainer})`);
      }
    }
  });
});

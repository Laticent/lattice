/**
 * Unit: WCAG contrast on every shipped palette.
 *
 * Asserts AA (4.5:1) for the band/text pairs and the heading/canvas pairs
 * defined by each canonical palette. WCAG 2.x sRGB luminance formula:
 *
 *   1. Convert hex → sRGB → linearized channel (piecewise gamma).
 *   2. L = 0.2126·R + 0.7152·G + 0.0722·B.
 *   3. Contrast = (L_lighter + 0.05) / (L_darker + 0.05).
 *
 * Light-mode and dark-mode are tested separately by parsing each palette
 * twice (light-dark() resolution flips on the second pass). The test runs
 * against indaco + cuoio as representative curated palettes. NOTE: many themes
 * override --on-cat-edge / --cat-N-edge (per-theme tag inks), so they are NOT
 * covered by the indaco run — their categorical contrast is gated across ALL
 * shipped themes by checkCatContrast (tools/check-ownership.js, via build:check),
 * and the all-theme slide-surface pairs by theme-surface-aa.test.js.
 *
 * If a test fails: a palette tweak put a text token below 4.5:1 on its
 * paired surface. Either lift the text (darker on light surface, lighter
 * on dark) or lift the surface; do NOT lower the bar.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('fs');
const path   = require('path');
// The WCAG sRGB luminance + contrast predicate lives in lib/core/color.js so
// the Theme Studio's live meter and contrast-aware derivation reuse THIS gate's
// exact maths instead of a drifting copy. (Same functions, extracted; the
// formula comment above documents what they compute.)
const { contrastRatio } = require('../../../lib/core/color.js');

describe('contrast', () => {
  // ── Palette parser with light/dark mode awareness ───────────────────────
  // Same shape as test/helpers/palette.js's parsePaletteVars but accepts a
  // `mode` argument so we can resolve light-dark() to either side and run
  // contrast assertions for both deck-wide modes.
  function parsePaletteVars(content, mode = 'light') {
    const stripped = content.replace(/\/\*[\s\S]*?\*\//g, '');
    const vars = {};
    const rootBlocks = stripped.match(/:root\s*\{[^}]*\}/g) || [];
    for (const block of rootBlocks) {
      const decls = block.match(/--[a-z0-9-]+\s*:\s*[^;}]+/gi) || [];
      for (const d of decls) {
        const m = d.match(/--([a-z0-9-]+)\s*:\s*(.+)$/i);
        if (m) vars[m[1]] = m[2].trim();
      }
    }
    for (const k of Object.keys(vars)) {
      const ld = vars[k].match(/^light-dark\(\s*([^,]+?)\s*,\s*(.+?)\s*\)$/i);
      if (ld) vars[k] = mode === 'dark' ? ld[2] : ld[1];
    }
    for (let pass = 0; pass < 8; pass++) {
      let changed = false;
      for (const k of Object.keys(vars)) {
        const ref = vars[k].match(/^var\(--([a-z0-9-]+)\)$/i);
        if (ref && vars[ref[1]] && vars[ref[1]] !== vars[k]) {
          vars[k] = vars[ref[1]];
          changed = true;
        }
      }
      if (!changed) break;
    }
    return vars;
  }

  function loadPaletteWithImports(name, mode) {
    const rootDir = path.join(__dirname, '..', '..', '..');
    const themesDir = path.join(rootDir, 'palettes');
    const seen = new Set();
    let combined = '';
    function walk(file) {
      if (seen.has(file)) return;
      seen.add(file);
      if (!fs.existsSync(file)) return;
      const content = fs.readFileSync(file, 'utf8');
      const importRe = /@import\s+["']?([A-Za-z0-9_-]+)["']?\s*;/g;
      let m;
      while ((m = importRe.exec(content)) !== null) {
        if (m[1] === 'lattice-diagram') continue;
        // Resolve `lattice` to the engine's own CSS for the universal
        // semantic palette defaults; theme @imports of sibling palettes
        // resolve under palettes/.
        const target = m[1] === 'lattice'
          ? path.join(rootDir, 'dist', 'lattice.css')
          : path.join(themesDir, m[1], `${m[1]}.css`);
        walk(target);
      }
      combined += content + '\n';
    }
    walk(path.join(themesDir, name, `${name}.css`));
    return parsePaletteVars(combined, mode);
  }

  // ── WCAG sRGB luminance + contrast ratio ────────────────────────────────
  // hexToRgb / relativeLuminance / contrastRatio now come from
  // lib/core/color.js (imported at the top) — the single source the Theme
  // Studio shares. The values they produce are unchanged.

  // The categorical (--cat-N-pale / --on-cat-pale, --cat-N-edge / --on-cat-edge), card-tag and
  // --text-heading pairs this file once checked on indaco + cuoio are now part of the theme contract
  // (lib/palette/contract.js), scored on every theme in every declared mode by
  // test/unit/palette/theme-contract.test.js.
  const AA_THRESHOLD = 4.5;

  // ── Chrome on a dark bookend panel ──────────────────────────────────────
  // Title, closing and divider slides paint --bg-inverse and declare color-scheme: dark
  // (base.modifiers.css), so their header, footer and page number read the dark-scheme muted ink,
  // or a theme's --on-bg-inverse-muted when it sets one. That chrome is 15 px text and owes AA on the
  // panel. Indaco's panel (#003D66) is the lightest in the repo and its dark muted ink measured
  // 3.5:1 there before --on-bg-inverse-muted existed (found by tools/type-voice-audit.mjs, 2026-11-09).
  const paletteNames = fs.readdirSync(path.join(__dirname, '..', '..', '..', 'palettes'))
    .filter((d) => fs.existsSync(path.join(__dirname, '..', '..', '..', 'palettes', d, `${d}.css`)));
  // The token alone is not what renders: the rule in base.modifiers.css points the three chrome inks at it. Without
  // the rule the chrome reads --text-muted again, and the token test above would still pass.
  test('contrast: the bookend rule points header, footer and page number at --on-bg-inverse-muted', () => {
    const css = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'lib', 'base', 'base.modifiers.css'), 'utf8');
    // `cover-light` (the light cover, lib/core/resolve-cover-layout.js) is carved out inside the `:where()`, so the rule
    // still weighs (0,1,1); a light cover keeps the light canvas's own chrome ink.
    const at = css.indexOf('section:where(.title:not(.cover-light), .closing:not(.cover-light), .divider:not(.light)):not(.print) {');
    assert.ok(at >= 0, 'the bookend chrome rule is missing from base.modifiers.css');
    const body = css.slice(at, css.indexOf('}', at));
    for (const v of ['header', 'footer', 'pagination']) {
      assert.match(body, new RegExp(`--marp-slide-${v}-color:\\s*var\\(--on-bg-inverse-muted,`), `--marp-slide-${v}-color`);
    }
  });
  for (const name of paletteNames) {
    for (const mode of ['light', 'dark']) {
      test(`contrast: ${name} (${mode}) bookend chrome clears AA on --bg-inverse`, () => {
        const vars = loadPaletteWithImports(name, mode);
        const dark = loadPaletteWithImports(name, 'dark');
        const panel = vars['bg-inverse'];
        const ink = vars['on-bg-inverse-muted'] || dark['text-muted'];
        // A theme written in oklch() or color-mix() would slip past a skip, so a non-hex pair fails and asks for a resolver.
        assert.ok(panel && ink, `${name} (${mode}): no --bg-inverse or chrome ink to measure`);
        assert.ok(/^#[0-9a-f]{6}$/i.test(panel) && /^#[0-9a-f]{6}$/i.test(ink), `${name} (${mode}): ${panel} / ${ink} is not a plain hex pair; resolve it before measuring`);
        const ratio = contrastRatio(panel, ink);
        assert.ok(ratio >= AA_THRESHOLD, `${name} (${mode}): bookend chrome ${ink} on --bg-inverse ${panel} = ${ratio.toFixed(2)}:1, under ${AA_THRESHOLD}:1`);
      });
    }
  }

  // ── Print band — B&W-safe on white ──────────────────────────────────────
  // The universal --print-* band (base.tokens.css) is what a printed deck
  // resolves to (section.print). Every print text token must clear WCAG AA
  // against paper white, so "print is B&W-safe" is GATED, not hoped. The band
  // is theme-independent (universal), so one pass suffices; loaded via indaco →
  // @import lattice → dist/lattice.css, where the band lives.
  test('contrast: the print band clears AA on white', () => {
    const vars = loadPaletteWithImports('indaco', 'light');
    const white = vars['print-bg'];
    const failures = [];
    assert.equal(white, '#FFFFFF', 'print-bg is paper white');
    const check = (textKey, fillKey, fillVal) => {
      const text = vars[textKey];
      if (!text || !fillVal) { failures.push(`${textKey} or ${fillKey} undefined`); return; }
      const ratio = contrastRatio(fillVal, text);
      if (ratio < AA_THRESHOLD) failures.push(`--${textKey} (${text}) on --${fillKey} (${fillVal}) = ${ratio.toFixed(2)}:1`);
    };
    // Ink ramp + status on paper white.
    for (const t of ['print-text-heading', 'print-text-body', 'print-text-label', 'print-text-secondary', 'print-text-muted', 'print-pass', 'print-warn', 'print-fail']) {
      check(t, 'print-bg', white);
    }
    // On-fill ink on every categorical fill; on-mark ink on every mark (bars carry white).
    for (let i = 1; i <= 12; i++) {
      check('print-on-cat-pale', `print-cat-${i}-pale`, vars[`print-cat-${i}-pale`]);
      check('print-on-cat-edge', `print-cat-${i}-edge`, vars[`print-cat-${i}-edge`]);
    }
    check('print-on-accent', 'print-accent', vars['print-accent']);
    assert.deepEqual(failures, [], `Print band WCAG AA failures:\n  ${failures.join('\n  ')}`);
  });
});

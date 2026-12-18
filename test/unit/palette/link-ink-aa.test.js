/**
 * Unit gate: a link wears the inline accent ink and clears WCAG AA wherever it sits (followups.d/3517, retired by the
 * link-color change; engineering/decisions/2026-06-08-inline-code-contrast.md, addendum 2026-12-18).
 *
 * `section a` reads `var(--code-inline, var(--accent))` (lib/base/base.elements.css), the ink each theme tunes for the
 * inline code chip. Two things keep that honest:
 *   1. THE TOKENS. In every theme, light and dark, that ink clears 4.5:1 on the three surfaces a link meets in prose: the
 *      canvas, the card (`--bg-alt`) and the accent-soft panel (a key insight).
 *   2. THE ISLANDS. A dark rail or an accent cover rebinds the chip's ink (lib/base/base.modifiers.css). Every such rule
 *      must reach a link too, or the link keeps the canvas ink on a dark field: 1.20:1 on the split-panel rail, measured
 *      with tools/check-player-contrast.js on examples/link-color.md before this change.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { listAllThemes, paletteChainCss, parsePaletteVars } = require('../../../tools/contrast-audit.js');
const { contrastRatio } = require('../../../lib/core/color.js');

const ROOT = path.join(__dirname, '../../..');
const hex = (x) => typeof x === 'string' && /^#[0-9a-f]{3,8}$/i.test(x.trim());

test('the link ink clears AA on the canvas, the card and the accent-soft panel, in every theme and both modes', () => {
  const themes = listAllThemes();
  assert.ok(themes.length >= 30, `expected the full theme set, saw ${themes.length}`);
  const fails = [];
  const unresolved = [];
  let checks = 0;
  for (const t of themes) {
    for (const dark of [false, true]) {
      // `parsePaletteVars` resolves each `light-dark()` pair by the theme's own scheme; a `:root` that pins dark reads
      // the other side, as a `dark` slide or the player's toggle does.
      const v = parsePaletteVars(paletteChainCss(t) + (dark ? '\n:root{color-scheme:dark}' : ''));
      const ink = hex(v['code-inline']) ? v['code-inline'] : v.accent;
      for (const bg of ['bg', 'bg-alt', 'accent-soft']) {
        const where = `${t} ${dark ? 'dark' : 'light'} on --${bg}`;
        if (!hex(ink) || !hex(v[bg])) {
          unresolved.push(`${where}: ${ink} | ${v[bg]}`);
          continue;
        }
        checks++;
        const r = contrastRatio(ink, v[bg]);
        if (r < 4.5) fails.push(`${where}: ${ink} on ${v[bg]} = ${r.toFixed(2)}:1`);
      }
    }
  }
  assert.deepEqual(unresolved, [], 'a theme value the resolver could not read: extend it rather than skip the pair');
  assert.deepEqual(fails, [], `links below AA:\n  ${fails.join('\n  ')}`);
  assert.ok(checks >= 180, `expected every pair scored, saw ${checks}`);
});

test('a link reads the chip ink, and every rule that rebinds that ink on an island reaches links too', () => {
  const elements = fs.readFileSync(path.join(ROOT, 'lib/base/base.elements.css'), 'utf8');
  // A real link only (`:any-link`), never inside an SVG (a Mermaid `click` node), at (0,0,2) through `:where()`.
  assert.match(elements, /^section a:where\(:any-link\):not\(:where\(svg a\)\) \{[^}]*color:var\(--code-inline, var\(--accent\)\)[^}]*text-decoration-line:underline/m);
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.modifiers.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*--code-inline\s*:[^{}]*)\}/g)];
  assert.ok(rules.length >= 5, `expected the island rules, saw ${rules.length}`);
  const missing = [];
  for (const [, selectors] of rules) {
    for (const sel of selectors.split(/,(?![^()]*\))/).map((s) => s.trim()).filter(Boolean)) {
      // The print band sets the ink on the section itself, which a link inherits; an element-scoped rule must name `a`.
      // `code` as an ELEMENT (a class such as `.compare-code-cover` is not one), and a link named beside it either way.
      if (/(^|[\s>+~(,])code\b/.test(sel) && !/:is\((code, a|a, code)\)/.test(sel)) missing.push(sel);
    }
  }
  assert.deepEqual(missing, [], 'these rebind the chip ink for `code` only, so a link there keeps the canvas ink');
});

test('a component that inks prose in --on-accent on an accent fill hands links that ink too', () => {
  // The island rules above cover the six accent covers and split-panel's watermark rail. Any other block that sets
  // `color: var(--on-accent)` on an element sits on an `--accent` fill (inventory's takeaway band, list-steps' chevron),
  // so a link or chip there in the canvas ink would be accent on accent: 1.16:1 on indaco, 1.00:1 on its dark side.
  const COVERED = /-cover\b|\.split-panel\.watermark/;
  const missing = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name.endsWith('.css')) {
        const css = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
          if (!/(?<![-\w])color\s*:\s*var\(--on-accent\)/.test(body) || /--code-inline\s*:/.test(body)) continue;
          if (/::|:(before|after|marker)\b/.test(sel) || COVERED.test(sel)) continue;
          missing.push(`${path.relative(ROOT, f)}: ${sel.trim().replace(/\s+/g, ' ')}`);
        }
      }
    }
  };
  walk(path.join(ROOT, 'lib/components'));
  assert.deepEqual(missing, [], 'these ink prose in --on-accent but leave --code-inline on the canvas ink');
});

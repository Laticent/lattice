/**
 * Unit gate: a link wears the palette's link roles and clears WCAG AA wherever it sits (the link-color change;
 * engineering/decisions/2026-06-08-inline-code-contrast.md, addendum 2026-12-18; the owner's events 76de4e43 and 21b4db0f).
 *
 * `section a` reads `--link`, and `--link-visited` once visited (lib/base/base.elements.css). Every shipped palette curates
 * both for light and dark (palettes/<name>/<name>.css). This file holds them to the owner's bar:
 *   1. AA. In every theme, light and dark, each color clears 4.5:1 on the canvas, the card (`--bg-alt`) and the
 *      accent-soft panel, and on the dark side also on `--bg-inverse`, the dark bookend panel (title, divider, closing),
 *      which flips to the dark scheme.
 *   2. VISITED IS NOT ONLY ANOTHER HUE. Its OKLab lightness differs from the link's by at least 0.06.
 *   3. NOT A STATUS COLOR. Each sits at least ΔE(OKLab) 0.045 from the palette's pass, warn, fail, info and mute colors,
 *      and links are underlined, which status text never is (the owner's events 5541a69c and b94172bb).
 *   4. THE ISLANDS. A dark rail, an accent cover or an accent fill rebinds the chip's ink; every such rule hands links
 *      the same ink, or a link there keeps the canvas color on a dark or accent field (1.00–1.20:1, measured).
 *   5. ON BRAND. Each hue sits within ±15° (OKLCH) of the brand hue: the accent's, or `--cat-1`'s where the accent is
 *      achromatic (onyx, ardesia, atelier, concrete). A palette whose accent and `--cat-1` are both achromatic (the
 *      accessibility palettes) has no brand hue, so the band does not apply there.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { listAllThemes, paletteChainCss, parsePaletteVars } = require('../../../tools/contrast-audit.js');
const { contrastRatio, hexToOklab, hexToOklch } = require('../../../lib/core/color.js');

const ROOT = path.join(__dirname, '../../..');
const hex = (x) => typeof x === 'string' && /^#[0-9a-f]{3,8}$/i.test(x.trim());
const dE = (x, y) => {
  const p = hexToOklab(x);
  const q = hexToOklab(y);
  return Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);
};
// The brand hue: the accent's, or --cat-1's where the accent is achromatic (chroma under 0.03); null when both are.
const brandHue = (v) => {
  for (const k of ['accent', 'cat-1']) {
    if (!hex(v[k])) continue;
    const o = hexToOklch(v[k]);
    if (o.C >= 0.03) return o.h; // ardesia's --cat-1 sits at C 0.0498: still a brand hue
  }
  return null;
};
const hueGap = (h1, h2) => Math.abs(((h1 - h2 + 540) % 360) - 180);

test('--link and --link-visited clear AA, differ by lightness, and stay clear of the status colors, in every theme and mode', () => {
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
      const mode = `${t} ${dark ? 'dark' : 'light'}`;
      const link = v.link;
      const visited = v['link-visited'];
      if (!hex(link) || !hex(visited)) {
        unresolved.push(`${mode}: --link ${link} · --link-visited ${visited}`);
        continue;
      }
      for (const bg of dark ? ['bg', 'bg-alt', 'accent-soft', 'bg-inverse'] : ['bg', 'bg-alt', 'accent-soft']) {
        if (!hex(v[bg])) {
          unresolved.push(`${mode}: --${bg} ${v[bg]}`);
          continue;
        }
        for (const [name, ink] of [['link', link], ['link-visited', visited]]) {
          checks++;
          const r = contrastRatio(ink, v[bg]);
          if (r < 4.5) fails.push(`${mode}: --${name} ${ink} on --${bg} ${v[bg]} = ${r.toFixed(2)}:1`);
        }
      }
      // The brand as this mode draws it AND as the light side draws it: an accent can drift between modes (indaco's
      // moves 16°), and a dark-only variant reads only its dark accent. A link holds within the band of both.
      for (const brand of new Set([brandHue(v), brandHue(parsePaletteVars(paletteChainCss(t)))])) {
        if (brand == null) continue;
        for (const [name, ink] of [['link', link], ['link-visited', visited]]) {
          const g = hueGap(hexToOklch(ink).h, brand);
          if (g > 15) fails.push(`${mode}: --${name} ${ink} sits ${g.toFixed(1)}° off the brand hue ${brand.toFixed(1)}° (> 15°)`);
        }
      }
      const dL = Math.abs(hexToOklab(link).L - hexToOklab(visited).L);
      if (dL < 0.06) fails.push(`${mode}: --link-visited differs from --link by lightness ${dL.toFixed(3)} (< 0.06): hue alone`);
      for (const s of ['pass', 'warn', 'fail', 'info', 'mute']) {
        if (!hex(v[s])) continue;
        for (const [name, ink] of [['link', link], ['link-visited', visited]]) {
          const d = dE(ink, v[s]);
          if (d < 0.045) fails.push(`${mode}: --${name} ${ink} reads as --${s} ${v[s]} (ΔE ${d.toFixed(3)} < 0.045)`);
        }
      }
    }
  }
  assert.deepEqual(unresolved, [], 'a theme value the resolver could not read: extend it rather than skip the pair');
  assert.deepEqual(fails, [], `link colors off the bar:\n  ${fails.join('\n  ')}`);
  assert.ok(checks >= 400, `expected every pair scored, saw ${checks}`);
});

test('on the print band a link is ink: AA on every print surface, and the print remap reads the print link roles', () => {
  // Print is a third canvas (base.tokens.css, print band): every theme inherits it, and it never uses hue.
  const tokens = fs.readFileSync(path.join(ROOT, 'lib/base/base.tokens.css'), 'utf8');
  const val = (name) => (tokens.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{3,8})`)) || [])[1];
  const fails = [];
  for (const ink of ['print-link', 'print-link-visited']) {
    for (const bg of ['print-bg', 'print-bg-alt', 'print-accent-soft', 'print-bg-inverse']) {
      assert.ok(hex(val(ink)) && hex(val(bg)), `--${ink} and --${bg} are literal in the print band`);
      const r = contrastRatio(val(ink), val(bg));
      if (r < 4.5) fails.push(`--${ink} on --${bg} = ${r.toFixed(2)}:1`);
    }
  }
  assert.deepEqual(fails, []);
  const modifiers = fs.readFileSync(path.join(ROOT, 'lib/base/base.modifiers.css'), 'utf8');
  assert.match(modifiers, /--link: var\(--print-link\);\s*--link-visited: var\(--print-link-visited\);/);
});

test('a link reads the link roles, and every rule that rebinds the chip ink on an island hands links the same ink', () => {
  const elements = fs.readFileSync(path.join(ROOT, 'lib/base/base.elements.css'), 'utf8');
  // A real link only (`:any-link`), never inside an SVG (a Mermaid `click` node), at element specificity through `:where()`.
  assert.match(elements, /^section a:where\(:any-link\):not\(:where\(svg a\)\) \{[^}]*color:var\(--link\)[^}]*text-decoration-line:underline/m);
  // `:visited` bare: a browser never matches it inside `:where()`, `:is()` or `:not()`, so a scoped spelling would never paint.
  assert.match(elements, /^section a:visited \{[^}]*color:var\(--link-visited\)/m);
  assert.match(elements, /^section svg a:visited \{[^}]*color:inherit/m);
  const css = fs.readFileSync(path.join(ROOT, 'lib/base/base.modifiers.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*--code-inline\s*:[^{}]*)\}/g)];
  assert.ok(rules.length >= 5, `expected the island rules, saw ${rules.length}`);
  const missing = [];
  for (const [, selectors, body] of rules) {
    for (const sel of selectors.split(/,(?![^()]*\))/).map((s) => s.trim()).filter(Boolean)) {
      // `code` as an ELEMENT (a class such as `.compare-code-cover` is not one), and a link named beside it either way.
      if (/(^|[\s>+~(,])code\b/.test(sel) && !/:is\((code, a|a, code)\)/.test(sel)) missing.push(`${sel}: names code only`);
    }
    // A field's own ink: the link takes exactly the chip's ink. Only `divider.light` (chip back on the accent) and the
    // print band (its own link roles) differ.
    const own = /--code-inline\s*:\s*var\(--accent\)/.test(body) || /--print-link\b/.test(body);
    const takes = own
      ? /--link\s*:/.test(body) && /--link-visited\s*:/.test(body)
      : /--link\s*:\s*var\(--code-inline\)/.test(body) && /--link-visited\s*:\s*var\(--code-inline\)/.test(body);
    if (!takes) missing.push(`${selectors.trim().split('\n').pop()}: rebinds the chip ink but does not hand links the same ink`);
  }
  assert.deepEqual(missing, [], 'a link on these islands keeps the canvas color');
  // The print de-flood repaints an accent cover with the light --bg-inverse, so the --on-accent island must not apply
  // in print: a white link there read 1.18:1.
  assert.match(css, /\.lat-split-cover\):not\(\.print\) :is\(code, a\)/, 'the accent-cover island must skip print');
});

test('a component that inks prose on an accent fill or a status tint hands links that ink too', () => {
  // The island rules above cover the six accent covers and split-panel's watermark rail. Any other block that sets
  // `color: var(--on-accent)` on an element sits on an `--accent` fill (inventory's takeaway band, list-steps' chevron),
  // so a link or chip there in the canvas color would be accent on accent: 1.16:1 on indaco, 1.00:1 on its dark side.
  const COVERED = /\.(decision|compare-code|compare-split|list-tabular|split-panel|lat-split)-cover\b|\.split-panel\.watermark/;
  const handsLink = (body) => /--link\s*:/.test(body) && /--link-visited\s*:/.test(body);
  // Why a block owes links its ink and does not hand it over, or null when it is fine.
  const gap = (sel, body) => {
    // A block that rebinds the chip ink (image text) owes links that ink.
    if (/--code-inline\s*:/.test(body)) return handsLink(body) ? null : 'rebinds the chip ink but not the link';
    // A status tint (a redline insertion or deletion) under prose: the theme link is not measured there.
    const tinted = /background\s*:\s*var\(--(pass|fail|warn)-bg\)/.test(body) && /(?<![-\w])color\s*:/.test(body);
    if (tinted) return handsLink(body) ? null : 'inks prose on a status tint but not the link';
    // A block inking prose in --on-accent sits on an accent fill.
    if (!/(?<![-\w])color\s*:\s*var\(--on-accent\)/.test(body)) return null;
    if (/::|:(before|after|marker)\b/.test(sel) || COVERED.test(sel)) return null;
    return 'inks prose in --on-accent but not the chip and the link';
  };
  const missing = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.name.endsWith('.css')) {
        const css = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
          const why = gap(sel, body);
          if (why) missing.push(`${path.relative(ROOT, f)}: ${sel.trim().replace(/\s+/g, ' ')} ${why}`);
        }
      }
    }
  };
  walk(path.join(ROOT, 'lib/components'));
  assert.deepEqual(missing, [], 'these leave the chip or links on the canvas ink over a colored field');
});

test('the Office theme hyperlink slots carry the link tokens', () => {
  const { OFFICE_PALETTE } = require('../../../lib/core/office-export-policy');
  assert.equal(OFFICE_PALETTE.hlink, 'var(--link)');
  assert.equal(OFFICE_PALETTE.folHlink, 'var(--link-visited)');
});

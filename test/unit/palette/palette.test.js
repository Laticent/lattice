/**
 * Unit: palette resolution.
 *
 * Every palette must define the categorical cycle (--cN-light/--cN-dark
 * for N=1..12) and the structural diagram tokens (stroke, line, state,
 * note, error) consumed by the renderer bridges and the
 * palette-blind overrides in lattice-diagram.css.
 *
 * test/unit/mermaid-var-map.test.js cross-checks the emulator's
 * MERMAID_VAR_MAP against the palette tokens automatically; this file
 * is the source-of-truth required list.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { loadPalette, parsePaletteVars } = require('../../helpers/palette');

describe('palette', () => {
  const REQUIRED_DIAGRAM_VARS = [
    // Brand primitives consumed by the renderer
    'bg', 'bg-alt', 'text-heading',

    // Non-flipping ink: paired with --cN-light fills (dark) and --cN-dark
    // fills (white-ish). Themes can override --cat-on-mark to a cream
    // off-white if pure #FFFFFF feels icy on warm-deep slots.
    'cat-on-fill', 'cat-on-mark',

    // Categorical cycle (12 paired slots)
    'cat-1-fill',  'cat-2-fill',  'cat-3-fill',  'cat-4-fill',
    'cat-5-fill',  'cat-6-fill',  'cat-7-fill',  'cat-8-fill',
    'cat-9-fill',  'cat-10-fill', 'cat-11-fill', 'cat-12-fill',
    'cat-1-mark',   'cat-2-mark',   'cat-3-mark',   'cat-4-mark',
    'cat-5-mark',   'cat-6-mark',   'cat-7-mark',   'cat-8-mark',
    'cat-9-mark',   'cat-10-mark',  'cat-11-mark',  'cat-12-mark',

    // Mermaid's own colors (stroke, line, gantt states, notes, containment) are no
    // longer theme tokens: the plugin aliases core roles (`--mermaid-*`,
    // lib/plugins/mermaid/mermaid.global.css; token system 1.0, #3562). Every one
    // must still resolve, through the bundle, for every theme.
    'mermaid-stroke', 'mermaid-line',
    'mermaid-active', 'mermaid-active-mark',
    'mermaid-done', 'mermaid-done-mark',
    'mermaid-critical', 'mermaid-critical-mark',
    'mermaid-today', 'mermaid-note',
    'mermaid-container', 'mermaid-subcontainer',
    'mermaid-container-edge', 'mermaid-subcontainer-edge',
    'mermaid-on-container', 'mermaid-on-subcontainer',
  ];

  for (const name of ['indaco', 'cuoio']) {
    test(`palette: ${name} defines all ${REQUIRED_DIAGRAM_VARS.length} required palette tokens`, () => {
      const p = loadPalette(name);
      const missing = REQUIRED_DIAGRAM_VARS.filter(v => !p.vars[v]);
      assert.deepEqual(missing, [], `missing vars in themes/${name}/${name}.css: ${missing.join(', ')}`);
    });

    test(`palette: ${name} no longer carries the legacy MERMAID THEME CSS sentinel`, () => {
      const p = loadPalette(name);
      assert.equal(
        p.raw.indexOf('===== MERMAID THEME CSS ====='),
        -1,
        `themes/${name}/${name}.css still contains the legacy sentinel comment; the post-sentinel CSS now lives in lattice-diagram.css`,
      );
    });

    test(`palette: ${name} declares no Mermaid color of its own`, () => {
      // The plugin owns them now; a theme MAY override a --mermaid-* alias, but no
      // shipped theme does, and the retired --diagram-* / --c-* names are gone.
      const p = loadPalette(name);
      const own = parsePaletteVars(p.raw);
      const mermaid = Object.keys(own).filter((v) => /^(mermaid-|diagram-(stroke|line|accent-warm|active|done|critical|today|note)|c-(container|subcontainer|on-))/.test(v));
      assert.deepEqual(mermaid, [], `themes/${name}/${name}.css declares Mermaid colors: ${mermaid.join(', ')}`);
    });
  }
});

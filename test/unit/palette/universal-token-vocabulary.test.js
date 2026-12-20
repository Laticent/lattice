/**
 * Self-policing gate for the universal token system (the "no magic, enforced
 * by CI" promise of engineering/decisions/2026-06-11-universal-token-system.md).
 *
 * Each group introduced a self-describing vocabulary. This test asserts every
 * one of those names is DEFINED and RESOLVES to a non-empty value in the
 * shipped engine + a representative theme, so a dropped name (or a half-done
 * flip) fails the build instead of silently regressing a render path.
 *
 * Since the canonical flip (groups 1–5) this IS the only vocabulary the engine
 * + themes declare — the old names are retired. This gate guards the new names;
 * contrast / token-parity / mermaid-var-map cover their values + AA.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { loadPalette } = require('../../helpers/palette');

// The universal vocabulary, phase by phase. Add a phase's names here when it
// lands; the flip later removes the corresponding old names elsewhere.
const VOCAB = {
  'phase 1 · categorical': [
    ...Array.from({ length: 12 }, (_, i) => `cat-${i + 1}-pale`),
    ...Array.from({ length: 12 }, (_, i) => `cat-${i + 1}-edge`),
    'on-cat-pale', 'on-cat-edge',
  ],
  // Phase 2's diagram names now resolve from the Mermaid plugin's aliases (`--mermaid-*`, #3562);
  // `--diagram-accent-warm` had no reader and was dropped.
  'phase 2 · diagram-structural': ['mermaid-stroke', 'mermaid-line'],
  'phase 3 · status': ['status-pass', 'status-warn', 'status-fail', 'status-info', 'status-mute'],
  'phase 3 · diagram lifecycle': [
    'mermaid-active', 'mermaid-active-mark', 'mermaid-done', 'mermaid-done-mark',
    'mermaid-critical', 'mermaid-critical-mark', 'mermaid-today', 'mermaid-note',
  ],
  // The `--scheme-dark-*` inputs left with THEME 1.0: a theme writes its dark values inside light-dark().
  'phase 4 · surfaces / scheme': ['bg-inverse'],
  // THEME 1.0's ramps replaced the base's ten derived stops (spec/PALETTE-1.0.md §4.1).
  'phase 5 · sequential': [
    ...Array.from({ length: 9 }, (_, i) => [`seq-${i + 1}`, `on-seq-${i + 1}`]).flat(),
    'seq-text-1', 'seq-text-2', 'seq-text-3', 'seq-text-4',
  ],
  // Phase 6 (chart categorical, --chart-cat-*) is intentionally NOT here: it is
  // scoped to `section.chart-frame` (Tier-3 component scope), not :root, so the
  // :root parser can't see it — that scoping is the system working as designed.
  // Its resolution + AA is gated by test/unit/palette/chart-contrast.test.js.
};

describe('universal token vocabulary', () => {
  for (const theme of ['indaco', 'cuoio']) {
    const { vars } = loadPalette(theme);
    for (const [phase, names] of Object.entries(VOCAB)) {
      test(`${theme}: ${phase} — every name is defined and resolves`, () => {
        const missing = names.filter((n) => !vars[n] || String(vars[n]).trim() === '');
        assert.deepEqual(missing, [],
          `palettes/${theme}/${theme}.css + dist/lattice.css do not resolve: ${missing.join(', ')}\n` +
          `A universal-token alias was dropped or a flip left a name undefined.`);
      });
    }
  }
});

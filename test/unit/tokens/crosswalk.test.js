/**
 * Unit: the universal-token crosswalk transforms (flipTheme / flip).
 *
 * The canonical flip is COMPLETE (groups 1–5, ADR §11): the engine + themes now
 * declare only the new names, so the legacy names exist nowhere in the live
 * source. The crosswalk map is kept as the historical SoT + a forward shim to
 * migrate a *legacy-authored* deck to the universal vocabulary; these tests
 * pin the rename mechanics.
 *
 * The former "flip safety — universal resolves identically to current" suite was
 * the ALIAS-ERA byte-identical proof (it read both old and new names from the
 * live source). It is retired with the alias era: post-flip the source has no
 * old names to resolve, and the byte-identical guarantee is now proven at flip
 * time by the zero-diff pixel-check (ADR §11.4) against the pre-flip baseline.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PAIRS, PAIRS_1_0, SPLITS, flipTheme, splitTheme, flip } = require('../../../lib/tokens/crosswalk');
const { gateThemeCss } = require('../../../lib/theme/gate');

describe('crosswalk transforms', () => {
  test('flipTheme renames a definition and a reference', () => {
    const css = ':root{--c1-light:#abc; --x:var(--c1-light)}';
    const out = flipTheme(css);
    assert.match(out, /--cat-1-pale:#abc/);
    assert.match(out, /var\(--cat-1-pale\)/);
    assert.doesNotMatch(out, /c1-light/);
  });

  test('flipTheme respects token boundaries (c1 ≠ c10, dark-bg ≠ dark-bg-alt)', () => {
    assert.match(flipTheme('--c1-light:#a'), /^--cat-1-pale:#a$/);
    assert.match(flipTheme('--c10-light:#a'), /^--cat-10-pale:#a$/);
    const o = flipTheme('--dark-bg:#a; --dark-bg-alt:#b');
    assert.match(o, /--scheme-dark-bg:#a/);
    assert.match(o, /--scheme-dark-bg-alt:#b/);
  });

  test('flip renames consumers and drops the now self-referential aliases', () => {
    // a forward alias + a real consumer + a derivation
    const css = ':root{--cat-1-pale: var(--c1-light); --x: var(--c1-light); --c1-light: light-dark(#a,#b)}';
    const out = flip(css);
    assert.doesNotMatch(out, /--cat-1-pale:\s*var\(--cat-1-pale\)/); // self-ref alias removed
    assert.match(out, /--x:\s*var\(--cat-1-pale\)/);                 // consumer renamed
    assert.match(out, /--cat-1-pale:\s*light-dark\(#a,#b\)/);        // canonical def renamed
  });

  test('PAIRS is the complete historical map (every group present, no dupes)', () => {
    const olds = PAIRS.map((p) => p.old);
    const news = PAIRS.map((p) => p.new);
    // 26 categorical + 3 diagram-structural + 8 lifecycle + 10 surfaces + 10 seq + 12 syntax roles = 69, then
    // THEME 1.0's 103 (token system T6, PAIRS_1_0)
    assert.equal(PAIRS.length, 172);
    assert.equal(PAIRS_1_0.length, 103);
    assert.deepEqual(PAIRS.slice(-103), PAIRS_1_0, 'PAIRS ends with the 1.0 renames');
    assert.equal(new Set(olds).size, 172, 'no duplicate old name');
    // Two generations of one name land on the same 1.0 name (`--c1-light` and `--cat-1-fill` are both `--cat-1-pale`):
    // the 24 old categorical slots, their two inks, and `--bg-dark` / `--surface-inverse`.
    assert.equal(new Set(news).size, 172 - 27, 'a new name repeats only where two old generations meet');
    assert.ok(!olds.some((o) => news.includes(o)), 'no new name is itself retired, so one pass lands on the 1.0 name');
    // spot-check one from each group
    assert.ok(olds.includes('c1-light') && olds.includes('c-stroke'));
    assert.ok(olds.includes('c-warm-light') && olds.includes('bg-dark') && olds.includes('scale-500'));
    assert.ok(olds.includes('hljs-built_in') && news.includes('syntax-builtin'));
  });
});

// THEME 1.0's names (token system T6, engineering/decisions/2026-11-27-token-system-1-0.md §9.12). The fixture is a
// complete theme as THEME 1.0's draft conformance case `complete.css` stood before the rename: every token under its
// old name, `--on-mark` the one ink on every solid, and no `--on-cat`.
describe('crosswalk — a theme written before THEME 1.0 migrates and conforms', () => {
  const OLD = fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'themes', 'pre-1-0-names.css'), 'utf8');
  const missing = (css) => gateThemeCss(css).findings.filter((f) => f.rule === 'token-missing').map((f) => f.message);

  test('the failing arm: the old theme does not conform, and the gate names the 1.0 tokens it lacks', () => {
    const r = gateThemeCss(OLD);
    assert.equal(r.ok, false);
    const lacks = missing(OLD).join('\n');
    for (const t of ['--cat-1', '--cat-1-pale', '--cat-1-edge', '--cat-1-text', '--on-cat-pale', '--on-cat-edge', '--on-cat']) {
      assert.match(lacks, new RegExp(`${t}(?![\\w-])`), `the gate names ${t}`);
    }
  });

  test('flipTheme rewrites every old name, adds --on-cat beside --on-mark, and the result passes gateThemeCss', () => {
    const out = flipTheme(OLD);
    // A comment is prose: it keeps the names it was written with (migrate.js reads tokens, never comments).
    const code = out.replace(/\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\//g, '');
    for (const { old } of PAIRS) assert.doesNotMatch(code, new RegExp(`--${old}(?![\\w-])`), `--${old} is gone`);
    const ink = (name) => out.match(new RegExp(`--${name}\\s*:\\s*([^;]+);`))?.[1].trim();
    assert.ok(ink('on-mark'), 'the old theme declares --on-mark');
    assert.equal(ink('on-cat'), ink('on-mark'), 'the split gives --on-cat the value --on-mark had, so no pixel moves');
    const r = gateThemeCss(out);
    assert.deepEqual(r.findings, []);
    assert.equal(r.ok, true);
    assert.equal(flipTheme(out), out, 'idempotent');
  });

  test('the split is what makes it conform: the renames alone leave --on-cat missing', () => {
    const renamedOnly = flipTheme(OLD).replace(/\s*--on-cat\s*:[^;]+;/g, '');
    assert.deepEqual(missing(renamedOnly).filter((m) => /--on-cat(?![\w-])/.test(m)).length, 1);
  });

  test('lint --fix on the theme file writes the same migration (the retired-token and on-mark-split rules)', () => {
    const { fixAllDetailed } = require('../../../lib/authoring/lint-core');
    const { buildVocab } = require('../../../lib/authoring/lint');
    const { text } = fixAllDetailed(OLD, { ...buildVocab(), sourceKind: 'css' }, undefined, ['retired-token', 'on-mark-split']);
    assert.equal(gateThemeCss(text).ok, true, 'the fixed theme conforms');
    assert.equal(text, flipTheme(OLD), 'lint --fix and flipTheme are one implementation, so they write the same bytes');
  });

  test('a theme that declares --on-cat anywhere keeps it everywhere; one that does not gets it beside each --on-mark', () => {
    assert.deepEqual(SPLITS, [{ from: 'on-mark', also: 'on-cat' }]);
    const chosen = ':root { --on-mark: #fff; --on-cat: #111; }\n.x { --on-mark: #000 }';
    assert.equal(splitTheme(chosen), chosen);
    assert.equal(splitTheme(':root { --on-mark: #fff; }\n.x { --on-mark: #000 }'), ':root { --on-mark: #fff; --on-cat: #fff; }\n.x { --on-mark: #000; --on-cat: #000; }');
  });
});

/**
 * Unit: tools/cvd-audit.js — the ACHROMATOPSIA arm (#1715 §9).
 *
 * `lib/palette/cvd.js` has been able to simulate a monochromacy since #1715, and
 * `checkSyntaxSeparation` used it — but the CLI a human runs could not reach it. The
 * defect shape is the one that change logged twice: the measurement primitive exists,
 * a build-time gate already uses it, and the surface a person reads does not.
 *
 * DRIVEN THROUGH THE REAL CLI, not through an imported predicate. `cvd-audit.js` is a
 * script with top-level side effects — it cannot be `require`d — and the thing under
 * test is the report a human reads, so the test spawns it and reads its stdout
 * (HARD RULE #23: name the surface, carry an artifact from it).
 *
 * The tool is a DIAGNOSTIC that exits 0 by default; nothing in CI runs it. So these
 * assertions guard the wiring, the two floors, and — the part that decays silently —
 * that the arm still FINDS the collapses it was added to find.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');

const { CVD_TYPES, SIMULATED_TYPES, ACHROMATOPSIA } = require('../../../lib/palette/cvd.js');

const AUDIT = path.join(__dirname, '../../../tools/cvd-audit.js');

/** Run the CLI. Returns `{ out, code }`; a non-zero exit is data here, not a throw. */
function run(...args) {
  try {
    return { out: execFileSync(process.execPath, [AUDIT, ...args], { encoding: 'utf8' }), code: 0 };
  } catch (e) {
    return { out: `${e.stdout || ''}${e.stderr || ''}`, code: e.status };
  }
}

/** The `✓`/`✗`, the collapse count, and the worst INDUCED ΔE for one group + condition. */
function groupRow(out, condition, label) {
  const lines = out.split('\n');
  const start = lines.findIndex((l) => l.trim().startsWith(`${condition}  (collapse <`));
  assert.notEqual(start, -1, `no "${condition}" section in:\n${out}`);
  for (let i = start + 1; i < lines.length && /^\s+[✓✗]/.test(lines[i]); i++) {
    if (lines[i].includes(label)) {
      const worst = lines[i].match(/worst ([\d.]+)/);
      return {
        flag: lines[i].trim()[0],
        collapsed: Number(lines[i].match(/(\d+) collapsed/)?.[1] ?? 0),
        // The WORST INDUCED pair's ΔE — distinct from the group minimum the line leads
        // with, which can come from a pair that is not an induced collapse at all.
        worst: worst ? Number(worst[1]) : null,
      };
    }
  }
  assert.fail(`no "${label}" row under ${condition} in:\n${out}`);
}

describe('cvd-audit achromatopsia arm', () => {
  test('the default run covers all four conditions, not the three matrices', () => {
    const { out } = run('indaco');
    for (const t of SIMULATED_TYPES) {
      assert.match(out, new RegExp(`\\b${t}\\b`), `the default run never mentions ${t}`);
    }
    assert.equal(SIMULATED_TYPES.length, 4);
  });

  /**
   * The audit widened; `CVD_TYPES` did not. It is the three Machado matrices, pinned by
   * theme-cvd.test.js, and achromatopsia has no matrix because it is not a matrix
   * problem. Re-asserted from this side so "make the audit see it" can never be
   * satisfied by pushing the monochromacy into the dichromacy list.
   */
  test('widening the AUDIT did not widen CVD_TYPES', () => {
    assert.equal(CVD_TYPES.length, 3);
    assert.ok(!CVD_TYPES.includes(ACHROMATOPSIA));
  });

  test('the collapse floor is per-condition, and the monochromacy floor is lower', () => {
    const { out } = run('indaco');
    const floors = Object.fromEntries(
      [...out.matchAll(/^\s+(\w+)\s+\(collapse < ([\d.]+)/gm)].map((m) => [m[1], Number(m[2])]),
    );
    for (const t of CVD_TYPES) assert.equal(floors[t], 0.15, `${t} should keep the dichromacy floor`);
    assert.ok(floors.achromatopsia < 0.15,
      `achromatopsia must not reuse the dichromacy floor (got ${floors.achromatopsia})`);
    assert.equal(floors.achromatopsia, 0.065);
    // The NORMAL-VISION half is one number for every condition — see the next test.
    assert.match(out, /distinct to normal vision: OKLab ΔE >= 0\.15\s+\(all conditions\)/);
  });

  /**
   * THE FLOOR IS PER-GROUP TOO, and this is the arm's sharpest regression guard.
   *
   * The monochromacy reduction exists because a CROWDED group cannot reach 0.15 on one
   * surviving axis: twelve tokens mutually >= 0.15 need 1.65 of lightness range. THREE
   * tokens need 0.30, which is reachable — `a11y-achromatopsia` reaches it at 0.1180.
   * A first cut applied the reduction to the status trio anyway and the arm printed a
   * green tick over ardesia's `--pass` #005535 and `--fail` #70001d, which render
   * #494949 and #353535 — 1.36:1, green and red as one gray, certified clean by the
   * check written to catch exactly that.
   */
  test('BITES: the status trio keeps a higher floor than the crowded groups', () => {
    // Structure first, over the shipped tree: the report SAYS which floor it used on the
    // row it used it on, rather than applying it silently, and a crowded group carries no
    // marker because it takes the condition default.
    const { out } = run('ardesia');
    assert.match(out, /semantic signals.*\[floor 0\.11\]/);
    assert.match(out, /achromatopsia\s+\(collapse < 0\.065; semantic signals < 0\.11\)/);
    assert.doesNotMatch(
      out.split('categorical marks')[1].split('\n')[0], /\[floor/,
      'a crowded group takes the condition default and should carry no floor marker');

    // …and then the NUMBER, on a synthetic witness. This assertion used to ride on
    // ardesia's own trio, which sat at 1.36:1 as grays; respacing the trio to clear 0.11
    // on all 32 palettes removed every committed pair in the [0.065, 0.11) band, so the
    // shipped tree can no longer tell the two floors apart — it reads clean under either.
    // The witness restores the discrimination: three hues a sighted reader separates
    // easily (dn 0.166-0.237) whose WEIGHTS sit 0.0795 apart. Flagged at the trio's 0.11,
    // invisible at the crowded groups' 0.065.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cvd-trio-floor-'));
    fs.writeFileSync(path.join(dir, 'synth.css'),
      ':root {\n  --bg: #ffffff; --bg-alt: #f4f4f4;\n'
      + '  --pass: #005a20; --warn: #885a00; --fail: #77000f;\n}\n');
    const w = run('--themes-dir', dir, 'synth', '--type', 'achromatopsia');
    const trio = groupRow(w.out, 'achromatopsia', 'semantic signals');
    assert.equal(trio.flag, '✗', `the witness must not read clean:\n${w.out}`);
    assert.equal(trio.collapsed, 2);
    assert.ok(trio.worst > 0.065 && trio.worst < 0.11,
      `the witness must sit BETWEEN the two floors, got ${trio.worst}`);
  });

  test('the trio floor sits just under what a11y-achromatopsia achieves', () => {
    const { out, code } = run('a11y-achromatopsia', '--strict', '--type', 'achromatopsia');
    assert.equal(code, 0, out);
    assert.equal(groupRow(out, 'achromatopsia', 'semantic signals').flag, '✓');
    const m = out.match(/semantic signals\s+ΔE ([\d.]+)/);
    assert.ok(m && Number(m[1]) >= 0.11, `expected >= 0.11, got ${m?.[1]}`);
  });

  /**
   * THE ASYMMETRY, pinned behaviorally.
   *
   * `induced` is `dn >= NORMAL_DISTINCT && dc < collapseFloor(type)`. Only the SIMULATED
   * half took the per-condition number; the normal-vision half stays at 0.15 for every
   * condition, because it asks "could a sighted reader tell these apart?" — a property of
   * the palette, not of the condition.
   *
   * indaco's twelve categorical fills are the witness. They read ✓ under achromatopsia
   * today with ZERO induced collapses. Twenty-six of their pairs sit at dn in
   * [0.065, 0.15) with dc < 0.065 — pale L≈87 fills a sighted reader already cannot
   * separate by hue — so lowering the normal-vision half to the achromatopsia floor
   * would flip this row to `✗ … 26 collapsed by CVD` and report, as a monochromacy
   * defect, twenty-six pairs the condition did not induce.
   */
  test('BITES: lowering the NORMAL-vision half too would fabricate collapses', () => {
    const row = groupRow(run('indaco').out, 'achromatopsia', 'categorical fills');
    assert.equal(row.flag, '✓',
      'indaco categorical fills should read clean under achromatopsia — pairs indistinct '
      + 'to normal vision are not a CVD bug (tools/contrast-audit.js owns those)');
    assert.equal(row.collapsed, 0);
  });

  /**
   * THE ARM FINDS SOMETHING, and something no other arm can see: concrete's `--pass` and
   * `--fail` render ΔE 0.004 apart under a monochromacy — two grays one step from
   * identical — while the tritanopia arm reads the same group clean.
   *
   * READ THE TWO NUMBERS ON THAT LINE CAREFULLY; a first cut of this note did not, and
   * shipped a wrong measurement into three docs. `ΔE 0.000` is the GROUP MINIMUM over
   * every pair, and on concrete it comes from `pass^warn`, which the tool does NOT flag
   * (dn 0.1138, under the 0.15 normal-vision half). The flagged pair is `pass^fail` at
   * 0.0038. The report prints `worst <n>` beside the count for exactly this reason.
   */
  /**
   * The trio is CLEAN now, on every palette, and that is the thing most likely to decay
   * silently — a palette re-tune driven by some other constraint puts it back. The
   * primary guard is `cvd-trio-floor.test.js`, which freezes all 192 monochromacy
   * distances; this one asserts the same fact through the REPORT a human reads, because
   * the two can drift apart (the tool applies a floor, the table freezes a distance).
   *
   * `concrete` is the case worth naming: its `--pass` and `--warn` used to render the
   * IDENTICAL gray #464646, and the audit stayed silent because the normal-vision half
   * (correctly) keeps 0.15 and their dn was 0.1138. It was reachable only by reading the
   * palette by hand. It is separated now.
   */
  test('FINDS: the shipped status trio reads clean under the monochromacy', () => {
    for (const theme of ['concrete', 'ardesia', 'cuoio', 'a11y-achromatopsia']) {
      const { out } = run(theme, '--type', 'achromatopsia');
      const row = groupRow(out, 'achromatopsia', 'semantic signals');
      assert.equal(row.flag, '✓', `${theme}: the status trio must stay separated\n${out}`);
      assert.equal(row.collapsed, 0, `${theme}: expected no induced trio collapse`);
    }
  });

  test('FINDS: ardesia-dark fills that a monochromat sees as one identical gray', () => {
    const row = groupRow(run('ardesia-dark').out, 'achromatopsia', 'categorical fills');
    assert.equal(row.flag, '✗');
    assert.ok(row.collapsed > 20, `expected many, got ${row.collapsed}`);
    assert.equal(row.worst, 0, 'at least one flagged pair renders byte-identical');
  });

  /**
   * The palette built FOR the condition is clean under it. Weak evidence about the floor
   * (its cycle is already achromatic, so the simulation is the identity on it — see the
   * COLLAPSE_BY_TYPE docblock), but a real regression guard: if a11y-achromatopsia ever
   * stops being separable under achromatopsia, that is a defect in the one palette whose
   * whole purpose is that it is.
   */
  test('a11y-achromatopsia is clean under its own condition, and --strict agrees', () => {
    const { out, code } = run('a11y-achromatopsia', '--strict', '--type', 'achromatopsia');
    assert.equal(code, 0, out);
    assert.match(out, /0 CVD-induced collapse\(s\)/);
  });

  test('--type takes the monochromacy, by canonical name and by alias', () => {
    for (const alias of ['achromatopsia', 'achroma', 'monochromacy']) {
      const { out, code } = run('concrete', '--type', alias);
      assert.equal(code, 0, out);
      assert.match(out, /collapse under the condition: achromatopsia < 0\.065/,
        `--type ${alias} should canonicalize to achromatopsia`);
    }
  });

  test('an unknown --type names the monochromacy among the choices', () => {
    const { out, code } = run('--type', 'nope');
    assert.equal(code, 2);
    assert.match(out, /achromatopsia/);
  });
});

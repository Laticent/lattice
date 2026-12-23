/**
 * The Theme Studio's contrast meter / auditor — pure, fs-free.
 *
 * Runs the SAME WCAG AA pair checks the palette gate asserts
 * (test/unit/palette/contrast.test.js), but over an in-memory token map rather
 * than a file on disk, so the Workbench can show a live meter while an author
 * edits and the derivation can prove its output is contrast-clean before it
 * ever becomes an asset. The predicate is `lib/core/color.js`'s
 * `contrastRatio` — the gate's own function — so a pass here means a pass
 * there.
 *
 * Tokens are supplied as a flat `{ name: value }` map (names WITHOUT the `--`
 * prefix), values a concrete color (hex, `rgb()`, `hsl()`, a named color, `oklch()`;
 * see `readableHex`) or `light-dark(<light>, <dark>)` / `var(--other)`, resolved here
 * per mode. `color-mix(…)` and see-through values are left unresolved, and any pair
 * that needs one is reported as `skipped` (the theme gate warns on them too).
 *
 * TWO PREDICATES, NOT ONE. Most rows are a WCAG contrast ratio between a canvas
 * and an ink (`evalPair`). A SEPARATION row is a different measurement — an OKLab
 * distance between two INKS, with no canvas in it at all (`evalSeparation`) — so
 * it is built by `separationPairs()` and carries `distance`, never `ratio`. Rows
 * of both kinds land in the same `results` array, tagged by `kind`, because the
 * point of the separation rows is that the surface a HUMAN reads shows them; a
 * parallel list nothing renders would reproduce the defect it exists to fix.
 * A consumer that only understands ratios can filter on `kind === 'contrast'`.
 */

const { contrastRatio, oklabDistance, parseCssColor, AA, AA_LARGE } = require('../core/color.js');
const { cssTokens, cssUnescape } = require('../core/css-tokens.js');

/**
 * The arguments of `value` when the whole value is one call of the function `name` (`light-dark(a, b)`): each argument's
 * text, split at the call's own commas and trimmed of whitespace and comments; null when the value is anything else.
 * Read by the CSS tokenizer (Segno P5), so a comma inside a nested call (`rgb(0, 0, 0)`), a string or a comment does not
 * split, and the name is matched as CSS matches it (any case, escapes decoded).
 */
function callArgs(value, name) {
  const s = String(value);
  const toks = cssTokens(s).filter((t) => t.type !== 'ws' && t.type !== 'comment');
  const fn = toks[0];
  if (!fn || fn.type !== 'function' || cssUnescape(s.slice(fn.from, fn.to - 1)).toLowerCase() !== name) return null;
  const args = [];
  let depth = 1;
  let from = fn.to;
  for (let i = 1; i < toks.length; i++) {
    const t = toks[i];
    if (t.type === 'function' || t.type === '(' || t.type === '[') depth++;
    else if (t.type === ')' || t.type === ']') depth--;
    if (depth === 1 && t.type === ',') {
      args.push(trimCss(s.slice(from, t.from)));
      from = t.to;
    } else if (depth === 0) {
      // The call must end the value.
      if (i !== toks.length - 1 || t.type !== ')') return null;
      args.push(trimCss(s.slice(from, t.from)));
      return args;
    }
  }
  return null;
}

/** `text` without whitespace or comments at either end. */
function trimCss(text) {
  const toks = cssTokens(text);
  let a = 0;
  let b = toks.length;
  while (a < b && (toks[a].type === 'ws' || toks[a].type === 'comment')) a++;
  while (b > a && (toks[b - 1].type === 'ws' || toks[b - 1].type === 'comment')) b--;
  return a < b ? text.slice(toks[a].from, toks[b - 1].to) : '';
}

/** The custom property `value` aliases when it is exactly `var(--name)` (no fallback), without its `--`; else null. */
function aliasOf(value) {
  const args = callArgs(value, 'var');
  if (!args || args.length !== 1) return null;
  const toks = cssTokens(args[0]);
  if (toks.length !== 1 || toks[0].type !== 'ident') return null;
  const name = cssUnescape(args[0]);
  return name.startsWith('--') && name.length > 2 ? name.slice(2) : null;
}

/** Resolve `light-dark()` + `var()` chains for one mode. Returns a new map. */
function resolveVars(vars, mode = 'light') {
  const out = { ...vars };
  for (const k of Object.keys(out)) {
    const ld = callArgs(out[k], 'light-dark');
    if (ld && ld.length === 2) out[k] = mode === 'dark' ? ld[1] : ld[0];
  }
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (const k of Object.keys(out)) {
      const ref = aliasOf(out[k]);
      if (ref && out[ref] && out[ref] !== out[k]) {
        out[k] = out[ref];
        changed = true;
      }
    }
    if (!changed) break;
  }
  return out;
}

/** A value longer than this is not a color anyone wrote by hand; it is read as unmeasurable without tokenizing it, so a
 * hostile theme cannot make the audit walk megabytes per token. */
const MAX_COLOR_CHARS = 256;

/**
 * The value as a color this module can MEASURE, or `null`.
 *
 *   - hex, `#rgb` / `#rrggbb`, kept as written: what every producer in this repo emits;
 *   - `#rgbf` / `#rrggbbff`, an 8- or 4-digit hex whose alpha is FULLY OPAQUE: exactly the 6-digit color;
 *   - `rgb()`, `hsl()`, the named colors and `oklch()`, converted by `parseCssColor` (`lib/core/color.js`), after
 *     comments and whitespace at either end are trimmed. A hand-edited theme writes these, and a check that cannot
 *     read them is one any theme can dodge by changing notation.
 *
 * Still `null`, on purpose: a SEE-THROUGH color (its composite depends on what is behind it, which a token map does
 * not know, so a ratio would be a confident wrong number); an `oklch()` outside the sRGB gamut (a browser gamut-maps
 * it, so a clipped hex is not the color painted); `color-mix()`, `var()`, `calc()` and keywords; and any value longer
 * than `MAX_COLOR_CHARS`. An unmeasurable operand is reported as unmeasurable (see `auditVars`), never as a pass.
 */
function readableHex(v) {
  if (typeof v !== 'string' || v.length > MAX_COLOR_CHARS) return null;
  const h = v.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h) || /^[0-9a-f]{6}$/i.test(h)) return `#${h}`;
  // 4- and 8-digit: keep only when the alpha channel is fully opaque.
  if (/^[0-9a-f]{4}$/i.test(h)) return /f/i.test(h[3]) ? `#${h.slice(0, 3)}` : null;
  if (/^[0-9a-f]{8}$/i.test(h)) return /^ff$/i.test(h.slice(6)) ? `#${h.slice(0, 6)}` : null;
  return parseCssColor(trimCss(v));
}

const isHex = v => readableHex(v) !== null;

/**
 * The contract pairs the gate enforces — `[fillToken, inkToken, threshold, role]`
 * (the 4th element is a short role label used in reporting; see evalPair).
 * The 12 categorical slots are generated; the heading/surface pairs are
 * explicit. These mirror LIGHT_PAIRS / DEEP_PAIRS / the heading assertions in
 * test/unit/palette/contrast.test.js one-for-one, PLUS the
 * categorical-edge graphical pair (① mark vs bg ≥ 3, WCAG 1.4.11) that the
 * three-layer contract requires and checkCatContrast enforces on shipped themes —
 * so a DERIVED (Foundry) theme is held to the same edge floor as a hand-authored
 * one, in both canvas modes. (Its absence let derived themes ship ~2.7:1 dark-mode
 * marks while this audit stayed green.)
 *
 * The `categorical-ink` rows are the same move for the same reason, one tier up
 * (#1457). `--cat-N-text` is the slot's hue as LABEL TEXT on the two slide surfaces,
 * gated at AA on shipped palettes by `checkCatContrast` — which scans `palettes/`, the
 * one population a derived theme never joins. Without these rows this audit could
 * not see the tier at all, so the browser-facing solver's whole "degrade rather than
 * throw" policy (lib/palette/cat-ink.js) reported a best-effort ink to nobody.
 */
function contractPairs() {
  const pairs = [];
  for (let i = 1; i <= 12; i++) pairs.push([`cat-${i}-pale`, 'on-cat-pale', AA, 'categorical-pale']);
  for (let i = 1; i <= 12; i++) pairs.push([`cat-${i}-edge`, 'on-cat-edge', AA, 'categorical-deep']);
  for (let i = 1; i <= 12; i++) pairs.push([`cat-${i}-edge`, 'bg', AA_LARGE, 'categorical-edge']);
  for (let i = 1; i <= 12; i++) pairs.push(['bg', `cat-${i}-text`, AA, 'categorical-ink']);
  for (let i = 1; i <= 12; i++) pairs.push(['bg-alt', `cat-${i}-text`, AA, 'categorical-ink']);
  pairs.push(['bg', 'text-heading', AA, 'heading']);
  pairs.push(['bg-alt', 'text-heading', AA, 'heading']);
  // (Retired in #1181: the ['diagram-critical','on-cat-edge','alarm'] pair. Its only
  // renderer was the mermaid parse-error box, which now uses the gated error-chip
  // pair — --bg text on the --fail fill (recorded in tools/contrast-audit.js as
  // ['bg','fail'], whose convention is [fgToken, bgToken], NOT this module's
  // [fillToken, inkToken]). So --on-cat-edge no longer needs to clear
  // --diagram-critical, and forcing that coupled the alarm to the categorical-mark
  // tier in a way the achromatic diagram ramps couldn't satisfy.)
  return pairs;
}

/**
 * Extra content-tier pairs the *contract prose* (design/theming.md) requires
 * AA on but the current gate file does not yet assert — body / secondary /
 * label on the canvases, and the accent-container inks. Reported separately so
 * a caller can hold the studio to the stricter, fuller bar without conflating
 * it with what the shipped gate checks.
 */
function contentPairs() {
  return [
    ['bg', 'text-body', AA, 'body'],
    ['bg-alt', 'text-body', AA, 'body'],
    ['bg', 'text-secondary', AA, 'secondary'],
    ['bg-alt', 'text-secondary', AA, 'secondary'],
    ['bg', 'text-label', AA, 'label'],
    ['accent', 'on-accent', AA, 'on-accent'],
    ['accent-soft', 'on-accent-soft', AA, 'on-accent-soft'],
    ['accent-soft', 'accent-soft-body', AA, 'accent-soft-body'],
    ['bg', 'accent', AA, 'accent-text'],
    // The inline-code chip ink. DELIBERATELY A LOWER BOUND, and the reason is worth stating
    // because a check that looks exact and isn't is how --cat-N-text shipped: the chip does
    // not paint on `bg`/`bg-alt`, it paints on its OWN translucent wash over them
    // (`--code-inline-bg`, 10% currentColor), which is a computed color and not a token this
    // pair list can name. The real target is solved in derive.js `inkOnWash`, and it is
    // STRICTER than these two rows — so passing here does not prove the chip is legible,
    // while failing here proves it is not. Kept because the cheap direction still catches a
    // gross regression, not because it closes the question.
    ['bg', 'code-inline', AA, 'code-chip'],
    ['bg-alt', 'code-inline', AA, 'code-chip'],
  ];
}

/**
 * THE MUTED-TIER SEPARATION FLOOR — a CEILING on how close a de-emphasis ink may
 * sit to the body ink it exists to be quieter than.
 *
 * PINNED AS A LITERAL, deliberately not imported from `tools/check-ownership.js`
 * (`MUTED_SEPARATION_FLOOR`) even though the number is the same. A floor that moves
 * with its producer cannot fail for the reason that matters (#1720 §5). The
 * duplication is made safe by a test that asserts the two literals are equal —
 * `test/unit/palette/theme-contrast.test.js` reads both and compares them — so the
 * pair can be re-tuned together on purpose but never drift apart by accident.
 *
 * 0.030 is the shipped tree's worst committed separation with room to round:
 * cuoio/light sits at 0.0380 on `--text-muted` and 0.0384 on `--text-secondary`.
 * See engineering/decisions/2026-08-18-undeclared-color-tokens.md §3.
 */
const SEPARATION_FLOOR = 0.030;

/**
 * The de-emphasis pairs — `[quietToken, loudToken, floor, role]`. NOT contrast
 * pairs: there is no canvas in them. Each row asserts that an ink whose whole
 * contract is "quieter than body" is still perceptibly APART from body.
 *
 * WHY THIS EXISTS AT ALL. `checkMutedTierFloors` (tools/check-ownership.js) already
 * measures the muted row — but only over `palettes/`, a population a theme made
 * in the Studio never joins. This module is the meter the Studio actually shows, and
 * until now it had no separation concept: `lib/palette/derive.js` will manufacture
 * `--text-muted` byte-identical to `--text-body` from plausible essentials and every
 * row here stayed green (#1715 §9).
 *
 * WHY TWO ROWS AND NOT MORE. Measured across all 32 committed palettes x both modes,
 * and across `deriveTheme` output for the four STARTERS plus five hand-built
 * essential sets:
 *
 *   · muted^body      committed worst 0.0380 (cuoio/light) — clears the floor
 *                     everywhere; `deriveTheme` collapses it to 0.0000 on a palette
 *                     whose body already sits at its AA ceiling.  ROW.
 *   · secondary^body  committed worst 0.0384 (cuoio/light) — the same shape and
 *                     almost the same number, solved by the same AA repair a few
 *                     lines up in derive.js; `deriveTheme` emits it BYTE-IDENTICAL
 *                     to body on a near-ceiling essential set.  ROW.
 *   · muted^secondary committed worst 0.0021 (brina/light), and 29 of 64 committed
 *                     palette-modes under the floor.  STILL NOT A ROW — but the REASON
 *                     changed, and the old reason is now fixed.
 *                     It used to be 0.0000-0.0049 on all four STARTERS in light mode,
 *                     with `dusk` — the Studio's default — emitting the two
 *                     BYTE-IDENTICAL at #646c7a. That was `derive.js` solving each quiet
 *                     tier independently against the canvas so they converged on the AA
 *                     floor, and it had a worse twin nothing measured: on a DARK canvas
 *                     the muted tier came out LOUDER than body on all four starters
 *                     (dusk 10.30:1 against 7.46:1). The derivation now builds the two
 *                     as one monotone ladder — muted is the quietest ink the canvas
 *                     admits, secondary is placed between it and body — so a DERIVED
 *                     theme clears this pair with room (0.052-0.083 on the starters).
 *                     What is left is HAND-AUTHORED: 29 committed palette-modes still
 *                     collapse the pair, so the row would be red the moment a Studio
 *                     author picked one of those palettes as a base — the same
 *                     "red before the author touches anything" objection, arriving from
 *                     the catalog instead of from the producer. Adding the row is
 *                     therefore palette work, not meter work; logged in the decision
 *                     note, unfixed.
 *   · muted-mark^muted exactly 0.0000 on 18 committed palette-modes, BY DESIGN — the
 *                     AUTHOR wrote the two tokens identical (onyx and the four a11y
 *                     palettes that import it, cuoio/dark, magnolia/dark and their `-dark`
 *                     twins). Note the cause: committed palettes are hand-authored and
 *                     never pass through `deriveTheme`, so it is not derive.js doing this
 *                     to them — though derive.js reaches the same place for a DERIVED
 *                     theme, keeping the author's seed for the decoration tier wherever it
 *                     already clears 3:1.  NOT A ROW.
 *   · label^body      committed worst 0.0118 (cuoio/light). `--text-label` is not a
 *                     de-emphasis tier at all — it is accent-hued EMPHASIS, and on the
 *                     palettes with chroma to spare it is separated by hue rather than by
 *                     a lightness step (laguna C 0.084 vs body 0.030; indaco 0.122 vs
 *                     0.074).  NOT A ROW — but do not read the 0.0118 as hue separation
 *                     doing its job: on cuoio, label #6F604F and body #6b5d4f decompose
 *                     to dL 0.0109, da -0.0002, db 0.0045, which is no hue distinction at
 *                     all, and the label sits ΔE 0.0638 from the accent it is supposed to
 *                     carry. That tier has collapsed onto body on that palette and
 *                     nothing measures it; see the decision note §5.
 *
 * Present at BOTH audit levels: separation is a different predicate, not a stricter
 * contrast bar, so the gate/full split does not apply to it.
 */
function separationPairs() {
  return [
    ['text-muted', 'text-body', SEPARATION_FLOOR, 'muted-separation'],
    ['text-secondary', 'text-body', SEPARATION_FLOOR, 'secondary-separation'],
  ];
}

/**
 * Evaluate one `[quiet, loud, floor, role]` separation pair against a resolved map.
 *
 * Mirrors `evalPair`'s status vocabulary exactly — `missing` / `skipped` / `pass` /
 * `fail` — so every consumer that partitions on `status` keeps working. It carries
 * `distance` (OKLab dE) and holds `ratio` at `null`: putting a dE in the `ratio`
 * field would send a non-ratio number to every consumer that formats one.
 */
function evalSeparation(resolved, [quiet, loud, floor, role]) {
  const quietRaw = resolved[quiet];
  const loudRaw = resolved[loud];
  if (quietRaw == null || loudRaw == null) {
    return { kind: 'separation', quiet, loud, role, floor, status: 'missing', ratio: null, distance: null };
  }
  // `resolveVars` leaves `color-mix(...)` (and anything else it cannot reduce)
  // verbatim. A pair standing on one of those is SKIPPED, never silently passed —
  // the same call the contrast rows make, for the same reason. It also keeps
  // unreadable values away from `oklabDistance`, which THROWS rather than returning
  // NaN; an exception here takes out the Studio's whole audit panel, not one row.
  if (!isHex(quietRaw) || !isHex(loudRaw)) {
    return {
      kind: 'separation', quiet, loud, role, floor, status: 'skipped', ratio: null, distance: null,
      quietHex: quietRaw, loudHex: loudRaw,
      // WHICH operand could not be read, so a caller can say so instead of
      // rendering an unexplained warning. See `auditVars`'s `skipped` view.
      unreadable: [isHex(quietRaw) ? null : quiet, isHex(loudRaw) ? null : loud].filter(Boolean),
    };
  }
  const quietHex = readableHex(quietRaw);
  const loudHex = readableHex(loudRaw);
  const distance = oklabDistance(quietHex, loudHex);
  return {
    kind: 'separation',
    quiet,
    loud,
    role,
    floor,
    quietHex,
    loudHex,
    distance,
    ratio: null,
    // FAIL CLOSED — see evalPair. Unreachable behind the `isHex` gate above, and kept
    // as insurance for the day that gate widens; the reachable half of the contract
    // ("nothing unmeasurable becomes a pass, and nothing throws") is pinned as a
    // property test rather than by this line.
    status: Number.isFinite(distance) && distance >= floor ? 'pass' : 'fail',
  };
}

/** Evaluate one `[fill, ink, threshold, role]` pair against a resolved map. */
function evalPair(resolved, [fill, ink, threshold, role]) {
  const fillRaw = resolved[fill];
  const inkRaw = resolved[ink];
  if (fillRaw == null || inkRaw == null) {
    return { kind: 'contrast', fill, ink, role, threshold, status: 'missing', ratio: null };
  }
  if (!isHex(fillRaw) || !isHex(inkRaw)) {
    return {
      kind: 'contrast', fill, ink, role, threshold, status: 'skipped', ratio: null,
      fillHex: fillRaw, inkHex: inkRaw,
      unreadable: [isHex(fillRaw) ? null : fill, isHex(inkRaw) ? null : ink].filter(Boolean),
    };
  }
  const fillHex = readableHex(fillRaw);
  const inkHex = readableHex(inkRaw);
  const ratio = contrastRatio(fillHex, inkHex);
  return {
    kind: 'contrast',
    fill,
    ink,
    role,
    threshold,
    fillHex,
    inkHex,
    ratio,
    // FAIL CLOSED, explicitly. `NaN >= threshold` is already false, but a check that
    // relies on that is one refactor away from `!(ratio < threshold)` and a silent
    // pass on an unreadable operand.
    status: Number.isFinite(ratio) && ratio >= threshold ? 'pass' : 'fail',
  };
}

/**
 * Audit a token map for one mode. `level` selects how much of the CONTRAST
 * contract is checked: `'gate'` (default) only what the shipped contrast gate
 * asserts, `'full'` adds the content-tier and accent-container pairs.
 *
 * It does NOT select separation rows — those are a different predicate, not a
 * stricter contrast bar, and they are present at both levels. So `'gate'` is
 * "the gate's contrast pairs, plus the separation tier", and two older tests
 * named for gate parity (`theme-derive`, `theme-serialize`) are held to that
 * slightly stricter bar by design: the derivation is the producer this tier
 * exists to be able to indict.
 *
 * Returns `{ mode, level, results, separation, failures, missing, skipped, passed, total, ok }`.
 * `results` holds BOTH row kinds (see the module header); `separation` is a view
 * over the `kind === 'separation'` subset of the same rows.
 *
 * ── `skipped` COUNTS AGAINST `ok`, and it did not use to ────────────────────
 *
 * A row whose operand this module cannot read (`readableHex` → null) is
 * `skipped`, and the verdict counted `skipped` as neither a failure nor a
 * missing token — so an UNREADABLE palette reported a clean bill of health.
 * Measured: a map of all 107 contract tokens set to `oklch(50% 0.1 250)`
 * returned `ok: true` with **every single row skipped**. Nothing was ever
 * checked and the answer was yes.
 *
 * That was never load-bearing while the pickers were the only producer — they
 * emit hex and nothing else — but hand-editing (the CSS view,
 * `engineering/decisions/2026-08-25-hand-editing-generated-assets.md`) is
 * precisely where `oklch()` / `color-mix()` / `#RRGGBBAA` arrive, and "silently
 * reporting a clean bill of health on an unreadable theme is the one outcome not
 * available."
 *
 * So `ok` now requires that every row was actually MEASURED. The distinction a
 * consumer must keep is that a skipped row is **not a failure** — it is an
 * absence of evidence, and a surface that paints it red says something false in
 * the other direction. `docs/src/components/studio/audit-meter.ts` ranks it
 * between the two and the panel gives it its own tier.
 */
function auditVars(vars, { mode = 'light', level = 'gate' } = {}) {
  const resolved = resolveVars(vars, mode);
  const pairs = level === 'full' ? [...contractPairs(), ...contentPairs()] : contractPairs();
  // Separation rows go LAST so a consumer reading `results` in order sees the
  // contrast contract first, exactly as it did before this tier existed.
  const results = [
    ...pairs.map(p => evalPair(resolved, p)),
    ...separationPairs().map(p => evalSeparation(resolved, p)),
  ];
  const failures = results.filter(r => r.status === 'fail');
  const missing = results.filter(r => r.status === 'missing');
  const skipped = results.filter(r => r.status === 'skipped');
  const passed = results.filter(r => r.status === 'pass');
  return {
    mode,
    level,
    results,
    // The separation rows on their own, for a caller that wants the tier without
    // re-deriving the `kind` filter. They are ALSO in `results` — this is a view,
    // not a second population, so `ok` counts each row exactly once.
    separation: results.filter(r => r.kind === 'separation'),
    failures,
    missing,
    // Rows this module could not MEASURE — a non-hex or translucent operand. Each
    // carries `unreadable`, the token name(s) that could not be read.
    skipped,
    passed: passed.length,
    total: results.length,
    // Every row measured, and every measured row passed. A skipped row is not a
    // failure; it is a hole in the evidence, and a verdict that ignores it is a
    // claim nobody checked.
    ok: failures.length === 0 && missing.length === 0 && skipped.length === 0,
  };
}

/** Audit both canvas modes; `ok` is true only if both pass. */
function auditBoth(vars, { level = 'gate' } = {}) {
  const light = auditVars(vars, { mode: 'light', level });
  const dark = auditVars(vars, { mode: 'dark', level });
  return { light, dark, ok: light.ok && dark.ok };
}

/**
 * A single foreground/background reading for the live meter — the numbers the
 * Workbench paints beside each editable pair.
 */
function meter(fgHex, bgHex) {
  const ratio = contrastRatio(fgHex, bgHex);
  return {
    ratio,
    rounded: Math.round(ratio * 100) / 100,
    AA: ratio >= 4.5,
    AALarge: ratio >= 3,
    AAA: ratio >= 7,
  };
}

module.exports = {
  resolveVars,
  readableHex,
  callArgs,
  aliasOf,
  MAX_COLOR_CHARS,
  contractPairs,
  contentPairs,
  separationPairs,
  SEPARATION_FLOOR,
  auditVars,
  auditBoth,
  meter,
};

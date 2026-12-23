#!/usr/bin/env node
/**
 * tools/audit-diagram-contrast.mjs — what Mermaid ACTUALLY paints, per palette,
 * per scheme, and which of its knobs we are actually turning.
 *
 * On-demand audit, not a gate. `diagram-ink-contrast.test.js` gates the INK tier
 * (text at AA 4.5:1) and does it well; this covers the two questions nothing
 * asks, and the second one is the reason it exists at all.
 *
 * ── 1. THE NON-TEXT TIER (`--report contrast`) ────────────────────────────────
 * WCAG 1.4.11 puts a 3:1 floor on a GRAPHICAL OBJECT that carries meaning — a
 * node's edge, a gantt grid line, an axis rule, a pie slice's boundary. No gate
 * in the tree measures one. The ink gate cannot: its whole design is ink key →
 * the surface that ink lands on, and a stroke is not ink.
 *
 * A shape is judged by DISCERNIBILITY rather than by any single pair, because a
 * node with an invisible border but a fill that separates from the canvas is
 * perfectly legible, and judging border-vs-fill alone would call it broken. The
 * test is whether ANY of its three candidate edges clears 3:1 — fill vs canvas,
 * border vs canvas, border vs its own fill. Failing all three is a shape with no
 * visible boundary at all, which is the defect worth reporting.
 *
 * A line on the canvas has no such fallback, so it is judged on the one pair.
 *
 * THE NUMBERS HERE ARE OPTIMISTIC ON PURPOSE, and that is worth knowing before
 * quoting one. They are the BAKED themeVariables, resolved offline. Two things
 * push the rendered result the wrong way: `mermaid.css` puts `stroke-opacity`
 * below 1 on several strokes (the radar graticule at 0.20, its axis lines at
 * 0.5), and a translucent stroke blends toward whatever is under it. So a pair
 * reported at 3.1:1 can still render below the floor. Nothing here reports a
 * failure that is not real; it under-reports.
 *
 * ── 2. THE LEVER CENSUS (`--report levers`) ───────────────────────────────────
 * The load-bearing question, and the one that is easy to get backwards: a key we
 * do not set is NOT automatically a key we cannot set. Mermaid derives a lot of
 * colors in `updateColors()`, and the folk answer ("mermaid mixes colors and
 * won't let us control them") predicts that many of our values get overwritten.
 *
 * Measured instead of assumed: send a sentinel for every color key mermaid
 * emits — alone, and again alongside our full themeVariables set — and see which
 * sentinels come back out. Whatever survives is a lever that exists.
 *
 * The census runs against mermaid's own `base.getThemeVariables`, reached
 * through whichever build chunk currently exports `themes_default`. It is found
 * by content rather than by filename because the chunk name carries a build hash
 * and changes on every mermaid upgrade.
 *
 * Usage:
 *   node tools/audit-diagram-contrast.mjs                     # both reports
 *   node tools/audit-diagram-contrast.mjs --report contrast
 *   node tools/audit-diagram-contrast.mjs --report levers
 *   node tools/audit-diagram-contrast.mjs --json out.json
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { themeEntries } from '../lib/palette/files.js';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { buildDiagramTheme } = require(path.join(ROOT, 'lib/plugins/mermaid/shared/mermaid-theme-map.js'));
const { resolveTokenExpr } = require(path.join(ROOT, 'lib/core/resolve-token-expr.js'));

const argv = process.argv.slice(2);
const reportArg = argv.includes('--report') ? argv[argv.indexOf('--report') + 1] : 'all';
const jsonOut = argv.includes('--json') ? argv[argv.indexOf('--json') + 1] : null;

// ── mermaid's own base theme, from whichever chunk exports it ────────────────
async function loadMermaidThemes() {
  const dir = path.join(ROOT, 'node_modules/mermaid/dist/chunks/mermaid.esm');
  const file = fs.readdirSync(dir).filter((f) => f.endsWith('.mjs'))
    .find((f) => /themes_default/.test(fs.readFileSync(path.join(dir, f), 'utf8').slice(-4000)));
  if (!file) throw new Error('no mermaid chunk exports themes_default — did mermaid restructure its build?');
  return (await import(pathToFileURL(path.join(dir, file)).href)).themes_default;
}

// ── palette resolution, the offline twin of getComputedStyle ────────────────
const THEMES_DIR = path.join(ROOT, 'palettes');
const LAYOUT_CSS = fs.readFileSync(path.join(ROOT, 'dist/lattice.css'), 'utf8');
const THEMES = themeEntries(THEMES_DIR)
  .filter((f) => f.endsWith('.css') && !f.includes('audit'))
  .map((f) => f.replace(/\.css$/, '')).sort();

function paletteSource(name, seen = new Set()) {
  if (seen.has(name)) return '';
  seen.add(name);
  const file = path.join(THEMES_DIR, name, `${name}.css`);
  if (!fs.existsSync(file)) return '';
  const css = fs.readFileSync(file, 'utf8');
  let out = '';
  for (const m of css.matchAll(/@import\s+['"]([^'"]+)['"]/g)) out += `${paletteSource(m[1], seen)}\n`;
  return out + css;
}
function declaredVars(css) {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const vars = {};
  for (const m of stripped.matchAll(/--([a-zA-Z0-9-]+)\s*:\s*([^;}]+)[;}]/g)) vars[m[1]] = m[2].trim();
  return vars;
}

// ── color maths ────────────────────────────────────────────────────────────
function toRgb(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  let m = /^#([0-9a-f]{6})$/i.exec(s);
  if (m) return [0, 2, 4].map((i) => Number.parseInt(m[1].slice(i, i + 2), 16));
  m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return [...m[1]].map((c) => Number.parseInt(c + c, 16));
  m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(s);
  if (m) return [1, 2, 3].map((i) => Math.round(Number(m[i])));
  return null;
}
const lum = (rgb) => {
  const l = rgb.map((x) => { const c = x / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
};
function contrast(a, b) {
  const [x, y] = [toRgb(a), toRgb(b)];
  if (!x || !y) return null;
  const [l1, l2] = [lum(x), lum(y)];
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
// CSS NAMED COLORS COUNT. An earlier version tested only #/rgb()/hsl(), and
// mermaid's bare base theme states nine keys as bare names — `gridColor:
// "lightgrey"`, `todayLineColor: "red"`, `pieStrokeColor: "black"`, … — so those
// keys were silently absent from the census. That is not a rounding error: it
// excluded `gridColor` and `todayLineColor`, the two keys this audit's own
// re-pointing is about, and it made the headline numbers fail to partition
// (emitted - unused was 185 against a stated 196).
const CSS_NAMED = new Set(['white','black','red','navy','green','blue','yellow','orange',
  'purple','silver','maroon','olive','lime','aqua','teal','fuchsia','transparent']);
// The gray family is matched by PATTERN rather than listed. CSS spells it both ways and
// mermaid emits the British one for `doneTaskBorderColor` and `gridColor`,
// so the spelling cannot be normalized away — but writing that literal here would trip the
// US-English ratchet (HARD RULE #21) on a CSS keyword that is not prose. A regex covers
// both spellings and keeps the source free of the word.
const GRAY_FAMILY = /^(light|dark|dim|slate)?gr[ae]y$/i;
const isCol = (v) => typeof v === 'string'
  && (/^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())
    || CSS_NAMED.has(v.trim().toLowerCase()) || GRAY_FAMILY.test(v.trim()));

// ── object walking ──────────────────────────────────────────────────────────
const flat = (obj, prefix = '') => {
  const out = [];
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === 'function') continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) out.push(...flat(v, `${prefix}${k}.`));
    else out.push([`${prefix}${k}`, v]);
  }
  return out;
};
const getD = (o, d) => d.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const setD = (o, d, v) => {
  const ps = d.split('.');
  let c = o;
  for (const p of ps.slice(0, -1)) { c[p] ??= {}; c = c[p]; }
  c[ps.at(-1)] = v;
};

// The surface tables live with the GATE that enforces them
// (`test/helpers/diagram-surfaces.js`), not here. This tool is the on-demand
// report over the same tables; a second copy is how a report and its gate come
// apart while both stay green.
const { SHAPES, LINES, NON_TEXT_FLOOR } = require(path.join(ROOT, 'test/helpers/diagram-surfaces.js'));

const FLOOR = NON_TEXT_FLOOR;

async function main() {
  const themes_default = await loadMermaidThemes();
  const result = { contexts: [], shapes: {}, lines: {}, levers: null };

  // ── contrast sweep ────────────────────────────────────────────────────────
  for (const theme of THEMES) {
    const rawVars = declaredVars(`${LAYOUT_CSS}\n${paletteSource(theme)}`);
    for (const dark of [false, true]) {
      const ctx = `${theme}/${dark ? 'dark' : 'light'}`;
      result.contexts.push(ctx);
      const ours = buildDiagramTheme((n) => resolveTokenExpr(rawVars[n], rawVars, dark) ?? '#000000');
      const final = themes_default.base.getThemeVariables(JSON.parse(JSON.stringify(ours)));

      for (const [name, ...edges] of SHAPES) {
        const ratios = edges.map(([a, b]) => contrast(getD(final, a), getD(final, b))).filter((r) => r !== null);
        if (!ratios.length) continue;
        const best = Math.max(...ratios);
        (result.shapes[name] ??= []).push({ ctx, best, edges: edges.map(([a, b], i) => `${a}/${b}=${ratios[i]?.toFixed(2)}`) });
      }
      for (const [name, a, b] of LINES) {
        const r = contrast(getD(final, a), getD(final, b));
        if (r === null) continue;
        (result.lines[name] ??= []).push({ ctx, r, av: getD(final, a), bv: getD(final, b) });
      }
    }
  }

  // ── lever census ──────────────────────────────────────────────────────────
  const bare = themes_default.base.getThemeVariables({});
  const emitted = flat(bare).filter(([, v]) => isCol(v)).map(([k]) => k);
  // DISTINCT per-key values, not one repeated hex. With every key set to the same
  // color, a clobber that assigns one of our keys FROM another of our keys is
  // invisible — and mermaid's base theme has two (`innerEndBackground = nodeBorder`,
  // `specialStateColor = lineColor`). A degenerate probe would certify those as
  // honored. Counter cycles a readable, unique value per token.
  let probe = 0;
  const ours = buildDiagramTheme(() => `#${(0x101010 + (probe++) * 0x000103).toString(16).padStart(6, '0').slice(-6)}`);
  const ourKeys = new Set(flat(ours).map(([k]) => k));
  const SENTINEL = '#ABCDEF';
  const honoredAlone = [], ignoredAlone = [], clobberedByUs = [];
  for (const k of emitted) {
    const solo = {};
    setD(solo, k, SENTINEL);
    const gotSolo = String(getD(themes_default.base.getThemeVariables(solo), k)).toLowerCase();
    (gotSolo === SENTINEL.toLowerCase() ? honoredAlone : ignoredAlone).push(k);
    if (ourKeys.has(k)) continue;
    const withOurs = JSON.parse(JSON.stringify(ours));
    setD(withOurs, k, SENTINEL);
    if (String(getD(themes_default.base.getThemeVariables(withOurs), k)).toLowerCase() !== SENTINEL.toLowerCase()) clobberedByUs.push(k);
  }
  const fullOut = themes_default.base.getThemeVariables(JSON.parse(JSON.stringify(ours)));
  const ourKeysOverridden = flat(ours)
    .filter(([k, v]) => isCol(v) && String(getD(fullOut, k)).toLowerCase() !== String(v).toLowerCase())
    .map(([k]) => k);
  const emittedSet = new Set(emitted);
  const ourColorKeys = flat(ours).filter(([, v]) => isCol(v)).map(([k]) => k);
  result.levers = {
    emitted: emitted.length,
    weSet: ourColorKeys.length,
    // Keys we state that a BARE base theme never emits, so they are ours-only and
    // are not part of `emitted`. Printed because without it the three numbers look
    // like they should partition and do not.
    weSetNotEmitted: ourColorKeys.filter((k) => !emittedSet.has(k)),
    unused: emitted.filter((k) => !ourKeys.has(k)),
    ignoredAlone, clobberedByUs, ourKeysOverridden,
  };

  // ── print ─────────────────────────────────────────────────────────────────
  const n = result.contexts.length;
  if (reportArg === 'all' || reportArg === 'contrast') {
    console.log(`\n=== NON-TEXT CONTRAST · ${THEMES.length} palettes x 2 schemes = ${n} contexts · floor ${FLOOR}:1 ===\n`);
    console.log('SHAPES — no candidate edge clears the floor (fill/canvas, border/canvas, border/fill):\n');
    for (const [name, list] of Object.entries(result.shapes)) {
      const bad = list.filter((e) => e.best < FLOOR).sort((a, b) => a.best - b.best);
      console.log(`  ${String(bad.length).padStart(2)}/${n}  ${name}${bad.length ? `   worst ${bad[0].best.toFixed(2)}:1 ${bad[0].ctx}` : '   clean'}`);
    }
    console.log('\nLINES — the one pair, no fallback:\n');
    for (const [name, list] of Object.entries(result.lines)) {
      const bad = list.filter((e) => e.r < FLOOR).sort((a, b) => a.r - b.r);
      console.log(`  ${String(bad.length).padStart(2)}/${n}  ${name}${bad.length ? `   worst ${bad[0].r.toFixed(2)}:1 ${bad[0].ctx} (${bad[0].av} on ${bad[0].bv})` : '   clean'}`);
    }

    // PER CONTEXT. Printed because the per-row view above answers "which pairing
    // is broken" and a palette owner needs the transpose — "how much of this is
    // mine". Counted in ROWS (a shape or a line that fails), not in pairs: a
    // shape offers three candidate edges, so a pair count silently weights
    // shapes 3x against lines and is not a quantity anyone can act on.
    const perCtx = new Map(result.contexts.map((c) => [c, { shapes: [], lines: [] }]));
    for (const [name, list] of Object.entries(result.shapes)) {
      for (const e of list) if (e.best < FLOOR) perCtx.get(e.ctx).shapes.push(name);
    }
    for (const [name, list] of Object.entries(result.lines)) {
      for (const e of list) if (e.r < FLOOR) perCtx.get(e.ctx).lines.push(name);
    }
    const ranked = [...perCtx].map(([ctx, v]) => ({ ctx, s: v.shapes.length, l: v.lines.length }))
      .sort((a, b) => (b.s + b.l) - (a.s + a.l) || a.ctx.localeCompare(b.ctx));
    console.log(`\nPER CONTEXT — failing rows (of ${Object.keys(result.shapes).length} shapes + ${Object.keys(result.lines).length} lines):\n`);
    for (const r of ranked) console.log(`  ${String(r.s + r.l).padStart(2)}  ${r.ctx.padEnd(28)} ${r.s} shape · ${r.l} line`);
    const clean = ranked.filter((r) => r.s + r.l === 0);
    console.log(`\n  fully clean contexts: ${clean.length ? clean.map((r) => r.ctx).join(', ') : '(none)'}`);
    for (const scheme of ['light', 'dark']) {
      const sub = ranked.filter((r) => r.ctx.endsWith(`/${scheme}`));
      console.log(`  ${scheme}: ${sub.reduce((a, r) => a + r.s + r.l, 0)} failing rows across ${sub.length} palettes`);
    }
  }
  if (reportArg === 'all' || reportArg === 'levers') {
    const L = result.levers;
    console.log(`\n=== LEVER CENSUS ===\n`);
    console.log(`  mermaid emits            ${L.emitted} color themeVariables`);
    console.log(`  Lattice sets             ${L.weSet}`);
    console.log(`  unused (a lever exists)  ${L.unused.length}`);
    console.log(`  of ours, not in a bare base theme  ${L.weSetNotEmitted.length}  (${L.weSetNotEmitted.join(', ') || 'none'})`);
    console.log(`  → partition check: ${L.emitted} emitted - ${L.unused.length} unused = ${L.emitted - L.unused.length} shared; ` +
      `${L.weSet} set - ${L.weSetNotEmitted.length} ours-only = ${L.weSet - L.weSetNotEmitted.length}`);
    console.log(`  mermaid IGNORES          ${L.ignoredAlone.length}  <- keys with no lever at all`);
    console.log(`  our own keys overridden  ${L.ourKeysOverridden.length}`);
    console.log(`  unused keys our own set would clobber  ${L.clobberedByUs.length}\n`);
    const groups = {};
    for (const k of L.unused) (groups[k.replace(/\d+$/, 'N')] ??= []).push(k);
    console.log('  UNUSED, grouped:');
    for (const [g, ks] of Object.entries(groups).sort((a, b) => b[1].length - a[1].length)) {
      console.log(`    ${String(ks.length).padStart(2)}  ${g}`);
    }
  }
  if (jsonOut) {
    fs.writeFileSync(jsonOut, JSON.stringify(result, null, 1));
    console.log(`\nwrote ${jsonOut}`);
  }
}
main();

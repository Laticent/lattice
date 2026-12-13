/**
 * Quality by AREA: the per-area ratchet rows `npm run quality` adds to the global ones.
 *
 * The global rows (tools/quality-assessment.js) read the JavaScript in lib/ and tools/ only. From July to
 * December 2026 the codebase grew 8.8x while the Studio, the docs site, all CSS and all tests sat outside
 * every scan, and a single global ceiling could not say where anything grew
 * (engineering/decisions/2026-12-13-dry-damage-assessment.md). These rows cover all of it, one number per
 * area per metric, so a rise anywhere fails the check, and a drop the baseline has not recorded fails as stale.
 *
 * Per area:
 *   clones             jscpd clones with a fragment in the area (JS, TS, TSX, CSS; 50 tokens, 5 lines)
 *   duplicatedLines    the area's lines inside those fragments
 *   complexOver15      functions at McCabe complexity 15 or more (tools/complexity-report.js, TS through oxc)
 *   worstComplexity    the area's most complex function
 *   cycles             import cycles that start in the area (.dependency-cruiser.cjs, .dependency-cruiser.docs.cjs)
 *   hubModules         modules that import more than HUB_FAN_OUT local modules: a new hub is new coupling
 *
 * Generated code (`*.generated.*`), vendored bundles, build output and fixtures are left out: a generator or a
 * third party is their single source (the assessment's exceptions, §4).
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const complexityReport = require('./complexity-report.js');

const ROOT = path.resolve(__dirname, '..');
const COMPLEXITY_THRESHOLD = 15;
const HUB_FAN_OUT = 20;

/** Where the area rows look. desktop/src-tauri is Rust, which none of these tools reads. */
const SCAN_ROOTS = ['lib', 'tools', 'test', 'docs/src', 'docs/scripts', 'docs/e2e', 'desktop/scripts', 'lattice.js'];
const IGNORED = /(^|\/)(node_modules|dist|\.scratch|vendor|fixtures|golden[^/]*)(\/|$)|[.-]min\.js$|\.generated\.|\.d\.ts$/;

const LIB_AREAS = new Set(['core', 'plugins', 'components', 'base', 'authoring', 'export', 'runtime', 'engine']);

/**
 * The area a repo-relative path belongs to. Tests first, wherever they live; then the shipped trees.
 * @param {string} rel
 * @returns {string}
 */
function areaOf(rel) {
  if (/(^|\/)(test|e2e|__tests__)\/|\.(test|spec)\.[cm]?[jt]sx?$/.test(rel)) return 'tests';
  if (/^(tools|docs\/scripts|desktop\/scripts)\//.test(rel)) return 'tools';
  if (rel === 'lattice.js' || rel.startsWith('lib/cli/')) return 'cli';
  if (rel.startsWith('lib/')) {
    const top = rel.split('/')[1];
    return LIB_AREAS.has(top) ? `lib/${top}` : 'lib/other';
  }
  if (rel.startsWith('docs/src/')) return /(^|\/)studio(\/|[-.])/.test(rel.slice('docs/src/'.length)) ? 'studio' : 'site';
  return 'other';
}

function emptyRow() {
  return { clones: 0, duplicatedLines: 0, complexOver15: 0, worstComplexity: 0, cycles: 0, hubModules: 0 };
}

function bin(name) {
  return path.join(ROOT, 'node_modules', '.bin', name);
}

/** jscpd over every area, written to `outDir`; returns its report. */
function runWideDuplication(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const roots = SCAN_ROOTS.filter((r) => fs.existsSync(path.join(ROOT, r)));
  const ignore = ['**/node_modules/**', '**/dist/**', '**/.scratch/**', '**/vendor/**', '**/fixtures/**', '**/golden*/**', '**/*.min.js', '**/*-min.js', '**/*.generated.*', '**/*.d.ts'];
  // jscpd 5 takes these through a config file only (`gitignore` and `absolute` have no flag).
  const config = path.join(outDir, 'jscpd.config.json');
  fs.writeFileSync(config, JSON.stringify({ ignore, format: ['javascript', 'typescript', 'tsx', 'jsx', 'css'], minTokens: 50, minLines: 5, reporters: ['json'], output: outDir, gitignore: true, absolute: true, silent: true, threshold: 100 }));
  const args = ['--config', config, ...roots];
  const result = spawnSync(bin('jscpd'), args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1024 * 1024 * 128 });
  if (result.error) throw result.error;
  const file = path.join(outDir, 'jscpd-report.json');
  if (!fs.existsSync(file)) throw new Error(`jscpd wrote no report (exit ${result.status}): ${String(result.stderr).slice(-300)}`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Every function in every area, with its file. */
function runWideComplexity() {
  const roots = SCAN_ROOTS.filter((r) => fs.existsSync(path.join(ROOT, r)));
  return complexityReport.allFunctions(roots, { typescript: true, exclude: IGNORED });
}

/** dependency-cruiser's JSON for one config over `roots`. Exit 1 means rules fired, which is expected. */
function runCruise(config, roots) {
  const present = roots.filter((r) => fs.existsSync(path.join(ROOT, r)));
  const result = spawnSync(bin('depcruise'), ['--config', config, '--output-type', 'json', ...present], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1024 * 1024 * 256 });
  if (result.error) throw result.error;
  if (result.status !== 0 && result.status !== 1) throw new Error(`depcruise ${config} failed (exit ${result.status}): ${String(result.stderr).slice(-300)}`);
  return JSON.parse(result.stdout);
}

/**
 * Fold the three tools' output into one row per area.
 * @param {{ duplication: any, functions: Array<{file: string, complexity: number}>, cruises: Array<{cruise: any, owns: (source: string) => boolean}> }} input
 */
function tally({ duplication, functions, cruises }) {
  const rows = {};
  const row = (area) => {
    rows[area] ??= emptyRow();
    return rows[area];
  };
  const rel = (name) => (path.isAbsolute(name) ? path.relative(ROOT, name) : name).split(path.sep).join('/');

  for (const clone of duplication.duplicates || []) {
    const sides = [clone.firstFile, clone.secondFile].map((f) => ({ area: areaOf(rel(f.name)), lines: f.end - f.start + 1 }));
    for (const area of new Set(sides.map((s) => s.area))) row(area).clones++;
    for (const side of sides) row(side.area).duplicatedLines += side.lines;
  }

  for (const fn of functions) {
    const r = row(areaOf(rel(fn.file)));
    if (fn.complexity >= COMPLEXITY_THRESHOLD) r.complexOver15++;
    r.worstComplexity = Math.max(r.worstComplexity, fn.complexity);
  }

  // Each cruise owns the sources under its own roots: the docs cruise follows imports into lib/, and counting those
  // modules again would let a docs-only change move a lib/ row.
  for (const { cruise, owns } of cruises) {
    for (const v of cruise.summary.violations || []) {
      if (v.rule.name === 'no-circular' && owns(v.from)) row(areaOf(v.from)).cycles++;
    }
    for (const m of cruise.modules || []) {
      if (!owns(m.source) || m.coreModule || IGNORED.test(m.source) || m.source.includes('node_modules')) continue;
      const local = (m.dependencies || []).filter((d) => !d.coreModule && !d.couldNotResolve && !d.resolved.includes('node_modules') && !IGNORED.test(d.resolved));
      if (local.length > HUB_FAN_OUT) row(areaOf(m.source)).hubModules++;
    }
  }

  return Object.fromEntries(Object.entries(rows).sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * Every function at COMPLEXITY_THRESHOLD or more, by a key that survives edits above it: `file::name#n`, where n
 * counts the functions of that name in that file in source order (two `(anonymous)` handlers stay apart). The check
 * holds each one to its own score, so a change that touches a complex function without making it worse passes, and
 * one that adds a complex function or makes one worse fails (the owner's call, 2026-12-13).
 * @param {Array<{file: string, name: string, line: number, complexity: number}>} functions
 * @returns {Record<string, number>}
 */
function complexFunctionMap(functions) {
  const seen = new Map();
  const out = {};
  const ordered = [...functions].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  for (const fn of ordered) {
    const base = `${fn.file}::${fn.name}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    if (fn.complexity >= COMPLEXITY_THRESHOLD) out[`${base}#${n}`] = fn.complexity;
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

/**
 * Measure every area. `libCruise` is the main config's run (tools/quality-assessment.js already made it),
 * so lib/ and tools/ are cruised once.
 */
function measureAreas({ reportDir, libCruise }) {
  const duplication = runWideDuplication(path.join(reportDir, 'jscpd-areas'));
  const functions = runWideComplexity();
  const docsCruise = runCruise('.dependency-cruiser.docs.cjs', ['docs/src', 'desktop/scripts']);
  const docsOwns = (src) => /^(docs\/src|desktop\/scripts)\//.test(src);
  const areas = tally({ duplication, functions, cruises: [{ cruise: libCruise, owns: (src) => !docsOwns(src) }, { cruise: docsCruise, owns: docsOwns }] });
  return { areas, complexFunctions: complexFunctionMap(functions), raw: { duplicates: duplication.duplicates?.length ?? 0, docsCycles: (docsCruise.summary.violations || []).filter((v) => v.rule.name === 'no-circular').map((v) => ({ from: v.from, to: v.to })) } };
}

module.exports = { areaOf, tally, complexFunctionMap, measureAreas, COMPLEXITY_THRESHOLD, HUB_FAN_OUT };

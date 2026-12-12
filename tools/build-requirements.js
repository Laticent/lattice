#!/usr/bin/env node
/**
 * tools/build-requirements.js — writes docs/src/content/docs/reference/requirements.md, the
 * functional and non-functional requirements page, from engineering/requirements/requirements.yml.
 *
 * The YAML is the one source (plan and approval: GitHub issue #4109). Each requirement names what is
 * guaranteed, its value, and its evidence: tests, checks and sources. A measured value is never
 * typed: `{{path#dot.key}}` in a value is read from that JSON file at build time.
 *
 * THE ENFORCEMENT LABEL IS DERIVED, NEVER DECLARED. Each test or check is matched to the CI lane
 * that runs it, using the lane's own globs read out of package.json and docs/vitest.config.ts. A
 * requirement is Gated when one of its tests runs in a job the `ci` gate needs, Nightly when the
 * best it has is a scheduled run that reports, and Documented when no CI lane runs anything for
 * it. `unverified:` marks a claim that needs a surface CI can't reach (a real device). So the page
 * can't say "gated" for a test CI never runs.
 *
 * `validate()` is the drift check: a missing path, a test or check name not in its file, a lane
 * whose job left the `ci` gate, a value key that doesn't resolve, or an ID that breaks the ledger
 * (engineering/requirements/ids.txt, append only). `build:check` runs this with `--check`;
 * test/unit/docs/requirements.test.js proves each check can fail.
 *
 * Usage:  node tools/build-requirements.js [--check] [--silent]
 */

const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');

const ROOT = path.resolve(__dirname, '..');
const SRC = 'engineering/requirements/requirements.yml';
const LEDGER = 'engineering/requirements/ids.txt';
const OUT = path.join(ROOT, 'docs/src/content/docs/reference/requirements.md');
const REPO = 'https://github.com/Laticent/lattice/blob/main/';

const LABEL = { gated: 'Gated', nightly: 'Nightly', documented: 'Documented', unverified: 'Unverified' };
const NIGHTLY_GAP = 'Runs nightly and reports. A failure does not block a merge.';
const RANK = { gated: 3, nightly: 2, documented: 1 };
const ID_RE = /^(N?FR)-([A-Z0-9]+)-(\d{3})$/;
const VALUE_RE = /\{\{([^#}]+)#([^}]+)\}\}/g;

/** Real-fs access, swappable in tests. */
const realFs = {
  exists: (rel) => fs.existsSync(path.join(ROOT, rel)),
  read: (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8'),
  glob: (pattern) => fs.globSync(pattern, { cwd: ROOT }),
};

function load(io = realFs) {
  const data = yaml.load(io.read(SRC));
  const ledger = io
    .read(LEDGER)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  return { data, ledger };
}

// ---------------------------------------------------------------- CI lanes

/** The quoted globs inside an npm script, e.g. "node x.js 'test/unit/*\/*.test.js'". */
function scriptGlobs(pkgText, name) {
  const cmd = JSON.parse(pkgText).scripts?.[name] || '';
  return [...cmd.matchAll(/'([^']*\*[^']*)'/g)].map((m) => m[1]);
}

/** The files an npm script runs with `node <file>`. */
function scriptFiles(pkgText, name, prefix = '') {
  const cmd = JSON.parse(pkgText).scripts?.[name] || '';
  return [...cmd.matchAll(/node ((?:tools|scripts)\/[\w./-]+)/g)].map((m) => prefix + m[1]);
}

/** The files a workflow runs: by `npm run <script>` (read from package.json) or by `node <file>` directly. */
function workflowScriptFiles(pkgText, wf) {
  const names = new Set([...wf.matchAll(/npm run (?:--silent )?([\w:.-]+)/g)].map((m) => m[1]));
  const direct = [...wf.matchAll(/node ((?:tools|scripts)\/[\w./-]+)/g)].map((m) => m[1]);
  return [...new Set([...[...names].flatMap((n) => scriptFiles(pkgText, n)), ...direct])];
}

/**
 * Every CI lane that runs tests or checks, with the globs or file it covers. Globs are read from the
 * same strings CI runs, so a test moved out of a lane's reach loses its label.
 */
function lanes(io) {
  const pkg = io.read('package.json');
  const docsPkg = io.read('docs/package.json');
  const vitest = io.read('docs/vitest.config.ts');
  const vitestInclude = [...(/include:\s*\[([^\]]*)\]/.exec(vitest)?.[1] || '').matchAll(/'([^']+)'/g)].map((m) => `docs/${m[1]}`);
  const expand = (g) => {
    const m = /\{([^}]+)\}/.exec(g);
    return m ? m[1].split(',').map((alt) => g.replace(m[0], alt)) : [g];
  };
  return [
    { id: 'unit', cls: 'gated', workflow: 'ci.yml', job: 'unit', script: 'test:unit:shard', globs: scriptGlobs(pkg, 'test:unit:shard') },
    { id: 'integration', cls: 'gated', workflow: 'ci.yml', job: 'integration', script: 'test:integration:shard', globs: scriptGlobs(pkg, 'test:integration:shard') },
    { id: 'docs-test', cls: 'gated', workflow: 'ci.yml', job: 'docs-test', script: 'test', globs: vitestInclude.flatMap(expand) },
    { id: 'build:check', cls: 'gated', workflow: 'ci.yml', job: 'lint', script: 'build:check', files: ['tools/check-ownership.js'] },
    { id: 'lint:deck:all', cls: 'gated', workflow: 'ci.yml', job: 'lint', script: 'lint:deck:all', files: scriptFiles(pkg, 'lint:deck:all') },
    {
      id: 'docs-build',
      cls: 'gated',
      workflow: 'ci.yml',
      job: 'docs-build',
      script: 'build',
      files: scriptFiles(docsPkg, 'build', 'docs/'),
    },
    // Every root script the integration nightly runs (`npm run regress`, `npm run contrast:player`, …), by the files they run.
    { id: 'nightly-scripts', cls: 'nightly', workflow: 'integration-nightly.yml', script: 'regress', files: workflowScriptFiles(pkg, io.read('.github/workflows/integration-nightly.yml')) },
    { id: 'integration-nightly', cls: 'nightly', workflow: 'integration-nightly.yml', script: 'test:integration:nightly', globs: scriptGlobs(pkg, 'test:integration:nightly') },
    { id: 'e2e-nightly', cls: 'nightly', workflow: 'studio-e2e-nightly.yml', script: 'test:e2e', globs: ['docs/e2e/**/*.spec.ts'] },
  ];
}

/** The lane that runs a test or check file, or null when no CI lane does. */
function laneFor(file, ls) {
  for (const l of ls) {
    if (l.files?.includes(file)) return l;
    if (l.globs?.some((g) => path.matchesGlob(file, g))) return l;
  }
  return null;
}

/** Problems with the lanes themselves: a gated job the `ci` gate no longer needs, or a script CI stopped running. */
function laneProblems(ls, io) {
  const errors = [];
  const ci = io.read('.github/workflows/ci.yml');
  const needs = (/\n {2}ci:\n(?:[\s\S]*?\n)? {4}needs:\s*\[([^\]]*)\]/.exec(ci)?.[1] || '').split(',').map((s) => s.trim());
  for (const l of ls) {
    const wf = io.read(`.github/workflows/${l.workflow}`);
    if (l.cls === 'gated' && !needs.includes(l.job)) errors.push(`lane ${l.id}: job "${l.job}" is not in the ci gate's needs`);
    if (!new RegExp(`npm (run )?(--silent )?${l.script.replace(/[.*+?^${}()|[\]\\:]/g, '\\$&')}(\\s|$|"|')`, 'm').test(wf)) {
      errors.push(`lane ${l.id}: ${l.workflow} no longer runs \`npm ${l.script === 'test' ? 'test' : `run ${l.script}`}\``);
    }
    if (l.cls === 'nightly' && !/^\s*schedule:/m.test(wf)) errors.push(`lane ${l.id}: ${l.workflow} has no schedule`);
    if (l.globs && !l.globs.length) errors.push(`lane ${l.id}: no globs found`);
  }
  return errors;
}

/** The evidence items of a requirement, each with its lane. */
function evidenceOf(r, ls) {
  return [...(r.tests || []).map((t) => ({ ...t, kind: 'test' })), ...(r.checks || []).map((t) => ({ ...t, kind: 'check' }))].map((e) => ({ ...e, lane: laneFor(e.file, ls) }));
}

/** gated | nightly | documented | unverified, from the evidence alone. */
function enforcementOf(r, ls) {
  if (r.unverified) return 'unverified';
  let best = 'documented';
  for (const e of evidenceOf(r, ls)) if (e.lane && RANK[e.lane.cls] > RANK[best]) best = e.lane.cls;
  return best;
}

// ---------------------------------------------------------------- values

function dig(obj, dotted) {
  return dotted.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/**
 * Replace every placeholder with what it reads: `{{file.json#dot.key}}` a value from a JSON file,
 * `{{count:glob}}` how many paths match, `{{count-entries:file.json}}` the entries in a JSON array or object.
 */
function resolveValue(value, io = realFs) {
  return String(value)
    .replace(/\{\{count:([^}]+)\}\}/g, (_, glob) => {
      const n = io.glob(glob.trim()).length;
      if (!n) throw new Error(`count:${glob} matches nothing`);
      return String(n);
    })
    .replace(/\{\{count-entries:([^}]+)\}\}/g, (_, file) => {
      const v = JSON.parse(io.read(file.trim()));
      if (!v || typeof v !== 'object') throw new Error(`count-entries:${file} is not a JSON array or object`);
      return String(Array.isArray(v) ? v.length : Object.keys(v).length);
    })
    .replace(VALUE_RE, (_, file, key) => {
    const v = dig(JSON.parse(io.read(file.trim())), key.trim());
    if (v === undefined || v === null || typeof v === 'object') {
      throw new Error(`value key ${file}#${key} does not resolve to a number or string`);
    }
    return typeof v === 'number' ? v.toLocaleString('en-US') : String(v);
  });
}

// ---------------------------------------------------------------- the drift check

/** A source: a repo path, or a docs-site route (/x/y/) checked against the content folder. */
function sourceExists(src, io) {
  if (src.startsWith('/')) {
    const slug = src.replace(/#.*$/, '').replace(/^\/|\/$/g, '');
    const base = `docs/src/content/docs/${slug}`;
    return ['.md', '.mdx', '/index.md', '/index.mdx'].some((ext) => io.exists(base + ext));
  }
  return io.exists(src.replace(/#.*$/, ''));
}

/** Returns a list of problems; empty means the source is sound. */
function validate({ data, ledger }, io = realFs) {
  const ls = lanes(io);
  const errors = laneProblems(ls, io);
  const cats = new Set((data.categories || []).map((c) => c.id));
  const seen = new Set();
  const retired = new Set(data.retired || []);

  for (const r of data.requirements || []) {
    const where = r.id || '(no id)';
    const m = ID_RE.exec(r.id || '');
    if (!m) {
      errors.push(`${where}: ID must look like FR-AUTH-001 or NFR-PERF-001`);
      continue;
    }
    if (!cats.has(`${m[1]}-${m[2]}`)) errors.push(`${where}: unknown category ${m[1]}-${m[2]}`);
    if (seen.has(r.id)) errors.push(`${where}: duplicate ID`);
    seen.add(r.id);
    if (retired.has(r.id)) errors.push(`${where}: ID is retired and can't be reused`);
    if (!ledger.includes(r.id)) errors.push(`${where}: not in ${LEDGER}; add it there`);
    for (const k of ['title', 'guarantee', 'value']) if (!r[k]) errors.push(`${where}: missing ${k}`);
    if ('enforcement' in r) errors.push(`${where}: enforcement is derived from the evidence; remove the field`);
    try {
      resolveValue(r.value || '', io);
    } catch (e) {
      errors.push(`${where}: ${e.message}`);
    }
    for (const src of r.sources || []) if (!sourceExists(src, io)) errors.push(`${where}: source ${src} does not exist`);
    for (const e of evidenceOf(r, ls)) {
      if (!io.exists(e.file)) errors.push(`${where}: ${e.kind} file ${e.file} does not exist`);
      else if (!e.name) errors.push(`${where}: ${e.kind} ${e.file} names no ${e.kind === 'test' ? 'test' : 'check'}`);
      else if (!io.read(e.file).includes(e.name)) errors.push(`${where}: ${e.kind} "${e.name}" not found in ${e.file}`);
    }
    const enf = enforcementOf(r, ls);
    if ((enf === 'documented' || enf === 'unverified') && !r.gap) errors.push(`${where}: ${LABEL[enf].toLowerCase()}, so it must say what is missing in gap`);
    if (enf === 'gated' && r.gap) errors.push(`${where}: gated, so gap must go (or the requirement says more than its gate checks)`);
  }
  for (const id of ledger) {
    if (!seen.has(id) && !retired.has(id)) errors.push(`${id}: in the ledger but neither live nor retired; IDs are never removed, retire it`);
  }
  return errors;
}

// ---------------------------------------------------------------- rendering

// Escape backslashes BEFORE pipes, so a `\|` in the YAML can't turn into an unescaped pipe that splits a table row.
const cell = (s) => String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim();
const fileLink = (f) => `[${f.replace(/#.*$/, '').split('/').pop()}](${REPO}${f})`;
const sourceLink = (s) => (s.startsWith('/') ? `[${s.replace(/^\/|\/$/g, '')}](${s})` : fileLink(s));
const anchor = (c) => `${c.id}-${c.title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-$/, '');

function evidenceLines(r, ls) {
  const out = [];
  const seen = new Set();
  for (const e of evidenceOf(r, ls)) {
    if (seen.has(e.file)) continue; // one link per file; the YAML names each test it relies on
    seen.add(e.file);
    const where = e.lane ? (e.lane.cls === 'gated' ? `\`${e.lane.job}\` job` : 'nightly') : 'not in CI';
    out.push(`${e.kind === 'test' ? 'Test' : 'Check'} (${where}): ${fileLink(e.file)}`);
  }
  for (const s of r.sources || []) out.push(`Source: ${sourceLink(s)}`);
  return out;
}

function generated(io = realFs) {
  const { data } = load(io);
  const ls = lanes(io);
  const reqs = data.requirements.map((r) => ({ ...r, enf: enforcementOf(r, ls) }));
  const byCat = (id) => reqs.filter((r) => r.id.startsWith(`${id}-`));
  const count = (rs, e) => rs.filter((r) => !e || r.enf === e).length;
  const p = data.page;
  const L = ['---', `title: ${p.title}`, `description: ${p.description}`, '---', ''];
  L.push('<!-- GENERATED by tools/build-requirements.js from engineering/requirements/requirements.yml. Do not edit: change the YAML and run `npm run build`. -->', '');
  L.push(p.intro.trim(), '', '## How to read this page', '', p.how_to_read.trim(), '');
  L.push('| Enforced | Meaning |', '|---|---|');
  for (const [k, label] of Object.entries(LABEL)) L.push(`| **${label}** | ${cell(p.enforcement[k])} |`);
  L.push('', '## Summary', '');
  L.push('| Category | Total | Gated | Nightly | Documented | Unverified |', '|---|---:|---:|---:|---:|---:|');
  for (const kind of ['functional', 'non-functional']) {
    for (const c of data.categories.filter((x) => x.kind === kind)) {
      const rs = byCat(c.id);
      L.push(`| [${c.title}](#${anchor(c)}) | ${rs.length} | ${count(rs, 'gated')} | ${count(rs, 'nightly')} | ${count(rs, 'documented')} | ${count(rs, 'unverified')} |`);
    }
  }
  L.push(`| **Total** | **${count(reqs)}** | **${count(reqs, 'gated')}** | **${count(reqs, 'nightly')}** | **${count(reqs, 'documented')}** | **${count(reqs, 'unverified')}** |`, '');
  for (const [kind, heading] of [['functional', 'Functional requirements'], ['non-functional', 'Non-functional requirements']]) {
    L.push(`## ${heading}`, '');
    for (const c of data.categories.filter((x) => x.kind === kind)) {
      L.push(`### ${c.id} ${c.title}`, '', c.intro.trim(), '');
      // The index: two columns, the ID leading the title, so it reads on a phone (a column of IDs
      // alone broke at every hyphen at 390 px). Each ID links to its block below.
      L.push('| Requirement | Enforced |', '|---|---|');
      for (const r of byCat(c.id)) L.push(`| [${r.id}](#${r.id.toLowerCase()}) ${cell(r.title)} | ${LABEL[r.enf]} |`);
      L.push('');
      // The blocks: the guarantee as prose, then three labeled lines. The ID anchor never changes.
      for (const r of byCat(c.id)) {
        L.push(`#### <span id="${r.id.toLowerCase()}">${r.id}</span> ${r.title}`, '');
        L.push(cell(r.guarantee), '');
        L.push(`- **Value:** ${cell(resolveValue(r.value, io))}`);
        L.push(`- **Enforced:** ${LABEL[r.enf]}`);
        const ev = evidenceLines(r, ls);
        if (ev.length) L.push(`- **Evidence:** ${ev.join('; ')}`);
        L.push('');
      }
    }
  }
  L.push('## Known gaps', '', p.gaps_intro.trim(), '');
  const gaps = reqs.filter((r) => r.enf !== 'gated');
  if (gaps.length) {
    L.push('| ID | Enforced | What is missing |', '|---|---|---|');
    for (const r of gaps) {
      const missing = r.enf === 'nightly' && !r.gap ? NIGHTLY_GAP : [r.unverified, r.gap].filter(Boolean).join(' ');
      L.push(`| [${r.id}](#${r.id.toLowerCase()}) | ${LABEL[r.enf]} | ${cell(missing)} |`);
    }
  } else {
    L.push('None.');
  }
  L.push('', '## Keeping this page current', '', p.upkeep.trim(), '');
  return L.join('\n');
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const check = argv.includes('--check');
  const silent = argv.includes('--silent') || check;
  const errors = validate(load());
  if (errors.length) {
    console.error(`[build-requirements] ${errors.length} problem(s) in ${SRC}:\n  ${errors.join('\n  ')}`);
    process.exit(1);
  }
  const source = generated();
  const rel = path.relative(ROOT, OUT);
  const fresh = fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8') === source;
  if (fresh) {
    if (!silent) console.log(`[build-requirements] ${rel} up to date.`);
  } else if (check) {
    console.error(`[build-requirements] STALE: ${rel} does not match ${SRC}; run \`npm run build\` and commit it.`);
    process.exit(1);
  } else {
    fs.writeFileSync(OUT, source);
    if (!silent) console.log(`[build-requirements] wrote ${rel}`);
  }
}

module.exports = { cell, generated, validate, load, lanes, laneFor, enforcementOf, resolveValue, realFs, OUT };

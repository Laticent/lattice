#!/usr/bin/env node
/**
 * tools/build-requirements.js — writes docs/src/content/docs/reference/requirements.md, the
 * functional and non-functional requirements page, from engineering/requirements/requirements.yml.
 * It also writes the short Trust pages under docs/src/content/docs/trust/ (Security, Accessibility,
 * Support): each a view of the categories its `trust:` entry names, linking every ID back to the
 * requirements page (issue #4109, option A). One source; no requirement text is restated.
 *
 * The YAML is the one source (plan and approval: GitHub issue #4109). Each requirement names what is
 * guaranteed, its value, and its evidence: tests, checks and sources. A measured value is never
 * typed: `{{path#dot.key}}` in a value is read from that JSON file at build time.
 *
 * THE ENFORCEMENT LABEL IS DERIVED, NEVER DECLARED. Each test or check is matched to the CI lane
 * that runs it, using the lane's own globs read out of package.json and docs/vitest.config.ts. A
 * requirement is Gated when one of its tests runs in a job the `ci` gate needs, Nightly or Weekly when the
 * best it has is a scheduled run that reports, and Documented when no CI lane runs anything for
 * it. `unverified:` marks a claim that needs a surface CI can't reach (a real device). So the page
 * can't say "gated" for a test CI never runs.
 *
 * `validate()` is the drift check: a missing path, a test or check name not in its file, a lane
 * whose job left the `ci` gate, a value key that doesn't resolve, or an ID that breaks the ledger
 * (engineering/requirements/ids.txt, append only). `build:check` runs this with `--check`;
 * test/unit/docs/requirements.test.js proves each check can fail.
 *
 * Usage:  node tools/build-requirements.js [--check] [--silent] [--out-dir <dir>]
 */

const fs = require('node:fs');
const path = require('node:path');
const yaml = require('js-yaml');
const { isCritical } = require('../docs/e2e/shard-plan.mjs');

const ROOT = path.resolve(__dirname, '..');
const SRC = 'engineering/requirements/requirements.yml';
const LEDGER = 'engineering/requirements/ids.txt';
const OUT = path.join(ROOT, 'docs/src/content/docs/reference/requirements.md');
const TRUST_DIR = path.join(ROOT, 'docs/src/content/docs/trust');
const REQ_PAGE = '/reference/requirements/';
const REPO = 'https://github.com/Laticent/feybon/blob/main/';

const LABEL = { gated: 'Gated', nightly: 'Nightly', weekly: 'Weekly', documented: 'Documented', unverified: 'Unverified' };
const SCHEDULED_GAP = (cls) => `Runs ${cls} and reports. A failure does not block a merge.`;
const RANK = { gated: 4, nightly: 3, weekly: 2, documented: 1 };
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

/** A workflow's text without its comment lines, so a script named only in a comment never counts as run. */
function uncommented(yamlText) {
  return yamlText
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n');
}

/** One job's block in a workflow (from `  <job>:` to the next two-space key), or '' when the job is gone. */
function jobBlock(wf, job) {
  const lines = uncommented(wf).split('\n');
  const start = lines.indexOf(`  ${job}:`);
  if (start < 0) return '';
  let end = lines.findIndex((l, i) => i > start && /^ {2}[\w-]+:\s*$/.test(l));
  if (end < 0) end = lines.length;
  return lines.slice(start, end).join('\n');
}

/** The files a workflow runs: by `npm run <script>` (read from package.json) or by `node <file>` directly. */
function workflowScriptFiles(pkgText, wfRaw) {
  const wf = uncommented(wfRaw);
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
  const e2e = uncommented(io.read('.github/workflows/studio-e2e-nightly.yml'));
  const inverted = /--grep-invert "([^"]+)"/.exec(e2e)?.[1];
  const npmRuns = (script) => new RegExp(`npm (run )?(--silent )?${script.replace(/[.*+?^${}()|[\]\\:]/g, '\\$&')}(\\s|$|"|')`, 'm');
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
    // The Studio e2e workflow runs the critical specs every night and the rest on Sundays, except the tags its
    // `--grep-invert` names (read from the workflow).
    ...['nightly', 'weekly'].map((cls) => ({
      id: `e2e-${cls}`,
      cls,
      workflow: 'studio-e2e-nightly.yml',
      script: 'test:e2e',
      globs: ['docs/e2e/**/*.spec.ts'],
      accept: (title, text) => isCritical(text) === (cls === 'nightly') && (!inverted || !new RegExp(inverted).test(title)),
    })),
    // The perf nightly runs the @perf specs.
    {
      id: 'perf-nightly',
      cls: 'nightly',
      workflow: 'perf-nightly.yml',
      runs: /playwright test [^\n]*--grep @perf/,
      label: 'playwright test --grep @perf',
      globs: ['docs/e2e/**/*.spec.ts'],
      accept: (title) => /@perf\b/.test(title),
    },
  ].map((l) => ({ ...l, runs: l.runs || npmRuns(l.script), label: l.label || `npm ${l.script === 'test' ? 'test' : `run ${l.script}`}` }));
}

/** The lane that runs a test or check file, or null when no CI lane does. */
function laneFor(file, ls, io = realFs, name = '') {
  // A lane with a tag filter (the two Playwright nightlies) reads the cited test's own title and options.
  const tagged = () => {
    if (!io.exists(file)) return '';
    const hit = findNamed(io.read(file), name, 'test', file);
    return hit.found === 'ok' ? `${hit.title} ${hit.options} ${hit.context}` : '';
  };
  for (const l of ls) {
    if (l.files?.includes(file)) return l;
    if (l.globs?.some((g) => path.matchesGlob(file, g)) && (!l.accept || l.accept(tagged(), io.exists(file) ? io.read(file) : ''))) return l;
  }
  return null;
}

/** Problems with the lanes themselves: a gated job the `ci` gate no longer needs, or a script CI stopped running. */
function laneProblems(ls, io) {
  const errors = [];
  const ci = io.read('.github/workflows/ci.yml');
  const needs = (/\n {2}ci:\n(?:[\s\S]*?\n)? {4}needs:\s*\[([^\]]*)\]/.exec(ci)?.[1] || '').split(',').map((s) => s.trim());
  for (const l of ls) {
    const raw = io.read(`.github/workflows/${l.workflow}`);
    // A gated lane's script must run inside ITS job, not anywhere in ci.yml (`npm run build` appears in seven jobs).
    const scope = l.cls === 'gated' ? jobBlock(raw, l.job) : uncommented(raw);
    if (l.cls === 'gated' && !needs.includes(l.job)) errors.push(`lane ${l.id}: job "${l.job}" is not in the ci gate's needs`);
    if (l.cls === 'gated' && !scope) errors.push(`lane ${l.id}: ${l.workflow} has no job "${l.job}"`);
    else if (!l.runs.test(scope)) errors.push(`lane ${l.id}: ${l.cls === 'gated' ? `job "${l.job}"` : l.workflow} no longer runs \`${l.label}\``);
    if (l.cls !== 'gated' && !/^\s*schedule:/m.test(raw)) errors.push(`lane ${l.id}: ${l.workflow} has no schedule`);
    if (l.globs && !l.globs.length) errors.push(`lane ${l.id}: no globs found`);
  }
  return errors;
}

/** The evidence items of a requirement, each with its lane. */
function evidenceOf(r, ls, io = realFs) {
  return [...(r.tests || []).map((t) => ({ ...t, kind: 'test' })), ...(r.checks || []).map((t) => ({ ...t, kind: 'check' }))].map((e) => ({ ...e, lane: laneFor(e.file, ls, io, e.name) }));
}

/**
 * Each character's kind: 0 code, 1 comment, 2 string. A small lexer, enough to keep a commented-out
 * `test(` call or a name inside a block comment from counting (template `${}` nesting is not tracked).
 */
function charKinds(text) {
  const k = new Uint8Array(text.length);
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (c === '/' && n === '/') {
      while (i < text.length && text[i] !== '\n') k[i++] = 1;
    } else if (c === '/' && n === '*') {
      const close = text.indexOf('*/', i + 2);
      const stop = close < 0 ? text.length : close + 2;
      while (i < stop) k[i++] = 1;
    } else if (c === '/' && regexCanStart(text, i)) {
      // A regex literal: its quotes and slashes are not strings or comments. Skip to the closing `/`.
      k[i++] = 2;
      let inClass = false;
      while (i < text.length && text[i] !== '\n') {
        const d = text[i];
        k[i++] = 2;
        if (d === '\\') {
          if (i < text.length) k[i++] = 2;
        } else if (d === '[') inClass = true;
        else if (d === ']') inClass = false;
        else if (d === '/' && !inClass) break;
      }
    } else if (c === "'" || c === '"' || c === '`') {
      k[i++] = 2;
      while (i < text.length && text[i] !== c) {
        if (text[i] === '\\') k[i++] = 2;
        if (i < text.length) k[i++] = 2;
        if (c !== '`' && text[i - 1] === '\n') break;
      }
      if (i < text.length) k[i++] = 2;
    } else {
      i++;
    }
  }
  return k;
}

/** Whether a `/` at `i` starts a regex literal: after an operator, an opening bracket, or `return`, not after a value. */
function regexCanStart(text, i) {
  let j = i - 1;
  while (j >= 0 && /\s/.test(text[j])) j--;
  if (j < 0) return true;
  if (/[(,=:[!&|?{};+\-*%<>~^]/.test(text[j])) return true;
  return /\b(return|typeof|case|in|of|new|delete|void|throw)$/.test(text.slice(Math.max(0, j - 10), j + 1));
}

/** The index of the `)` that closes the `(` at `open`, counting code characters only; text.length if none. */
function closeParen(text, kinds, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (kinds[i] !== 0) continue;
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i;
  }
  return text.length;
}

/** Every live test-like call in a JS or TS file: its title, modifiers, start and options text. */
function testCalls(text, kinds) {
  const call = /(?<![.\w])(test|it|describe)((?:\.\w+)*)\(\s*(['"`])/g;
  const out = [];
  for (let m = call.exec(text); m; m = call.exec(text)) {
    if (kinds[m.index] !== 0) continue; // inside a comment or a string
    const q = m[3];
    let i = call.lastIndex;
    let title = '';
    while (i < text.length && text[i] !== q) title += text[i++] === '\\' ? text[i++] || '' : text[i - 1];
    const open = text.indexOf('(', m.index);
    const end = Math.min(closeParen(text, kinds, open), i + 400);
    const arrow = text.slice(i, end).search(/=>|\bfunction\b|\basync\b/);
    const describe = m[1] === 'describe' || /\.describe\b/.test(m[2]);
    out.push({ title, mods: m[2], describe, start: m.index, open, options: text.slice(i, arrow < 0 ? end : i + arrow) });
  }
  return out;
}

/**
 * Whether a file really holds the named test, live: the name inside the title of a `test(` / `it(` /
 * `describe(` call that is code, not a comment (a Rust `fn` for .rs); not `.skip` / `.todo`, not under a
 * skipped `describe`, not `skip: true` / `todo: true` in its options, and not under a comment run that
 * says `disabled:`. A check's name must sit outside a comment. Returns 'ok', 'skipped' or 'missing',
 * plus the matched title for a test.
 */
function findNamed(text, name, kind, file) {
  if (file.endsWith('.rs')) return { found: new RegExp(`\\bfn\\s+${name}\\b`).test(text) ? 'ok' : 'missing' };
  const kinds = charKinds(text);
  if (kind === 'check') {
    for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) if (kinds[at] !== 1) return { found: 'ok' };
    return { found: 'missing' };
  }
  const calls = testCalls(text, kinds);
  const OFF_MOD = /\.(skip|todo|fixme)\b/; // Playwright's fixme never runs either
  const OFF_OPT = /\b(skip|todo):\s*(true\b|['"`])/; // node:test skips on true or on a reason string
  const span = (c) => [c.start, closeParen(text, kinds, c.open)];
  const skippedSpans = calls.filter((c) => OFF_MOD.test(c.mods) || (c.describe && OFF_OPT.test(c.options))).map(span);
  const describes = calls.filter((c) => c.describe).map((c) => ({ c, at: span(c) }));
  const lines = text.split('\n');
  let skipped = null;
  for (const c of calls) {
    if (!c.title.includes(name)) continue;
    const lineNo = text.slice(0, c.start).split('\n').length - 1;
    const above = [];
    for (let j = lineNo - 1; j >= 0 && /^\s*(\/\/|\/\*|\*)/.test(lines[j]); j--) above.push(lines[j]);
    const off =
      OFF_MOD.test(c.mods) ||
      OFF_OPT.test(c.options) ||
      above.some((l) => /disabled:/.test(l)) ||
      skippedSpans.some(([a, b]) => c.start > a && c.start < b);
    // A Playwright grep matches the whole title path, so the enclosing describes' titles and tags count too.
    const context = describes
      .filter(({ c: d, at: [a, b] }) => d !== c && c.start > a && c.start < b)
      .map(({ c: d }) => `${d.title} ${d.options}`)
      .join(' ');
    if (!off) return { found: 'ok', title: c.title, options: c.options, context };
    skipped = c;
  }
  return { found: skipped ? 'skipped' : 'missing' };
}

/** gated | nightly | weekly | documented | unverified, from the evidence alone. */
function enforcementOf(r, ls, io = realFs) {
  if (r.unverified) return 'unverified';
  let best = 'documented';
  for (const e of evidenceOf(r, ls, io)) if (e.lane && RANK[e.lane.cls] > RANK[best]) best = e.lane.cls;
  return best;
}

// ---------------------------------------------------------------- values

function dig(obj, dotted) {
  return dotted.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

/**
 * Replace every placeholder with what it reads: `{{file.json#dot.key}}` a value from a JSON file,
 * `{{count:glob}}` how many paths match, `{{count-entries:file.json[#key]}}` the entries in a JSON array or object (at that key).
 */
function resolveValue(value, io = realFs) {
  return String(value)
    .replace(/\{\{count:([^}]+)\}\}/g, (_, glob) => {
      const n = io.glob(glob.trim()).length;
      if (!n) throw new Error(`count:${glob} matches nothing`);
      return String(n);
    })
    .replace(/\{\{count-entries:([^}#]+)(?:#([^}]+))?\}\}/g, (_, file, key) => {
      const root = JSON.parse(io.read(file.trim()));
      const v = key ? dig(root, key.trim()) : root;
      if (!v || typeof v !== 'object') throw new Error(`count-entries:${file}${key ? `#${key}` : ''} is not a JSON array or object`);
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

/** The Trust pages: each needs a slug, a title, a description, an intro and known, non-empty categories. */
function trustProblems(data, cats) {
  const errors = [];
  const slugs = new Set();
  for (const t of data.trust || []) {
    const where = `trust ${t.slug || '(no slug)'}`;
    if (!/^[a-z][a-z-]*$/.test(t.slug || '')) errors.push(`${where}: slug must be lowercase words joined by hyphens`);
    if (slugs.has(t.slug)) errors.push(`${where}: duplicate slug`);
    slugs.add(t.slug);
    for (const k of ['title', 'description', 'intro']) if (!t[k]) errors.push(`${where}: missing ${k}`);
    if (!t.categories?.length) errors.push(`${where}: lists no categories`);
    for (const c of t.categories || []) if (!cats.has(c)) errors.push(`${where}: unknown category ${c}`);
  }
  return errors;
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
    for (const e of evidenceOf(r, ls, io)) {
      if (!io.exists(e.file)) errors.push(`${where}: ${e.kind} file ${e.file} does not exist`);
      else if (!e.name) errors.push(`${where}: ${e.kind} ${e.file} names no ${e.kind === 'test' ? 'test' : 'check'}`);
      else {
        const { found } = findNamed(io.read(e.file), e.name, e.kind, e.file);
        if (found === 'skipped') errors.push(`${where}: ${e.kind} "${e.name}" in ${e.file} is skipped, so it proves nothing`);
        else if (found === 'missing') errors.push(`${where}: ${e.kind} "${e.name}" not found as a live ${e.kind === 'test' ? 'test name' : 'code line'} in ${e.file}`);
      }
    }
    const enf = enforcementOf(r, ls, io);
    if ((enf === 'documented' || enf === 'unverified') && !r.gap) errors.push(`${where}: ${LABEL[enf].toLowerCase()}, so it must say what is missing in gap`);
    if (enf === 'gated' && r.gap) errors.push(`${where}: gated, so gap must go (or the requirement says more than its gate checks)`);
  }
  errors.push(...trustProblems(data, cats));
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

function evidenceLines(r, ls, io = realFs) {
  const out = [];
  const seen = new Set();
  for (const e of evidenceOf(r, ls, io)) {
    if (seen.has(e.file)) continue; // one link per file; the YAML names each test it relies on
    seen.add(e.file);
    const where = e.lane ? (e.lane.cls === 'gated' ? `\`${e.lane.job}\` job` : e.lane.cls) : 'not in CI';
    out.push(`${e.kind === 'test' ? 'Test' : 'Check'} (${where}): ${fileLink(e.file)}`);
  }
  for (const s of r.sources || []) out.push(`Source: ${sourceLink(s)}`);
  return out;
}

/** The YAML with each requirement's derived enforcement label attached. */
function graded(io = realFs) {
  const { data } = load(io);
  const ls = lanes(io);
  return { data, ls, reqs: data.requirements.map((r) => ({ ...r, enf: enforcementOf(r, ls, io) })) };
}

const missingOf = (r) => (['nightly', 'weekly'].includes(r.enf) && !r.gap ? SCHEDULED_GAP(r.enf) : [r.unverified, r.gap].filter(Boolean).join(' '));
const HEADER = '<!-- GENERATED by tools/build-requirements.js from engineering/requirements/requirements.yml. Do not edit: change the YAML and run `npm run build`. -->';

/**
 * One Trust page (docs/src/content/docs/trust/<slug>.md): the requirements of its categories, each
 * with its guarantee, value and label, and its ID linked to the full entry on the requirements page.
 * No text is restated: every word below the intro comes from the requirement itself.
 */
function trustPage(t, io = realFs, g = graded(io)) {
  const { data, reqs } = g;
  const cats = t.categories.map((id) => data.categories.find((c) => c.id === id));
  const rs = reqs.filter((r) => t.categories.some((id) => r.id.startsWith(`${id}-`)));
  const tally = Object.entries(LABEL)
    .map(([k, label]) => [rs.filter((r) => r.enf === k).length, label])
    .filter(([n]) => n)
    .map(([n, label]) => `${n} ${label}`)
    .join(', ');
  // Quoted, so a colon or a leading quote in the YAML text can't break the front matter.
  const L = ['---', `title: ${JSON.stringify(t.title)}`, `description: ${JSON.stringify(t.description)}`, '---', '', HEADER, ''];
  L.push(t.intro.trim(), '');
  L.push(`${rs.length} requirements: ${tally}. [How to read the labels](${REQ_PAGE}#how-to-read-this-page).`, '');
  const many = cats.length > 1;
  for (const c of cats) {
    if (many) L.push(`## ${c.title}`, '', c.intro.trim(), '');
    for (const r of rs.filter((x) => x.id.startsWith(`${c.id}-`))) {
      L.push(`${many ? '###' : '##'} ${r.title}`, '');
      L.push(cell(r.guarantee), '');
      L.push(`- **ID:** [${r.id}](${REQ_PAGE}#${r.id.toLowerCase()})`);
      L.push(`- **Value:** ${cell(resolveValue(r.value, io))}`);
      L.push(`- **Enforced:** ${LABEL[r.enf]}`);
      if (r.enf !== 'gated') L.push(`- **What is missing:** ${cell(missingOf(r))}`);
      L.push('');
    }
  }
  L.push('## Source', '', `Generated from [requirements.yml](${REPO}${SRC}), the same source as [Requirements](${REQ_PAGE}).`, '');
  return L.join('\n');
}

/** Every generated page: [absolute path, source]. The requirements page first, then each Trust page. */
function pages(io = realFs) {
  const g = graded(io);
  return [[OUT, generated(io, g)], ...(g.data.trust || []).map((t) => [path.join(TRUST_DIR, `${t.slug}.md`), trustPage(t, io, g)])];
}

function generated(io = realFs, g = graded(io)) {
  const { data, ls, reqs } = g;
  const byCat = (id) => reqs.filter((r) => r.id.startsWith(`${id}-`));
  const count = (rs, e) => rs.filter((r) => !e || r.enf === e).length;
  const p = data.page;
  const L = ['---', `title: ${p.title}`, `description: ${p.description}`, '---', ''];
  L.push(HEADER, '');
  L.push(p.intro.trim(), '', '## How to read this page', '', p.how_to_read.trim(), '');
  L.push('| Enforced | Meaning |', '|---|---|');
  for (const [k, label] of Object.entries(LABEL)) L.push(`| **${label}** | ${cell(p.enforcement[k])} |`);
  L.push('', '## Summary', '');
  const labels = Object.keys(LABEL);
  L.push(`| Category | Total | ${Object.values(LABEL).join(' | ')} |`, `|---|---:|${'---:|'.repeat(labels.length)}`);
  for (const kind of ['functional', 'non-functional']) {
    for (const c of data.categories.filter((x) => x.kind === kind)) {
      const rs = byCat(c.id);
      L.push(`| [${c.title}](#${anchor(c)}) | ${rs.length} | ${labels.map((k) => count(rs, k)).join(' | ')} |`);
    }
  }
  L.push(`| **Total** | **${count(reqs)}** | ${labels.map((k) => `**${count(reqs, k)}**`).join(' | ')} |`, '');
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
        const ev = evidenceLines(r, ls, io);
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
      L.push(`| [${r.id}](#${r.id.toLowerCase()}) | ${LABEL[r.enf]} | ${cell(missingOf(r))} |`);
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
  // `--out-dir <dir>` is for the unit test only: it proves `--check` exits 1 on a stale page without
  // touching the real ones, by reading and writing every page under <dir> in place of the docs
  // content folder. An argument, not an environment variable, so no shell setting can redirect a
  // real build away from the committed pages.
  const outAt = argv.indexOf('--out-dir');
  if (outAt >= 0 && (!argv[outAt + 1] || argv[outAt + 1].startsWith('--'))) {
    console.error('[build-requirements] usage: --out-dir needs a folder, e.g. --out-dir /tmp/docs');
    process.exit(2);
  }
  const CONTENT = path.join(ROOT, 'docs/src/content/docs');
  const at = (file) => (outAt >= 0 ? path.join(path.resolve(argv[outAt + 1]), path.relative(CONTENT, file)) : file);
  const errors = validate(load());
  if (errors.length) {
    console.error(`[build-requirements] ${errors.length} problem(s) in ${SRC}:\n  ${errors.join('\n  ')}`);
    process.exit(1);
  }
  let stale = 0;
  for (const [file, source] of pages()) {
    const out = at(file);
    const rel = path.relative(ROOT, out);
    if (fs.existsSync(out) && fs.readFileSync(out, 'utf8') === source) {
      if (!silent) console.log(`[build-requirements] ${rel} up to date.`);
    } else if (check) {
      console.error(`[build-requirements] STALE: ${rel} does not match ${SRC}; run \`npm run build\` and commit it.`);
      stale++;
    } else {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, source);
      if (!silent) console.log(`[build-requirements] wrote ${rel}`);
    }
  }
  // A Trust page the YAML no longer lists is stale too: the sidebar would keep showing it.
  const made = new Set(pages().map(([file]) => at(file)));
  const dir = at(TRUST_DIR);
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    const out = path.join(dir, f);
    if (f.endsWith('.md') && !made.has(out)) {
      console.error(`[build-requirements] STALE: ${path.relative(ROOT, out)} has no \`trust:\` entry in ${SRC}; delete it or add the entry.`);
      stale++;
    }
  }
  if (stale) process.exit(1);
}

module.exports = { LABEL, cell, findNamed, generated, pages, trustPage, validate, load, lanes, laneFor, enforcementOf, resolveValue, realFs, OUT, TRUST_DIR };

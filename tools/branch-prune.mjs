#!/usr/bin/env node
/**
 * The weekly branch prune (owner, 2026-12-18: "Can't we use delete label and a workflow in github to
 * permission to delete unprotected branches?"). Sessions cannot delete remote branches, so stale ones pile
 * up (351 on 2026-12-18). This lists them in ONE issue, the owner adds `branch:delete`, and it deletes.
 *
 * A branch is a candidate when it is not `main`, not protected, not on the never-prune list, has no open
 * PR, and its tip is 14 days old or more. An open PR also covers the relay baton: a relay line always has
 * an open PR (tools/baton.js), and CI cannot read whether a session is alive, so a branch with no open PR
 * holds no live baton. Each candidate gets one class:
 *
 *   SAFE        nothing would be lost: the tip is in `main`, every commit is patch-equivalent to one in
 *               `main` (`git cherry`), the files it changed already read the same in `main` (a squash
 *               merge), or its PR closed on exactly this tip (GitHub keeps `refs/pull/N/head` for good).
 *   UNIQUE WORK it has commits found nowhere else: the count and the newest subject are shown.
 *   REFERENCED  its name appears in a file on `main`, or an issue or PR body or comment links into it (a
 *               raw image URL, a blob or tree link). Deleting it would break that link.
 *
 * `branch:delete` deletes the SAFE branches and only the UNIQUE WORK or REFERENCED ones whose box is
 * ticked. At delete time every branch is checked again from scratch: a branch that moved, gained an open
 * PR, became young, or is no longer SAFE without a tick is skipped. Before any delete, every branch is
 * written to a `git bundle` plus a SHA manifest, the bundle is unbundled into a fresh clone of main and its
 * SHAs compared, and the workflow uploads both as an artifact (90 days). A delete is a lease push
 * (`--force-with-lease=<ref>:<sha>`), so a branch that moves in the last second is refused, not lost.
 *
 * The never-prune list is read from code (scanWorkflows): `main`, `gh-readonly-queue/*`, every
 * branch a workflow pushes or checks out, and every protected branch. A push target the scan cannot
 * resolve is an error (test/unit/tools/branch-prune.test.js fails on one), so the list cannot go stale.
 *
 *   node tools/branch-prune.mjs list   [--dry-run] [--no-search] [--json <file>]
 *   node tools/branch-prune.mjs delete --issue <N> [--out <dir>]   re-check, bundle, verify; writes plan.json
 *   node tools/branch-prune.mjs push   --plan <dir>/plan.json [--dry-run]   lease-delete, comment, close
 *   node tools/branch-prune.mjs bundle-check [--out <dir>]   dry run of the recovery path; deletes nothing
 * Common: --repo owner/name · --git-dir <dir> (a checkout with every branch fetched; default .) ·
 *   --grep-dir <dir> + --grep-rev <rev> (where to read main's files; default the git dir and --main) ·
 *   --ref-prefix <p> (default refs/remotes/origin/) · --main <rev> (default <prefix>main) · --days <n> (14)
 * Contract: engineering/workflow/automation.md §Branch prune; .github/workflows/branch-prune.yml runs it.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { resolveRepo } = createRequire(import.meta.url)('./lib/repo-slug.js');

export const TITLE = '🌿 Branches to prune';
export const MARKER = '<!-- branch-prune:v1 -->';
export const LABEL = 'branch:delete';
export const MIN_DAYS = 14;
/** Branch names never listed, whatever the code scan finds. */
// No naming pattern protects a branch (owner, 2026-12-18): the repo has `main`, PR branches and the
// branches a workflow writes. A long-lived branch nothing writes is fair game for the sweep.
export const NEVER_GLOBS = ['main', 'gh-readonly-queue/*'];
/**
 * Push targets computed at run time, mapped to the names they can take. Keyed `<workflow>::<expression>`.
 * The scan reports any other computed target as unresolved, and the unit test fails on it.
 */
export const DYNAMIC_TARGETS = {
  // tools/release.js --prepare cuts `release/<name>` (release.yml "Cut the release commit").
  'release.yml::${{ steps.cut.outputs.branch }}': 'release/*',
};

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------------------------------------------------------------------------------------------------
// The never-prune scan. PURE over workflow texts.

/** `a/*` matches `a/b` and `a/b/c`; anything else is an exact name. */
export function globMatch(glob, name) {
  return glob.endsWith('/*') ? name.startsWith(glob.slice(0, -1)) : glob === name;
}

/** Shell words of one command, quotes stripped (no expansion). */
function words(cmd) {
  return [...cmd.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
}

/** The branch a refspec destination names: `HEAD:refs/heads/x` → `x`; `+x` → `x`. */
function destOf(spec) {
  let d = spec.includes(':') && !/^https?:/.test(spec) ? spec.slice(spec.lastIndexOf(':') + 1) : spec;
  d = d.replace(/^\+/, '').replace(/^refs\/heads\//, '');
  return d;
}

/**
 * Every branch the workflows push or check out by name. `files` is `[{ name, text }]` (YAML text).
 * Returns `{ globs: [{ glob, where }], unresolved: [{ where, target }], pushes }` (`pushes` counts every
 * `git push` command seen, so a test can check none slipped past). A target that reads the
 * triggering ref (`github.ref_name`, `github.head_ref`) or is `main` is not a branch to protect here.
 */
export function scanWorkflows(files, YAML) {
  const out = { globs: [], unresolved: [], pushes: 0 };
  for (const { name: file, text } of files) {
    const doc = YAML.parse(text) || {};
    // A composite action (`.github/actions/*/action.yml`) reads as one job.
    const jobs = doc.jobs || (Array.isArray(doc.runs?.steps) ? { composite: doc.runs } : {});
    for (const [jobId, job] of Object.entries(jobs)) {
      for (const [i, step] of (job.steps || []).entries()) {
        const ctx = { file, where: `${file}::${jobId}#${i + 1}`, env: { ...(doc.env || {}), ...(job.env || {}), ...(step.env || {}) }, out };
        scanCheckout(step, ctx);
        if (typeof step.run === 'string') scanRun(step.run, ctx);
      }
    }
  }
  return out;
}

/** A checkout of a named branch reads it. A computed ref reads the caller's choice, unless DYNAMIC_TARGETS names it. */
function scanCheckout(step, { file, where, out }) {
  if (typeof step.uses !== 'string' || !step.uses.startsWith('actions/checkout') || !step.with?.ref) return;
  const ref = String(step.with.ref);
  const dyn = DYNAMIC_TARGETS[`${file}::${ref}`];
  if (dyn) out.globs.push({ glob: dyn, where });
  else if (!ref.includes('${{')) out.globs.push({ glob: destOf(ref), where });
}

/** Every `git push` in a `run:` script, its targets resolved through the shell and step variables. */
function scanRun(run, ctx) {
  const shellVars = {};
  for (const line of run.replace(/\\\n\s*/g, ' ').split('\n')) {
    for (const m of line.matchAll(/(?:^|[;&|]\s*|\s)([A-Z_][A-Z0-9_]*)=("[^"]*"|'[^']*'|[^\s;]+)/g)) {
      shellVars[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
    const at = line.search(/\bgit\b(?:\s+-C\s+\S+)?(?:\s+-c\s+\S+)*\s+push\b/);
    if (at < 0) continue;
    ctx.out.pushes++;
    const cmd = line.slice(at).split(/\s*(?:&&|\|\||;|\||\bthen\b)\s*/)[0];
    const args = words(cmd).slice(words(cmd).indexOf('push') + 1).filter((w) => !w.startsWith('-'));
    // args: [remote, ...refspecs]; a lone remote pushes the current branch, which the scan cannot name.
    if (args.length < 2) ctx.out.unresolved.push({ where: ctx.where, target: cmd.trim() });
    for (const spec of args.slice(1)) pushTarget(spec, { ...ctx.env, ...shellVars }, ctx);
  }
}

/** Record one push refspec: a branch, a DYNAMIC_TARGETS glob, nothing (the triggering ref or main), or unresolved. */
function pushTarget(spec, vars, { file, where, out }) {
  const resolved = destOf(spec).replace(/\$\{?([A-Z_][A-Z0-9_]*)\}?/g, (_, v) => (vars[v] === undefined ? `$${v}` : String(vars[v])));
  if (/\$\{\{\s*github\.(ref_name|head_ref|ref)\s*\}\}/.test(resolved) || resolved === 'main') return;
  const dyn = DYNAMIC_TARGETS[`${file}::${resolved}`];
  if (dyn) out.globs.push({ glob: dyn, where });
  else if (/[$`]/.test(resolved) || !resolved) out.unresolved.push({ where, target: spec });
  else out.globs.push({ glob: resolved, where });
}

/** Read and scan the workflows and the composite actions (`action.yml`) under `root`. */
export async function scanRepoWorkflows(root = ROOT) {
  const YAML = (await import('yaml')).default;
  const wf = path.join(root, '.github', 'workflows');
  const acts = path.join(root, '.github', 'actions');
  const files = [
    ...fs.readdirSync(wf).filter((f) => /\.ya?ml$/.test(f)).sort().map((f) => path.join(wf, f)),
    ...(fs.existsSync(acts) ? fs.readdirSync(acts).sort().map((d) => path.join(acts, d, 'action.yml')).filter((f) => fs.existsSync(f)) : []),
  ].map((f) => ({ name: path.basename(f) === 'action.yml' ? `actions/${path.basename(path.dirname(f))}` : path.basename(f), text: fs.readFileSync(f, 'utf8') }));
  return scanWorkflows(files, YAML);
}

/** Why `name` is never pruned, or null. `protectedNames` is a Set from GitHub. */
export function neverReason(name, scan, protectedNames) {
  if (protectedNames.has(name)) return 'protected';
  const fixed = NEVER_GLOBS.find((g) => globMatch(g, name));
  if (fixed) return `never-prune list (${fixed})`;
  const wf = scan.globs.find((g) => globMatch(g.glob, name));
  return wf ? `written or read by ${wf.where.split('::')[0]}` : null;
}

// ---------------------------------------------------------------------------------------------------
// Classification. PURE over facts gathered below.

export const SAFE = 'SAFE';
export const UNIQUE = 'UNIQUE WORK';
export const REFERENCED = 'REFERENCED';

/**
 * One branch's class from its facts:
 *   { inMain, unique: [{ sha, subject }], contentInMain, closedPr: { number, headSha } | null, sha, refs: [] }
 * Returns `{ cls, why }`. A reference outranks everything: deleting a referenced branch breaks a link.
 */
export function classify(f) {
  if (f.refs.length) return { cls: REFERENCED, why: `named in ${f.refs.slice(0, 4).join(', ')}${f.refs.length > 4 ? ` +${f.refs.length - 4}` : ''}` };
  if (f.inMain) return { cls: SAFE, why: 'tip is in main' };
  if (!f.unique.length) return { cls: SAFE, why: 'every commit is patch-equivalent to one in main' };
  if (f.contentInMain) return { cls: SAFE, why: 'every file it changed already reads the same in main' };
  if (f.closedPr && f.closedPr.headSha === f.sha) return { cls: SAFE, why: `#${f.closedPr.number} closed on this tip; refs/pull/${f.closedPr.number}/head keeps it` };
  const n = f.unique.length;
  return { cls: UNIQUE, why: `${n} unique commit${n === 1 ? '' : 's'}, newest: "${f.unique[0].subject.slice(0, 80)}"` };
}

/**
 * True when `line` contains `name` as a whole branch name. PURE. A `/` may border it (a URL path:
 * `raw.githubusercontent.com/o/r/<name>/a.png`), so a match errs toward REFERENCED, the side that keeps.
 */
export function namedIn(line, name) {
  for (let i = line.indexOf(name); i >= 0; i = line.indexOf(name, i + 1)) {
    const before = line[i - 1] || '';
    const after = line[i + name.length] || '';
    const next = line[i + name.length + 1] || '';
    if (/[\w.-]/.test(before) || /[\w-]/.test(after) || (after === '.' && /[\w-]/.test(next))) continue;
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------
// The issue. PURE.

const day = (iso) => String(iso).slice(0, 10);
const prCell = (b) => (b.pr ? `#${b.pr.number} ${b.pr.state}` : 'no PR');

/**
 * The issue body for `rows` (each `{ name, sha, date, pr, cls, why }`) and the never-pruned set. A body
 * over `limit` characters (GitHub allows 65,536) drops the newest rows and says how many wait for a later
 * week; a dropped row is not listed, so it cannot be deleted.
 */
export function renderIssue({ rows, never, runUrl, now, days = MIN_DAYS, limit = Number.POSITIVE_INFINITY }) {
  // SAFE rows first, then the rest, oldest first within each: old unticked rows never crowd out SAFE ones.
  const oldestFirst = [...rows].sort((a, b) => (a.cls === SAFE ? 0 : 1) - (b.cls === SAFE ? 0 : 1) || a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  for (let keep = oldestFirst.length; ; keep--) {
    const body = renderBody({ rows: oldestFirst.slice(0, keep), deferred: oldestFirst.length - keep, never, runUrl, now, days });
    if (body.length <= limit || keep === 0) return body;
  }
}

function renderBody({ rows, deferred, never, runUrl, now, days }) {
  const by = (c) => rows.filter((r) => r.cls === c).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const safe = by(SAFE);
  const unique = by(UNIQUE);
  const refd = by(REFERENCED);
  const line = (r, box) => `- ${box ? '[ ] ' : ''}\`${r.name}\` · \`${r.sha.slice(0, 12)}\` · ${day(r.date)} · ${prCell(r)} · ${r.why}`;
  const out = [
    MARKER,
    `Listed ${day(now)} by ${runUrl}. Branches with no open PR and no commit for ${days} days: **${rows.length}** (${safe.length} SAFE · ${unique.length} UNIQUE WORK · ${refd.length} REFERENCED).`,
    '',
    ...(deferred ? [`${deferred} newer branches did not fit in one issue; they are listed once these are gone.`, ''] : []),
    `**To delete:** a person adds the \`${LABEL}\` label. It deletes every SAFE branch, plus each UNIQUE WORK or REFERENCED branch whose box you ticked; one label never deletes an unticked one. Each branch is checked again first: one that moved, gained an open PR or is no longer SAFE without a tick is kept. Every deleted branch is bundled first (a 90-day artifact) and listed with its SHA. A deleted branch comes back with \`gh api repos/{owner}/{repo}/git/refs -f ref=refs/heads/<name> -f sha=<sha>\`; a PR branch also stays reachable for good through \`refs/pull/N/head\` and the PR's "Restore branch" button. A label added through an app (a Claude session acts as its owner's account) is refused, and a session never edits this issue: the ticks are approved by the person who adds the label, as the body reads then.`,
    '',
    `### SAFE (${safe.length}): deleted on \`${LABEL}\``,
    '',
    ...(safe.length ? safe.map((r) => line(r, false)) : ['None.']),
    '',
    `### UNIQUE WORK (${unique.length}): tick to delete`,
    '',
    ...(unique.length ? unique.map((r) => line(r, true)) : ['None.']),
    '',
    `### REFERENCED (${refd.length}): tick to delete`,
    '',
    ...(refd.length ? refd.map((r) => line(r, true)) : ['None.']),
    '',
    `<details><summary>Never pruned (${never.length})</summary>`,
    '',
    ...never.map((n) => `- \`${n.name}\`: ${n.reason}`),
    '',
    '</details>',
  ];
  return out.join('\n');
}

/**
 * The branches an issue body lists, and which boxes are ticked. Trusts nothing but name and SHA prefix:
 * the class is recomputed at delete time. Returns `[{ name, sha12, section, ticked }]`.
 */
export function parseIssue(body) {
  const rows = [];
  let section = null;
  for (const raw of String(body).split(/\r?\n/)) {
    const h = /^### (SAFE|UNIQUE WORK|REFERENCED) \(/.exec(raw);
    if (h) section = h[1];
    else if (/^(### |<details>)/.test(raw)) section = null;
    const m = /^- (?:\[( |x|X)\] )?`([^`\s]+)` · `([0-9a-f]{12})` ·/.exec(raw);
    if (m && section) rows.push({ name: m[2], sha12: m[3], section, ticked: m[1] === 'x' || m[1] === 'X' });
  }
  return rows;
}

/**
 * What to delete. `listed` from parseIssue; `fresh` maps name → the candidate recomputed now
 * (`{ sha, cls }`), or is missing it when the branch is no longer a candidate. PURE.
 */
export function planDelete(listed, fresh) {
  const del = [];
  const keep = [];
  for (const l of listed) {
    const f = fresh.get(l.name);
    if (!f) keep.push({ ...l, reason: 'no longer a candidate (gone, open PR, protected, never-prune or younger than the limit)' });
    else if (!f.sha.startsWith(l.sha12)) keep.push({ ...l, reason: `moved since it was listed (now ${f.sha.slice(0, 12)})` });
    else if (f.cls === SAFE) del.push({ name: l.name, sha: f.sha, cls: f.cls });
    else if (l.ticked && l.section !== SAFE) del.push({ name: l.name, sha: f.sha, cls: f.cls });
    else keep.push({ ...l, reason: `${f.cls}, box not ticked` });
  }
  return { del, keep };
}

/** The comment the delete leaves. PURE. */
export function renderDeleted({ deleted, failed, keep, runUrl, repo }) {
  return [
    `Deleted **${deleted.length}** branch${deleted.length === 1 ? '' : 'es'} (run ${runUrl}). The bundle and the SHA manifest are the run's \`branch-prune-bundle\` artifact, kept 90 days: \`git fetch prune.bundle 'refs/heads/<name>:refs/heads/<name>'\` then push it.`,
    '',
    `Restore one by SHA (works while GitHub keeps the commit; a PR branch keeps it for good through \`refs/pull/N/head\`):`,
    '',
    '```sh',
    `gh api repos/${repo}/git/refs -f ref=refs/heads/<name> -f sha=<sha>`,
    '```',
    '',
    '| Branch | SHA | Class |',
    '|---|---|---|',
    ...deleted.map((d) => `| \`${d.name}\` | \`${d.sha}\` | ${d.cls} |`),
    ...(failed.length ? ['', `**Not deleted, the push refused them (${failed.length}):**`, ...failed.map((f) => `- \`${f.name}\`: ${f.reason}`)] : []),
    ...(keep.length ? ['', `**Kept (${keep.length}):**`, ...keep.map((k) => `- \`${k.name}\`: ${k.reason}`)] : []),
  ].join('\n');
}

// ---------------------------------------------------------------------------------------------------
// I/O: git and GitHub.

/** One git command in `dir`; returns stdout. Throws on a non-zero exit unless `ok` lists the code. */
export function git(dir, args, { ok = [0], input } = {}) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8', input, maxBuffer: 256 * 1024 * 1024 });
  if (!ok.includes(r.status)) throw new Error(`git ${args.slice(0, 3).join(' ')}: ${(r.stderr || `exit ${r.status}`).trim().split('\n')[0]}`);
  return Object.assign(String(r.stdout), { status: r.status });
}

/** One `gh api` call, parsed as JSON. Throws on failure. */
export function ghApi(endpoint, { method = 'GET', fields = {}, headers = [] } = {}) {
  const args = ['api', '-X', method, endpoint];
  for (const h of headers) args.push('-H', h);
  for (const [k, v] of Object.entries(fields)) args.push(typeof v === 'string' ? '-f' : '-F', `${k}=${v}`);
  const r = spawnSync('gh', args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`gh api ${endpoint}: ${(r.stderr || r.stdout || `exit ${r.status}`).trim().split('\n')[0]}`);
  return r.stdout.trim() ? JSON.parse(r.stdout) : null;
}

function pages(api, endpoint, max = 100) {
  const out = [];
  const sep = endpoint.includes('?') ? '&' : '?';
  for (let page = 1; page <= max; page++) {
    const got = api(`${endpoint}${sep}per_page=100&page=${page}`) || [];
    out.push(...got);
    if (got.length < 100) break;
  }
  return out;
}

/** Branch names an open PR uses: its head, and its base (deleting a base closes the PR). PURE. */
export function inUse(prs) {
  return new Set(prs.filter((pr) => pr.state === 'open').flatMap((pr) => [pr.head.ref, pr.base.ref]));
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * The search phrase for links into branch `name`: the branch name itself. A link that breaks when a branch is deleted
 * (a raw file, a blob, tree, raw or commits link, a compare) holds the name, so this phrase finds every one, whatever
 * owner or repository name the link was written under: the repository was renamed (#4223) and moved owners before
 * (#1744), and GitHub redirects every old link. GitHub's phrase search matches on word boundaries and finds plain
 * mentions too, so every hit is confirmed against `linksTo`; a plain mention ("Branch: claude/x" in a PR body)
 * breaks nothing and never counts. PURE.
 */
export function urlForms(name) {
  return [`"${name}"`];
}

/**
 * True when `text` holds a real link into branch `name`: a raw file (`raw.githubusercontent.com/<owner>/<repo>/<name>/…`),
 * a blob, tree, raw or commits link, or a compare, under ANY owner and repository name, so links written before the
 * repository's rename or its move between owners still count. Matching more only keeps a branch, which is safe.
 * GitHub's phrase search is loose (a Cloudflare preview host `chore-x.<project>…` matched a branch's phrase, #3667),
 * so every hit is confirmed against this. PURE.
 */
export function linksTo(text, name) {
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const n = esc(name);
  const end = '(?=$|[/\\s)"\'`>#?\\]])';
  return new RegExp(`(?:/[\\w.-]+/[\\w.-]+/(?:(?:blob|tree|raw|commits)/)?${n}${end})|(?:/compare/[^\\s)]*\\.\\.\\.?${n}${end})`, 'i').test(String(text));
}

/** Pack OR'd terms into queries of at most 6 terms and `max` characters (GitHub's limit is 256). PURE. */
export function searchQueries(terms, max = 240) {
  const out = [];
  let cur = [];
  for (const t of terms) {
    if (cur.length && (cur.length === 6 || [...cur, t].join(' OR ').length > max)) {
      out.push(cur.join(' OR '));
      cur = [];
    }
    cur.push(t);
  }
  if (cur.length) out.push(cur.join(' OR '));
  return out;
}

/**
 * Issue and PR numbers whose body or comments link into each of `names` (urlForms), minus `exclude` (the
 * prune issue). The search API allows 30 calls a minute, 6 OR'd terms and 256 characters of search text a
 * query, so each name's forms are packed into as few queries as fit (searchQueries), and only git-SAFE
 * branches are searched. A query that fails counts as a hit on every name in it (fail toward
 * keeping the branch).
 */
export function searchRefs(names, { repo, api = ghApi, exclude = new Set(), pause = 2100 } = {}) {
  const refs = new Map(names.map((n) => [n, new Set()]));
  const query = (terms, kind) => {
    sleep(pause);
    const q = `repo:${repo} is:${kind} ${terms}`;
    for (let attempt = 0; ; attempt++) {
      try {
        return (api(`search/issues?q=${encodeURIComponent(q)}&per_page=100`)?.items || []).map((i) => i.number).filter((n) => !exclude.has(n));
      } catch (err) {
        if (attempt < 2 && /rate limit|secondary|403|429/i.test(err.message)) {
          sleep(61_000);
          continue;
        }
        return [`search failed (${err.message.replace(/^gh api \S+: /, '').slice(0, 60)})`];
      }
    }
  };
  const texts = new Map();
  /** The issue or PR's body and every comment, read once; null when GitHub cannot be read. */
  const textOf = (num) => {
    if (!texts.has(num)) {
      try {
        const parts = [api(`repos/${repo}/issues/${num}`)?.body];
        for (const ep of [`repos/${repo}/issues/${num}/comments`, `repos/${repo}/pulls/${num}/comments`]) {
          try {
            parts.push(...pages(api, ep, 10).map((c) => c.body));
          } catch (err) {
            if (!/404|Not Found/.test(err.message)) throw err;
          }
        }
        texts.set(num, parts.join('\n'));
      } catch {
        texts.set(num, null);
      }
    }
    return texts.get(num);
  };
  const note = (n, hits) => {
    for (const hit of hits) {
      if (typeof hit !== 'number') refs.get(n).add(hit);
      else {
        const text = textOf(hit);
        // Unreadable: keep the hit (fail toward keeping the branch).
        if (text === null || linksTo(text, n)) refs.get(n).add(`#${hit}`);
      }
    }
  };
  for (const kind of ['issue', 'pull-request']) {
    for (const n of names) for (const terms of searchQueries(urlForms(n))) note(n, query(terms, kind));
  }
  return refs;
}

/** The files on `rev` that name each of `names`, from one `git grep` pass in `grepDir`. */
export function fileRefs(names, { grepDir, rev }) {
  const refs = new Map(names.map((n) => [n, new Set()]));
  if (!names.length) return refs;
  const pat = path.join(os.tmpdir(), `branch-prune-names-${process.pid}.txt`);
  fs.writeFileSync(pat, `${names.join('\n')}\n`);
  try {
    const out = git(grepDir, ['grep', '-I', '-F', '-f', pat, rev, '--'], { ok: [0, 1] });
    for (const line of out.split('\n')) {
      if (!line) continue;
      const rest = line.slice(rev.length + 1);
      const file = rest.slice(0, rest.indexOf(':'));
      for (const n of names) if (namedIn(line, n)) refs.get(n).add(file);
    }
  } finally {
    fs.rmSync(pat, { force: true });
  }
  return refs;
}

/**
 * In a blobless clone (`filter: blob:none`), fetch in ONE round trip every blob `git cherry` will read for
 * `tips`: both sides of each non-merge commit outside `main`. Left lazy, git fetches them a diff at a time,
 * hundreds of round trips (2026-12-18: over two minutes and unfinished, against 61 s for one batch).
 */
export function prefetchBlobs(dir, main, tips) {
  if (!tips.length || !git(dir, ['config', '--get', 'remote.origin.promisor'], { ok: [0, 1] }).trim()) return 0;
  const commits = git(dir, ['rev-list', '--no-merges', ...tips, '--not', main]);
  if (!commits.trim()) return 0;
  const want = new Set();
  for (const l of git(dir, ['diff-tree', '--stdin', '-r', '--raw', '--no-renames'], { input: `${commits}` }).split('\n')) {
    const m = /^:\S+ \S+ ([0-9a-f]{40}) ([0-9a-f]{40}) /.exec(l);
    if (m) for (const o of [m[1], m[2]]) if (!/^0+$/.test(o)) want.add(o);
  }
  for (const o of git(dir, ['cat-file', '--batch-check=%(objectname)', '--batch-all-objects']).split('\n')) want.delete(o);
  if (!want.size) return 0;
  git(dir, ['-c', 'fetch.negotiationAlgorithm=noop', 'fetch', '-q', '--no-tags', '--no-write-fetch-head', '--recurse-submodules=no', '--filter=blob:none', '--stdin', 'origin'], { input: `${[...want].join('\n')}\n` });
  return want.size;
}

/** The git facts for one branch tip against `main`. */
export function gitFacts(dir, main, sha) {
  const inMain = git(dir, ['merge-base', '--is-ancestor', sha, main], { ok: [0, 1] }).status === 0;
  if (inMain) return { inMain, unique: [], contentInMain: true };
  const unique = git(dir, ['cherry', main, sha])
    .split('\n')
    .filter((l) => l.startsWith('+ '))
    .map((l) => l.slice(2))
    .reverse()
    .map((c) => ({ sha: c, subject: git(dir, ['log', '-1', '--format=%s', c]).trim() }));
  if (!unique.length) return { inMain, unique, contentInMain: true };
  const base = git(dir, ['merge-base', main, sha], { ok: [0, 1] }).trim();
  if (!base) return { inMain, unique, contentInMain: false }; // an orphan: no history shared with main
  // -z: a quoted path ("caf\303\251.md") would match nothing and read as "same as main".
  const changed = git(dir, ['diff', '-z', '--name-only', '--no-renames', base, sha]).split('\0').filter(Boolean);
  const contentInMain = !changed.length || git(dir, ['diff', '--quiet', '--no-renames', sha, main, '--', ...changed.map((p) => `:(literal)${p}`)], { ok: [0, 1] }).status === 0;
  return { inMain, unique, contentInMain };
}

/**
 * Every candidate, classified. Reads branches from `gitDir` refs under `prefix` (fetched just before),
 * PRs and protection from GitHub. Returns `{ rows, never, young, open }`.
 */
export async function gather({ repo, gitDir, prefix, main, grepDir, grepRev = main, days = MIN_DAYS, now = new Date(), api = ghApi, search = true, exclude = new Set(), log = () => {} }) {
  const scan = await scanRepoWorkflows(grepDir);
  if (scan.unresolved.length) throw new Error(`the never-prune scan cannot resolve: ${scan.unresolved.map((u) => `${u.where} ${u.target}`).join('; ')}`);
  const protectedNames = new Set(pages(api, `repos/${repo}/branches?protected=true`).map((b) => b.name));
  const prs = pages(api, `repos/${repo}/pulls?state=all&sort=created&direction=desc`);
  const branches = git(gitDir, ['for-each-ref', '--format=%(refname)%00%(objectname)%00%(committerdate:iso-strict)', prefix])
    .split('\n')
    .filter(Boolean)
    .map((l) => l.split('\0'))
    .map(([ref, sha, date]) => ({ name: ref.slice(prefix.length), sha, date }))
    .filter((b) => b.name && b.name !== 'HEAD');
  const { never, young, open, cands } = sortBranches(branches, { repo, prs, cutoff: now.getTime() - days * 86_400_000, reasonOf: (n) => neverReason(n, scan, protectedNames) });
  log(`${branches.length} branches: ${never.length} never-prune, ${open.length} with an open PR, ${young.length} younger than ${days} days, ${cands.length} candidates`);
  const files = fileRefs(cands.map((c) => c.name), { grepDir, rev: grepRev });
  log(`prefetched ${prefetchBlobs(gitDir, main, cands.map((c) => c.sha))} blobs for git cherry`);
  const rows = cands.map((c) => candidateRow(c, gitFacts(gitDir, main, c.sha), [...files.get(c.name)]));
  // Search only what git calls SAFE: UNIQUE WORK already needs a tick, so a link would change nothing.
  const safe = rows.filter((r) => classify(r.facts).cls === SAFE);
  if (search && safe.length) {
    const refs = searchRefs(safe.map((r) => r.name), { repo, api, exclude });
    for (const r of safe) r.facts.refs.push(...refs.get(r.name));
  }
  for (const r of rows) Object.assign(r, classify(r.facts));
  return { rows, never, young, open, total: branches.length };
}

/**
 * Sort branches into never-prune, in use by an open PR, younger than the cutoff, and candidates (each with
 * its same-repo PRs, newest first). PURE.
 */
export function sortBranches(branches, { repo, prs, cutoff, reasonOf }) {
  const byHead = new Map();
  for (const pr of prs) {
    if (pr.head?.repo?.full_name?.toLowerCase() !== repo.toLowerCase()) continue;
    byHead.set(pr.head.ref, [...(byHead.get(pr.head.ref) || []), pr]);
  }
  const busy = inUse(prs);
  const out = { never: [], young: [], open: [], cands: [] };
  for (const b of branches) {
    const reason = reasonOf(b.name);
    if (reason) out.never.push({ name: b.name, reason });
    else if (busy.has(b.name)) out.open.push(b.name);
    else if (new Date(b.date).getTime() > cutoff) out.young.push(b.name);
    else out.cands.push({ ...b, prs: byHead.get(b.name) || [] });
  }
  return out;
}

/** One candidate's row: its newest PR, the PR that closed on its tip (if any), and its facts. PURE. */
function candidateRow(c, facts, refs) {
  const last = c.prs[0];
  const pr = last ? { number: last.number, state: last.merged_at ? 'merged' : last.state, headSha: last.head.sha } : null;
  const closed = c.prs.find((p) => p.head.sha === c.sha);
  return { name: c.name, sha: c.sha, date: c.date, pr, facts: { ...facts, sha: c.sha, closedPr: closed ? { number: closed.number, headSha: closed.head.sha } : null, refs } };
}

/**
 * Git options for a repo we delete as soon as the call returns. Since git 2.47 every fetch ends by spawning
 * `git maintenance run --auto --detach`, which holds objects/maintenance.lock and keeps writing after the
 * fetch exits, so `rmSync` raced it (ENOTEMPTY, 2026-12-18). `maintenance.auto=false` stops the spawn;
 * `gc.auto=0` stops the `gc --auto` that git before 2.29 ran instead.
 */
const NO_AUTO_MAINTENANCE = ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0'];

/**
 * Prove `bundle` restores `items` the way a person restores: a fresh clone of main from the checkout's
 * origin, sharing no objects with it (borrowed objects would hide a bundle that leaves something
 * out), then fetch every head and compare SHAs. Throws on a missing prerequisite or a wrong SHA.
 */
export function verifyBundle(gitDir, bundle, items, scratch) {
  const url = git(gitDir, ['config', '--get', 'remote.origin.url']).trim();
  // A FULL clone: a blobless one fetches a missing prerequisite lazily from GitHub and passes a bundle that
  // lacks it (2026-12-18: 2.0 GB, 101 s from the cloud sandbox; it runs only when the owner approves a delete).
  git(os.tmpdir(), [...NO_AUTO_MAINTENANCE, 'clone', '-q', '--no-local', '--bare', '--single-branch', '--branch', 'main', url, scratch]);
  if (items.length) git(scratch, [...NO_AUTO_MAINTENANCE, 'fetch', '-q', bundle, 'refs/heads/*:refs/heads/*']);
  const got = new Map(git(scratch, ['for-each-ref', '--format=%(refname:lstrip=2) %(objectname)', 'refs/heads']).split('\n').filter(Boolean).map((l) => l.split(' ')));
  const bad = items.filter((i) => got.get(i.name) !== i.sha);
  if (bad.length) throw new Error(`the bundle does not restore ${bad.map((b) => b.name).join(', ')}`);
}

/**
 * Bundle `items` (`[{ name, sha }]`) from `gitDir`, excluding `main`'s history, write `manifest.tsv`, then
 * prove the bundle restores (verifyBundle: a fresh clone of main, then fetch every head and compare SHAs). Returns `{ bundle, manifest, restored }`; throws on any mismatch.
 */
export function bundleAndVerify(gitDir, main, items, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const bundle = path.join(outDir, 'prune.bundle');
  const manifest = path.join(outDir, 'manifest.tsv');
  fs.writeFileSync(manifest, items.map((i) => `${i.name}\t${i.sha}`).join('\n') + '\n');
  const mainSha = git(gitDir, ['rev-parse', main]).trim();
  // A tip already in main needs no bundle: main's history keeps it, so its SHA restores it.
  const outside = items.filter((i) => git(gitDir, ['merge-base', '--is-ancestor', i.sha, mainSha], { ok: [0, 1] }).status !== 0);
  // The bundle names each branch refs/heads/<name>, so point a ref there for the length of the call.
  // In a checkout the branches live under refs/remotes/origin/, so these refs are new and removed after.
  const made = [];
  for (const i of outside) {
    const ref = `refs/heads/${i.name}`;
    const had = git(gitDir, ['rev-parse', '-q', '--verify', ref], { ok: [0, 1] }).trim();
    if (had && had !== i.sha) throw new Error(`${ref} already exists here at ${had.slice(0, 12)}`);
    if (!had) {
      git(gitDir, ['update-ref', ref, i.sha, '']);
      made.push(ref);
    }
  }
  const scratch = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'prune-restore-')), 'main.git');
  try {
    if (outside.length) git(gitDir, ['bundle', 'create', '-q', bundle, ...outside.map((i) => `refs/heads/${i.name}`), '--not', mainSha]);
    else fs.writeFileSync(bundle, '');
    verifyBundle(gitDir, bundle, outside, scratch);
  } finally {
    for (const ref of made) git(gitDir, ['update-ref', '-d', ref]);
    fs.rmSync(path.dirname(scratch), { recursive: true, force: true });
  }
  return { bundle, manifest, restored: outside.length, inMain: items.length - outside.length, bytes: fs.statSync(bundle).size };
}

/** Delete with a lease per branch; never --force. Returns `{ deleted, failed }`. */
export function leaseDelete(gitDir, items, { dryRun }) {
  if (!items.length) return { deleted: [], failed: [] };
  const args = ['push', '--porcelain', ...(dryRun ? ['--dry-run'] : []), ...items.map((i) => `--force-with-lease=refs/heads/${i.name}:${i.sha}`), 'origin', ...items.map((i) => `:refs/heads/${i.name}`)];
  const out = git(gitDir, args, { ok: [0, 1] });
  const status = new Map();
  for (const l of out.split('\n')) {
    const m = /^([-!=*+ ])\t(?:\(delete\))?:refs\/heads\/(.+?)\t(.*)$/.exec(l);
    if (m) status.set(m[2], { ok: m[1] === '-', reason: m[3] });
  }
  const deleted = items.filter((i) => status.get(i.name)?.ok);
  const failed = items.filter((i) => !status.get(i.name)?.ok).map((i) => ({ ...i, reason: status.get(i.name)?.reason || 'no status from the push' }));
  return { deleted, failed };
}

/** The prune issue, any state, or null. Only the bot's issue with the marker counts. */
export function findIssue(repo, api = ghApi) {
  const mine = pages(api, `repos/${repo}/issues?state=all&creator=${encodeURIComponent('github-actions[bot]')}`, 20);
  return mine.find((i) => !i.pull_request && i.title === TITLE && String(i.body || '').startsWith(MARKER)) || null;
}

// ---------------------------------------------------------------------------------------------------
// CLI

function opt(argv, name, dflt) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : dflt;
}

/** The options every command shares. */
function config(argv) {
  const repo = opt(argv, '--repo', process.env.GITHUB_REPOSITORY || resolveRepo());
  const gitDir = path.resolve(opt(argv, '--git-dir', '.'));
  const prefix = opt(argv, '--ref-prefix', 'refs/remotes/origin/');
  const main = opt(argv, '--main', `${prefix}main`);
  const existing = findIssue(repo);
  return {
    argv,
    repo,
    existing,
    dryRun: argv.includes('--dry-run'),
    out: path.resolve(opt(argv, '--out', path.join(os.tmpdir(), 'branch-prune'))),
    runUrl: process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${repo}/actions/runs/${process.env.GITHUB_RUN_ID}` : 'a local dry run',
    log: (s) => console.log(s),
    base: {
      repo,
      gitDir,
      prefix,
      main,
      grepDir: path.resolve(opt(argv, '--grep-dir', gitDir)),
      grepRev: opt(argv, '--grep-rev', main),
      days: Number(opt(argv, '--days', MIN_DAYS)),
      exclude: new Set(existing ? [existing.number] : []),
      log: (s) => console.log(s),
    },
  };
}

/** `list` and `bundle-check`: gather, render, then open or update the one issue (or only write it, dry). */
async function cmdList(c, bundleCheck) {
  const { base, out, log } = c;
  const g = await gather({ ...base, search: !c.argv.includes('--no-search') });
  const body = renderIssue({ rows: g.rows, never: g.never, runUrl: c.runUrl, now: new Date(), days: base.days, limit: 64_000 });
  log(`${g.rows.length} candidates: ${[SAFE, UNIQUE, REFERENCED].map((k) => `${k} ${g.rows.filter((r) => r.cls === k).length}`).join(' · ')}`);
  if (opt(c.argv, '--json')) fs.writeFileSync(opt(c.argv, '--json'), JSON.stringify(g, null, 2));
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'issue.md'), body);
  if (bundleCheck) {
    const b = bundleAndVerify(base.gitDir, base.main, g.rows.map((r) => ({ name: r.name, sha: r.sha })), out);
    log(`bundle-check: ${b.restored} branches bundled and restored with matching SHAs, ${b.inMain} already in main; ${b.bytes} bytes`);
  } else if (c.dryRun) {
    log(`dry run: issue body written to ${path.join(out, 'issue.md')}`);
  } else if (c.existing) {
    ghApi(`repos/${c.repo}/issues/${c.existing.number}`, { method: 'PATCH', fields: { body, state: 'open' } });
    log(`updated #${c.existing.number}`);
  } else {
    log(`opened #${ghApi(`repos/${c.repo}/issues`, { method: 'POST', fields: { title: TITLE, body } }).number}`);
  }
  return 0;
}

/**
 * `delete`, stage 1 of 2: check every listed branch again, bundle what will go and prove the bundle
 * restores. The workflow uploads the bundle before stage 2 (`push`) deletes anything.
 */
async function cmdDelete(c) {
  const n = Number(opt(c.argv, '--issue'));
  const { existing, base, out, log } = c;
  if (!existing || existing.number !== n) throw new Error(`#${n} is not the prune issue (${existing ? `#${existing.number}` : 'none found'})`);
  if (existing.state !== 'open') throw new Error(`#${n} is closed; the next weekly run reopens it with a fresh list`);
  const listed = parseIssue(existing.body);
  const g = await gather({ ...base, search: true });
  const plan = planDelete(listed, new Map(g.rows.map((r) => [r.name, r])));
  log(`listed ${listed.length}; to delete ${plan.del.length}; kept ${plan.keep.length}`);
  const b = bundleAndVerify(base.gitDir, base.main, plan.del, out);
  log(`bundle: ${b.restored} branches restored from it with matching SHAs; ${b.inMain} already in main; ${b.bytes} bytes`);
  fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ issue: n, repo: c.repo, runUrl: c.runUrl, ...plan }, null, 2));
  return 0;
}

/** `push`, stage 2 of 2: one last open-PR check, then a lease push per branch, the comment, and close. */
function cmdPush(c) {
  const planFile = opt(c.argv, '--plan');
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  const busy = inUse(pages(ghApi, `repos/${plan.repo}/pulls?state=open`));
  const keep = [...plan.keep, ...plan.del.filter((d) => busy.has(d.name)).map((d) => ({ ...d, reason: 'gained an open PR' }))];
  const { deleted, failed } = leaseDelete(c.base.gitDir, plan.del.filter((d) => !busy.has(d.name)), { dryRun: c.dryRun });
  const comment = renderDeleted({ deleted, failed, keep, runUrl: plan.runUrl, repo: plan.repo });
  fs.writeFileSync(path.join(path.dirname(planFile), 'comment.md'), comment);
  if (c.dryRun) {
    c.log(`dry run: the push would delete ${deleted.length}, refuse ${failed.length}`);
    return 0;
  }
  const issue = `repos/${plan.repo}/issues/${plan.issue}`;
  ghApi(`${issue}/comments`, { method: 'POST', fields: { body: comment.slice(0, 65_000) } });
  try {
    ghApi(`${issue}/labels/${encodeURIComponent(LABEL)}`, { method: 'DELETE' });
  } catch {}
  ghApi(issue, { method: 'PATCH', fields: { state: 'closed', state_reason: 'completed' } });
  c.log(`deleted ${deleted.length}, refused ${failed.length}, kept ${keep.length}; closed #${plan.issue}`);
  return failed.length ? 1 : 0;
}

async function main(argv) {
  const cmd = argv[0];
  if (cmd === 'list' || cmd === 'bundle-check') return cmdList(config(argv), cmd === 'bundle-check');
  if (cmd === 'delete') return cmdDelete(config(argv));
  if (cmd === 'push') return cmdPush(config(argv));
  console.error('usage: branch-prune.mjs list|delete|push|bundle-check [options] (see the header)');
  return 64;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(`branch-prune: ${err.message}`);
      process.exit(3);
    },
  );
}

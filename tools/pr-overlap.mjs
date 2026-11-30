#!/usr/bin/env node
/**
 * `npm run conflicts`: which open PRs touch the same files, which files are hot, and the
 * order to merge them in. A thin gh wrapper; every decision is in tools/pr-overlap-core.mjs.
 *
 *   npm run conflicts                         top pairs, hot files, merge order (~25 lines)
 *   npm run conflicts -- --verbose            every pair and every file
 *   npm run conflicts -- --json               the whole model, for the fleet board
 *   npm run conflicts -- --branch <name> [--files a b …]
 *                                             who else is in these files? Without --files,
 *                                             the branch's own files: `git diff origin/main...<name>`
 *   flags: --no-drafts (drafts count by default), --bots, --no-cache, --repo owner/name
 *
 * API calls: one list call per 100 open PRs, plus one files call per 100 files of each PR
 * whose head moved since the last run. The cache (.scratch/pr-overlap-cache.json) is keyed by
 * head sha, and the list call revalidates by ETag, so a warm run is one 304. Pages are walked by hand: `gh --paginate`
 * can stop after the first page. Six files calls run at once.
 *
 * Exit: 0 printed · 2 bad arguments · 3 gh or git failed (nothing printed as a result).
 * Contract: engineering/workflow/merging.md §Merging; relay.md §Starting a feature.
 */
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { analyze, dedupePrs, formatReport, formatWhoElse, selectPrs, stalePrs, whoElse } from './pr-overlap-core.mjs';

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CACHE = path.join(ROOT, '.scratch', 'pr-overlap-cache.json');
const PER_PAGE = 100;
const CONCURRENCY = 6;
/** Bump when the cache's shape changes: an older file is then ignored, not misread. */
const CACHE_VERSION = 1;

function parseArgs(argv) {
  const o = { verbose: false, json: false, drafts: true, bots: false, cache: true, repo: 'Laticent/lattice', branch: null, files: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--verbose') o.verbose = true;
    else if (a === '--json') o.json = true;
    else if (a === '--no-drafts') o.drafts = false;
    else if (a === '--bots') o.bots = true;
    else if (a === '--no-cache') o.cache = false;
    else if (a === '--repo' || a === '--branch') {
      if (!argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`${a} needs a value`);
      o[a.slice(2)] = argv[++i];
    } else if (a === '--files') {
      o.files = [];
      while (argv[i + 1] && !argv[i + 1].startsWith('--')) o.files.push(argv[++i]);
      if (!o.files.length) throw new Error('--files needs at least one path');
    } else throw new Error(`unknown argument ${a}`);
  }
  if (o.files && !o.branch) throw new Error('--files needs --branch <name>');
  return o;
}

let calls = 0;
/** One `gh api` GET, parsed. */
async function gh(endpoint) {
  calls++;
  const { stdout } = await run('gh', ['api', endpoint], { maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(stdout);
}

/** Every page of a list endpoint, walked until a short page. */
async function pages(endpoint) {
  const all = [];
  for (let page = 1; ; page++) {
    const got = await gh(`${endpoint}${endpoint.includes('?') ? '&' : '?'}per_page=${PER_PAGE}&page=${page}`);
    all.push(...got);
    if (got.length < PER_PAGE) return all;
  }
}

/**
 * The open-PR list, revalidated by ETag: an unchanged page answers 304 with no body (about
 * 1.2 MB less per 100 PRs, and free against the rate limit), and its cached copy is reused.
 * `gh api` exits 1 on a 304, so the status is read from the `-i` headers, not the exit code.
 */
async function openPrs(repo, saved = []) {
  const all = [];
  const etags = [];
  for (let page = 1; ; page++) {
    const endpoint = `repos/${repo}/pulls?state=open&per_page=${PER_PAGE}&page=${page}`;
    const prev = saved[page - 1];
    const args = ['api', '-i', endpoint, ...(prev?.etag ? ['-H', `If-None-Match: ${prev.etag}`] : [])];
    calls++;
    let stdout;
    try {
      ({ stdout } = await run('gh', args, { maxBuffer: 64 * 1024 * 1024 }));
    } catch (err) {
      if (!/^HTTP\/[\d.]+ 304/.test(err.stdout || '')) throw err;
      stdout = err.stdout;
    }
    let got;
    // Read the status line, not the exit code, so a gh that exits 0 on a 304 still works.
    if (/^HTTP\/[\d.]+ 304/.test(stdout)) {
      if (!prev) throw new Error(`HTTP 304 for ${endpoint} with nothing cached`);
      got = prev.body;
      etags.push(prev);
    } else {
      const cut = stdout.search(/\r?\n\r?\n/);
      const head = stdout.slice(0, cut);
      got = JSON.parse(stdout.slice(cut).trim()).map(slim);
      etags.push({ etag: head.match(/^etag:\s*(.+?)\s*$/im)?.[1] || null, body: got });
    }
    all.push(...got);
    if (got.length < PER_PAGE) return { prs: all, pages: etags };
  }
}

/** The fields this tool reads from a list row, so the cache stays small. */
function slim(p) {
  return {
    number: p.number,
    title: p.title,
    draft: Boolean(p.draft),
    bot: p.user?.type === 'Bot',
    sha: p.head.sha,
    head: p.head.ref,
    base: p.base.ref,
    created_at: p.created_at,
  };
}

/** Run `fn` over `items`, at most `limit` at once. */
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function readCache() {
  try {
    const c = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
    return c.version === CACHE_VERSION ? c : {};
  } catch {
    return {};
  }
}

function writeCache(cache) {
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, JSON.stringify(cache));
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`conflicts: ${err.message}`);
    process.exit(2);
  }
  const t0 = performance.now();
  const saved = opts.cache ? readCache() : {};
  const cache = saved.prs || {};
  const { prs: rows, pages: listPages } = await openPrs(opts.repo, saved.list);
  const listed = dedupePrs(rows);
  const prs = selectPrs(listed, opts);
  const stale = stalePrs(prs, cache);
  await pool(stale, CONCURRENCY, async (p) => {
    const files = await pages(`repos/${opts.repo}/pulls/${p.number}/files`);
    cache[p.number] = {
      sha: p.sha,
      files: files.map((f) => f.filename),
      changes: files.reduce((n, f) => n + f.additions + f.deletions, 0),
    };
  });
  // Keep only open PRs, so the cache never grows past the queue.
  const open = new Set(listed.map((p) => String(p.number)));
  for (const k of Object.keys(cache)) if (!open.has(k)) delete cache[k];
  if (opts.cache) writeCache({ version: CACHE_VERSION, list: listPages, prs: cache });
  const full = prs.map((p) => ({ ...p, files: cache[p.number].files, changes: cache[p.number].changes }));
  const ms = Math.round(performance.now() - t0);
  const scope = `${prs.length} of ${listed.length} open PRs (drafts ${opts.drafts ? 'in' : 'out'}, bots ${opts.bots ? 'in' : 'out'})`;
  const stats = { apiCalls: calls, refetched: stale.length, ms };

  if (opts.branch) {
    const own = listed.find((p) => p.head === opts.branch);
    const self = own?.number ?? null;
    let files = opts.files;
    if (!files) {
      // The PR's own list only when it is from the current head; else the branch from git.
      files = own && cache[self]?.sha === own.sha ? cache[self].files : gitFiles(opts.branch);
    }
    const rows = whoElse(full, files, self);
    if (opts.json) return console.log(JSON.stringify({ branch: opts.branch, self, files, rows, stats }, null, 2));
    return console.log(formatWhoElse(rows, { branch: opts.branch, files, verbose: opts.verbose }));
  }

  const model = analyze(full);
  if (opts.json) return console.log(JSON.stringify({ ...model, stats }, null, 2));
  const header = `${scope}; ${stats.apiCalls} API calls, ${stats.refetched} refetched, ${(ms / 1000).toFixed(1)} s`;
  console.log(formatReport(model, { verbose: opts.verbose, header }));
}

/** The branch's files against main, from git: committed on the branch, plus uncommitted and untracked when it is checked out. */
function gitFiles(branch) {
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  const committed = git('diff', '--name-only', `origin/main...${branch}`);
  const here = git('rev-parse', '--abbrev-ref', 'HEAD')[0] === branch;
  const current = here ? [...git('diff', '--name-only', 'HEAD'), ...git('ls-files', '--others', '--exclude-standard')] : [];
  return [...committed, ...current];
}

main().catch((err) => {
  console.error(`conflicts: ${(err.stderr || err.message || String(err)).trim().split('\n')[0]}`);
  process.exit(3);
});

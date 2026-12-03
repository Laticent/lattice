/**
 * The shared GitHub PR reader for the fleet tools (`npm run conflicts`, tools/cc-query.mjs): one
 * `gh api` call per request, pages walked by hand (`gh --paginate` can stop after the first page),
 * bounded concurrency, and the open-PR list revalidated by ETag so an unchanged queue costs one
 * 304 and no body (about 1.2 MB less per 100 PRs, and free against the rate limit).
 *
 * Every caller gets its own counter (`reader.calls`), so each tool can report what it spent.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const PER_PAGE = 100;
const STATUS_304 = /^HTTP\/[\d.]+ 304/;

/** The fields the fleet tools read from a list row, so a cache stays small. */
export function slim(p) {
  return {
    number: p.number,
    title: p.title,
    draft: Boolean(p.draft),
    // GitHub's auto-merge is on (the PR is armed). It can read null while the PR is in the merge queue.
    armed: Boolean(p.auto_merge),
    bot: p.user?.type === 'Bot',
    sha: p.head.sha,
    head: p.head.ref,
    base: p.base.ref,
    created_at: p.created_at,
    updated_at: p.updated_at,
  };
}

/** Run `fn` over `items`, at most `limit` at once, results in input order. */
export async function pool(items, limit, fn) {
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

export function createReader({ exec = run } = {}) {
  const reader = {
    calls: 0,
    /** One `gh api` GET, parsed. */
    async get(endpoint) {
      reader.calls++;
      const { stdout } = await exec('gh', ['api', endpoint], { maxBuffer: 64 * 1024 * 1024 });
      return JSON.parse(stdout);
    },
    /** Every page of a list endpoint, walked until a short page. */
    async pages(endpoint) {
      const all = [];
      for (let page = 1; ; page++) {
        const got = await reader.get(`${endpoint}${endpoint.includes('?') ? '&' : '?'}per_page=${PER_PAGE}&page=${page}`);
        all.push(...got);
        if (got.length < PER_PAGE) return all;
      }
    },
    /**
     * The open-PR list, revalidated by ETag against `saved` (the `pages` a previous call returned).
     * `gh api` exits 1 on a 304, so the status is read from the `-i` headers, not the exit code.
     * Returns { prs, pages } with each row `slim`med; keep `pages` for the next call.
     */
    async openPrs(repo, saved = []) {
      const all = [];
      const kept = [];
      for (let page = 1; ; page++) {
        const endpoint = `repos/${repo}/pulls?state=open&per_page=${PER_PAGE}&page=${page}`;
        const prev = saved[page - 1];
        const args = ['api', '-i', endpoint, ...(prev?.etag ? ['-H', `If-None-Match: ${prev.etag}`] : [])];
        reader.calls++;
        let stdout;
        try {
          ({ stdout } = await exec('gh', args, { maxBuffer: 64 * 1024 * 1024 }));
        } catch (err) {
          if (!STATUS_304.test(err.stdout || '')) throw err;
          stdout = err.stdout;
        }
        let got;
        // Read the status line, not the exit code, so a gh that exits 0 on a 304 still works.
        if (STATUS_304.test(stdout)) {
          if (!prev) throw new Error(`HTTP 304 for ${endpoint} with nothing cached`);
          got = prev.body;
          kept.push(prev);
        } else {
          const cut = stdout.search(/\r?\n\r?\n/);
          got = JSON.parse(stdout.slice(cut).trim()).map(slim);
          kept.push({ etag: stdout.slice(0, cut).match(/^etag:\s*(.+?)\s*$/im)?.[1] || null, body: got });
        }
        all.push(...got);
        if (got.length < PER_PAGE) return { prs: dedupe(all), pages: kept };
      }
    },
  };
  return reader;
}

/** One row per PR number: a PR opened mid-walk can show on two list pages. */
export function dedupe(prs) {
  const seen = new Set();
  return prs.filter((p) => !seen.has(p.number) && seen.add(p.number));
}

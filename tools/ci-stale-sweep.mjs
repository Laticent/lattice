#!/usr/bin/env node
/**
 * Clear stale "head not built" failures on every open PR, on a schedule (owner, 2026-12-05, #3810: "we
 * should have a solution for this type of jank that is automated and doesn't involve me").
 *
 * A run that built nothing fails "head not built" (.github/workflows/ci.yml, the Verify gate). Once a
 * real build of the same head is green, that failure is stale, but GitHub keeps counting it and the PR
 * reads blocked. ci.yml's `ci-clear-stale` job re-runs such runs when a build finishes; this sweep
 * catches the rest: failures older than that job (#3766), a failure that landed after the build, a
 * re-run that was missed. For each open PR it reads the head's `ci` check runs; when one passed and
 * some ci.yml runs on that head failed with their `changes` job skipped (they built nothing), it
 * re-runs those runs' failed jobs. The re-run's gate carries the green verdict forward and passes. A
 * real failure (a run whose `changes` ran) is never touched, nor is a PR with no green build.
 *
 *   node tools/ci-stale-sweep.mjs [--repo owner/name] [--dry-run]
 * Exit 0 always on a finished sweep (it is housekeeping; a PR it cannot read is reported and skipped).
 * Contract: engineering/workflow/merging.md §Merging; .github/workflows/ci-stale-sweep.yml runs it hourly.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

// A sparse CI checkout carries only this file, and it passes --repo or GITHUB_REPOSITORY, so the resolver
// (tools/lib/repo-slug.js) loads only when neither names the repository.
const defaultRepo = () => process.env.GITHUB_REPOSITORY || createRequire(import.meta.url)('./lib/repo-slug.js').resolveRepo();

/** One `gh api` call (GET unless `method`), parsed as JSON. Throws on failure. */
export function ghApi(endpoint, method = 'GET') {
  const r = spawnSync('gh', ['api', '-X', method, endpoint], { encoding: 'utf8', timeout: 30_000, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error((r.stderr || `exit ${r.status}`).trim().split('\n')[0]);
  return r.stdout.trim() ? JSON.parse(r.stdout) : null;
}

/** Attempts after which a run is left alone: a re-run that keeps failing is not stale, it is real. */
export const MAX_ATTEMPTS = 3;

/**
 * The ci.yml runs to re-run on one head: failed, built nothing, tried fewer than MAX_ATTEMPTS times,
 * and the head's NEWEST completed `ci` check passed — the same verdict the re-run's gate carries
 * forward (.github/workflows/ci.yml, the "head not built" block), so a re-run here always passes. PURE.
 */
export function staleRuns(checkRuns, workflowRuns, jobsOf) {
  const done = checkRuns
    .filter((c) => c.name === 'ci' && c.app?.slug === 'github-actions' && c.status === 'completed')
    .sort((a, b) => String(a.started_at).localeCompare(String(b.started_at)));
  if (done.at(-1)?.conclusion !== 'success') return [];
  return workflowRuns
    .filter((r) => r.path === '.github/workflows/ci.yml' && r.status === 'completed' && r.conclusion === 'failure' && (r.run_attempt || 1) < MAX_ATTEMPTS)
    .filter((r) => (jobsOf(r.id) || []).find((j) => j.name === 'changes')?.conclusion === 'skipped')
    .map((r) => r.id);
}

/** Sweep every open PR. `api(endpoint, method)` is injected by the test. Returns the report lines. */
export function sweep({ repo, api = ghApi, dryRun = false }) {
  const lines = [];
  const prs = [];
  for (let page = 1; page <= 10; page++) {
    const got = api(`repos/${repo}/pulls?state=open&per_page=100&page=${page}`) || [];
    prs.push(...got);
    if (got.length < 100) break;
  }
  for (const pr of prs.filter((p) => !p.draft)) {
    const sha = pr.head.sha;
    try {
      const checks = api(`repos/${repo}/commits/${sha}/check-runs?check_name=ci&filter=all&per_page=100`)?.check_runs || [];
      const runs = api(`repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`)?.workflow_runs || [];
      const ids = staleRuns(checks, runs, (id) => api(`repos/${repo}/actions/runs/${id}/jobs?per_page=100`)?.jobs);
      for (const id of ids) {
        if (!dryRun) api(`repos/${repo}/actions/runs/${id}/rerun-failed-jobs`, 'POST');
        lines.push(`#${pr.number} ${sha.slice(0, 7)}: ${dryRun ? 'would re-run' : 're-ran'} stale run ${id}`);
      }
    } catch (err) {
      lines.push(`#${pr.number}: skipped, GitHub could not be read (${err.message})`);
    }
  }
  if (!lines.length) lines.push(`no stale runs on ${prs.length} open PRs`);
  return lines;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2);
  const repo = argv.includes('--repo') ? argv[argv.indexOf('--repo') + 1] : defaultRepo();
  console.log(sweep({ repo, dryRun: argv.includes('--dry-run') }).join('\n'));
}

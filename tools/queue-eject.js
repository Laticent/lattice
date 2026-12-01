/**
 * Has the merge queue already ejected a PR at its current head? Shared by the merge question
 * (tools/merge-question.mjs, through tools/night-eligible.mjs) and the relay baton (tools/baton.js), which
 * lets a branch parked at the merge gate be handed on once the queue ejected that head. CommonJS and
 * synchronous-capable, so the baton, a synchronous CLI, can read it without a second copy.
 */

/**
 * A head the merge queue already ejected may not be queued again until it changes (owner, 2026-11-29, #3656).
 *
 * WHAT IT MATCHES ON, AND WHY. A merge-queue run's ref is `gh-readonly-queue/main/pr-<N>-<base sha>`, so the
 * PR number is in the ref. The PR head the group was built from is not: the queue's commit is a squash onto the
 * base (its one parent is the base), and GitHub's REST timeline gives `added_to_merge_queue` and
 * `removed_from_merge_queue` no commit (GraphQL, which would, refuses cloud sessions). So the head is matched by
 * time. A PR enters the queue only once `ci` has passed on its head, so every queue run built from a head is
 * created after that head's FIRST `ci` check started, and a run built from an older head was created before
 * this head was pushed. GitHub's timestamps run a few seconds out of order (a check whose `completed_at` is
 * before its `started_at` was seen), so the bound is the first check less EJECT_MARGIN_MS, which errs toward
 * refusing.
 *
 * EJECTED means the PR's NEWEST queue run since then failed. A group can fail because of the PR ahead of it:
 * GitHub then keeps the PR in the queue and runs it again (#3627 and #3573 on 2026-11-28 merged at the very heads
 * whose first run had failed), so a later run of any kind, passed, running or regrouped, clears an earlier
 * failure. A PR whose newest run is such a collateral failure and that then left the queue unmerged is still
 * refused; a push clears it. A head with no `ci` check cannot be dated and is refused (such a head cannot pass
 * the required check anyway). A force-push back to a head that already had `ci` checks is judged from that
 * head's first check, so a later head's ejection can refuse it; a push clears that too.
 */
const EJECT_MARGIN_MS = 5 * 60 * 1000;
/** True when `branch` is a merge-queue ref of PR `pr`. No pattern is built from input: a fixed prefix, then a 40-hex base. */
function isQueueRefOf(pr, branch) {
  const prefix = `gh-readonly-queue/main/pr-${Number(pr)}-`;
  return Number.isInteger(Number(pr)) && typeof branch === 'string' && branch.startsWith(prefix) && /^[0-9a-f]{40}$/.test(branch.slice(prefix.length));
}

/** The first `ci` check on the head, less the margin, as an ISO string; '' when the head has none. */
function ejectBound(ciChecks) {
  const first = (ciChecks || [])
    .filter((c) => c.name === 'ci' && c.app === 'github-actions' && c.startedAt)
    .map((c) => c.startedAt)
    .sort()[0];
  if (!first) return '';
  const t = Date.parse(first);
  return Number.isFinite(t) ? new Date(t - EJECT_MARGIN_MS).toISOString().replace(/\.\d{3}Z$/, 'Z') : '';
}

/** The reason a PR's current head may not be queued again, or '' when it may. Pure. */
function ejectedReason(pr, headSha, ciChecks, queueRuns) {
  const short = String(headSha || '').slice(0, 7);
  const bound = ejectBound(ciChecks);
  if (!bound) return `#${pr}'s head ${short} has no \`ci\` check, so whether the merge queue already ejected it cannot be told`;
  const newest = (queueRuns || [])
    .filter((r) => isQueueRefOf(pr, r.headBranch) && String(r.createdAt) >= bound)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  if (!newest || newest.conclusion !== 'failure') return '';
  return `the merge queue already ejected #${pr} at head ${short} (run ${newest.id}, ${newest.createdAt}); push a change before it is queued again`;
}

/**
 * The facts `ejectedReason` needs: every `ci` check on the head (not only the latest, which a re-run replaces),
 * and every `merge_group` run of ci.yml created since the bound, whatever its outcome (a later run clears an
 * earlier failure). A head with no `ci` check needs no run list. Throws when a list is too long to read, so the
 * caller fails closed.
 *
 * Written once as steps: each `yield` is a repo-relative GitHub API path and receives its JSON, so the
 * async merge question (`queueFacts`) and the synchronous baton (`queueFactsSync`) drive the same code.
 */
function* queueFactsSteps(sha) {
  const checks = yield `commits/${sha}/check-runs?check_name=ci&filter=all&per_page=100`;
  if ((checks.total_count ?? 0) > 100) throw new Error(`head ${sha.slice(0, 7)} has more than 100 ci checks`);
  const ciChecks = checks.check_runs.map((c) => ({ name: c.name, app: c.app?.slug, status: c.status, conclusion: c.conclusion, startedAt: c.started_at }));
  const bound = ejectBound(ciChecks);
  if (!bound) return { ciChecks, queueRuns: [] };
  const queueRuns = [];
  const MAX_PAGES = 5;
  for (let page = 1; ; page++) {
    const runs = yield `actions/workflows/ci.yml/runs?event=merge_group&per_page=100&page=${page}&created=${encodeURIComponent(`>=${bound}`)}`;
    queueRuns.push(...runs.workflow_runs.map((r) => ({ id: r.id, headBranch: r.head_branch, conclusion: r.conclusion, createdAt: r.created_at })));
    if (runs.workflow_runs.length < 100) break;
    if (page === MAX_PAGES) throw new Error(`more than ${MAX_PAGES * 100} merge-queue runs since head ${sha.slice(0, 7)} first had a ci check`);
  }
  return { ciChecks, queueRuns };
}

/** `queueFactsSteps` driven by an async `api(path, token)`, as tools/night-eligible.mjs reads GitHub. */
async function queueFacts(sha, token, api) {
  const steps = queueFactsSteps(sha);
  let step = steps.next();
  while (!step.done) step = steps.next(await api(step.value, token));
  return step.value;
}

/** `queueFactsSteps` driven by a synchronous `get(path)`, as the baton reads GitHub (tools/relay-core.js `ghApi`). */
function queueFactsSync(sha, get) {
  const steps = queueFactsSteps(sha);
  let step = steps.next();
  while (!step.done) step = steps.next(get(step.value));
  return step.value;
}

module.exports = { EJECT_MARGIN_MS, isQueueRefOf, ejectBound, ejectedReason, queueFacts, queueFactsSync };

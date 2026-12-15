/**
 * The pure half of tools/arm-batch.mjs: which PRs of an approved batch to arm now, in what order,
 * and which to hold back. No gh, no fs, so a test drives it directly.
 *
 * The rule (owner, 2026-12-01, event 112a5d59-2c12-4678-81a8-947babd98c14: arming the 10:15 batch in
 * answer order "is a failure in our workflow"): two PRs that share a file never sit in the merge
 * queue together, because the second one is ejected when the first lands and costs a CI cycle.
 *   1. Order the batch with tools/pr-overlap-core.mjs `mergeOrder` (#15): PRs that share no file go
 *      first, then each cluster of overlapping PRs, smallest first. A PR's declared `waits on: #M`
 *      (its living comment's BATON block) moves it after #M.
 *   2. Walk that order. A PR arms now only when it shares no file with a PR already armed or queued,
 *      nor with a PR ahead of it in this batch that is still open (armed now or held). So each
 *      overlapping chain arms its first PR only, and disjoint PRs arm in parallel.
 *   3. A PR that waits on a PR that has not merged is held. A PR whose base is not `main` is held.
 *   4. Only a PR that can land counts as ahead: one in the merge queue, or one armed that GitHub can
 *      queue (no conflict, no failed `ci`, nothing but a pending check between it and the queue). An
 *      armed PR that cannot land (`blocked`, from `landBlock`) holds nothing back, and the plan
 *      reports it with the reason, so a dead entry is fixed, not waited on (command center, 2026-12-04:
 *      Dependabot #3767 sat armed and blocked for two days and held #3806, #3787 and #3791).
 * A held PR arms on a later run, once the PR ahead of it has landed (`#N merged`, or the command
 * center's check-in). Contract: engineering/workflow/merging.md §Merging.
 */
import { cleanFiles, mergeOrder, overlapPairs } from './pr-overlap-core.mjs';

/** The living comment's marker (tools/relay-core.js `MARKER`): a comment that STARTS with it. */
export const LIVING_MARKER = '<!-- relay-handoff -->';

/**
 * The PR numbers a living comment's `waits on:` line names, or [] for none. Reads the BATON block
 * the way tools/relay-core.js `parseLiving` does: the first fenced block of a body that starts with
 * the marker. A comment that only quotes the marker is not a living comment.
 */
export function waitsOn(body) {
  if (typeof body !== 'string' || !body.startsWith(LIVING_MARKER)) return [];
  const block = /```\n([\s\S]*?)\n```/.exec(body);
  const line = block ? /^waits on: (.*)$/m.exec(block[1]) : null;
  if (!line) return [];
  // Only the leading list counts: "none (…#4173…)" waits on nothing; a parenthetical is commentary.
  const lead = line[1].split('(')[0];
  if (/^\s*(none|nothing|-)\b/i.test(lead)) return [];
  return [...new Set([...lead.matchAll(/#(\d+)/g)].map((m) => Number(m[1])))];
}

const CI_FAILED = new Set(['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure', 'stale']);
/**
 * How long after a green `ci` run finishes the plan still treats the PR as able to land. In that
 * window `ci-clear-stale` (.github/workflows/ci.yml) is still re-running the head's stale failed runs,
 * and GitHub is still recomputing `mergeable_state`, so a red or `blocked` read is not yet the answer.
 */
export const SETTLE_MS = 10 * 60 * 1000;

/**
 * Why an armed PR cannot enter the merge queue, or '' when it can (or may: a pending check, a green
 * build that has not settled, or a state GitHub has not computed yet counts as "can", so the plan errs
 * toward holding). PURE.
 * @param {{draft?:boolean, mergeable?:boolean|null, mergeable_state?:string}} pull GitHub's `pulls/{n}` row
 * @param {{status:string, conclusion:string|null, completed_at?:string|null}[]} ciRuns the head's `ci`
 *   check runs from GitHub Actions, the newest attempt in each suite (the check-runs API's default)
 * @param {number} [now] the clock, in ms
 */
export function landBlock(pull, ciRuns, now = Date.now()) {
  if (pull.draft) return 'it is a draft';
  if (pull.mergeable === false || pull.mergeable_state === 'dirty') return 'it conflicts with main; its session merges main in (#16)';
  if (ciRuns.some((r) => r.status !== 'completed')) return '';
  if (!ciRuns.length) return 'no `ci` run on its head (head not built); add the ci:run label';
  const settling = ciRuns.some((r) => r.conclusion === 'success' && now - Date.parse(r.completed_at || 0) < SETTLE_MS);
  if (settling) return '';
  const failed = ciRuns.filter((r) => CI_FAILED.has(r.conclusion));
  if (failed.length) {
    const n = ciRuns.length;
    const fix = failed.every((r) => r.conclusion === 'cancelled')
      ? 're-run the cancelled run'
      : 'add the ci:run label for a fresh build; a green build re-runs a stale head-not-built failure';
    return `\`ci\` failed on its head (${failed.length} of ${n} run${n === 1 ? '' : 's'}; GitHub counts every one); ${fix}`;
  }
  if (pull.mergeable_state === 'blocked') return 'GitHub reads it blocked with `ci` green: a required approval or another ruleset rule is unmet';
  return '';
}

/**
 * The plan for one batch.
 * @param {object} o
 * @param {number[]} o.batch the PRs the owner approved, in any order
 * @param {{number:number, sha:string, head:string, base:string, changes:number, created_at:string,
 *   files:string[], armed?:boolean, queued?:boolean, blocked?:string, waitsOn?:number[]}[]} o.open every open PR the
 *   plan needs: each batch PR, and each PR that is armed or queued. `blocked`: armed, not queued, and
 *   unable to enter the queue, with why (`landBlock`); '' or absent when it can
 * @param {Set<number>} [o.merged] PRs a `waits on` line names that have merged
 * @returns {{order:number[][], arm:{number:number, sha:string}[], already:number[],
 *   held:{number:number, why:string}[], gone:number[], blocked:{number:number, why:string}[]}}
 *   order: the batch as chains, each to land in turn (a lone PR is a chain of one); arm: arm now;
 *   already: batch PRs already armed or queued; held: why each waits; gone: batch PRs not open;
 *   blocked: armed PRs that cannot land, in the batch or sharing a file with it, which hold nothing.
 */
export function planArming({ batch, open, merged = new Set() }) {
  const byNumber = new Map(open.map((p) => [p.number, { ...p, files: cleanFiles(p.files || []) }]));
  const wanted = [...new Set(batch)];
  const gone = wanted.filter((n) => !byNumber.has(n));
  const members = wanted.filter((n) => byNumber.has(n)).map((n) => byNumber.get(n));
  // Only a PR that can land ejects anything: one queued, or one armed that GitHub can queue (rule 4).
  const dead = (p) => !p.queued && p.armed && Boolean(p.blocked);
  const busy = [...byNumber.values()].filter((p) => p.queued || (p.armed && !dead(p)));

  const inBatch = new Set(members.map((p) => p.number));
  const pairs = overlapPairs(members);
  const { independent, clusters } = mergeOrder(members, pairs);
  const chains = [...independent.map((n) => [n]), ...clusters.map((c) => c.order)];
  const order = afterDependencies(chains.flat(), (n) => (byNumber.get(n).waitsOn || []).filter((m) => inBatch.has(m)));

  const shared = (a, b) => {
    const theirs = new Set(b.files);
    return a.files.filter((f) => theirs.has(f));
  };
  const ahead = [];
  const arm = [];
  const already = [];
  const held = [];
  for (const n of order) {
    const p = byNumber.get(n);
    if (p.armed || p.queued) {
      already.push(n);
      // One that cannot land holds nothing back (rule 4).
      if (!dead(p)) ahead.push(p);
      continue;
    }
    const blocked = blockedOutright(p, { byNumber, merged });
    if (blocked) {
      // It cannot land until its base or dependency does, so PRs behind it need not wait for it.
      held.push({ number: n, why: blocked });
      continue;
    }
    const why = holdReason(p, { blockers: [...busy.filter((b) => b.number !== n), ...ahead], shared });
    ahead.push(p);
    if (why) held.push({ number: n, why });
    else arm.push({ number: n, sha: p.sha });
  }
  // Report each dead armed PR the batch would otherwise have waited on: in the batch, or sharing a file with it.
  const blocked = [...byNumber.values()]
    .filter((p) => dead(p) && (inBatch.has(p.number) || members.some((m) => shared(m, p).length)))
    .sort((a, b) => a.number - b.number)
    .map((p) => ({ number: p.number, why: p.blocked }));
  return { order: chainsInOrder(chains, order), arm, already, held, gone, blocked };
}

/** Why `p` cannot arm whatever else is armed (a stacked base, an unmerged dependency), or ''. */
function blockedOutright(p, { byNumber, merged }) {
  if (p.base !== 'main') return `its base is ${p.base}, not main; a stacked PR merges only after its base (#17)`;
  const waiting = (p.waitsOn || []).filter((m) => m !== p.number && !merged.has(m));
  if (!waiting.length) return '';
  const what = waiting.some((m) => byNumber.has(m)) ? 'still open' : 'not merged';
  return `waits on ${waiting.map((m) => `#${m}`).join(', ')} (its living comment), ${what}`;
}

/** Why `p` must wait for a PR that shares a file with it, or '' when it can arm now. */
function holdReason(p, { blockers, shared }) {
  const seen = new Set();
  for (const b of blockers) {
    if (seen.has(b.number)) continue;
    seen.add(b.number);
    const files = shared(p, b);
    if (!files.length) continue;
    const state = b.queued ? 'in the merge queue' : b.armed ? 'armed' : 'ahead of it in this batch';
    const list = files.slice(0, 3).join(', ') + (files.length > 3 ? `, +${files.length - 3}` : '');
    return `after #${b.number} (${state}): they share ${files.length} file${files.length === 1 ? '' : 's'} (${list})`;
  }
  return '';
}

/**
 * Move each PR after the batch PRs it declares it waits on, keeping the order otherwise. A cycle
 * keeps its members where they were: each then holds on the other, and the report says so.
 */
export function afterDependencies(order, depsOf) {
  const out = [];
  const placed = new Set();
  const visiting = new Set();
  const place = (n) => {
    if (placed.has(n) || visiting.has(n)) return;
    visiting.add(n);
    for (const d of depsOf(n)) if (order.includes(d)) place(d);
    visiting.delete(n);
    placed.add(n);
    out.push(n);
  };
  for (const n of order) place(n);
  return out;
}

/** The chains, each in walk order, ordered by where their first PR falls in the walk. */
function chainsInOrder(chains, order) {
  const at = new Map(order.map((n, i) => [n, i]));
  return chains
    .map((c) => [...c].sort((a, b) => at.get(a) - at.get(b)))
    .sort((a, b) => at.get(a[0]) - at.get(b[0]));
}

/** The plan as text: the order, what to arm now (with each head), and what waits and why. */
export function formatPlan(plan) {
  const out = [];
  const total = plan.order.flat().length + plan.gone.length;
  out.push(`arm-batch: ${total} PR${total === 1 ? '' : 's'}; ${plan.arm.length} to arm now, ${plan.already.length} already armed or queued, ${plan.held.length} held`);
  out.push('order (a group of PRs that share files lands left to right; groups run in parallel):');
  for (const [i, c] of plan.order.entries()) out.push(`  ${i + 1}. ${c.map((n) => `#${n}`).join(' → ')}`);
  if (plan.arm.length) {
    out.push('arm now:');
    for (const a of plan.arm) out.push(`  #${a.number}  head ${a.sha.slice(0, 7)}`);
  }
  if (plan.already.length) out.push(`already armed or queued: ${plan.already.map((n) => `#${n}`).join(' ')}`);
  if (plan.held.length) {
    out.push('held (arm on a later run, once the PR named lands):');
    for (const h of plan.held) out.push(`  #${h.number}  ${h.why}`);
  }
  if (plan.gone.length) out.push(`not open (merged or closed): ${plan.gone.map((n) => `#${n}`).join(' ')}`);
  if (plan.blocked?.length) {
    out.push('armed but blocked (it cannot land, so it holds nothing back; fix it or disarm it):');
    for (const b of plan.blocked) out.push(`  #${b.number}  ${b.why}`);
  }
  return out.join('\n');
}

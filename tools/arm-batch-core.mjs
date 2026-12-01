/**
 * The pure half of tools/arm-batch.mjs: which PRs of an approved batch to arm now, in what order,
 * and which to hold back. No gh, no fs, so a test drives it directly and the merge gate runs the
 * same rule (`.claude/hooks/owner-merge-gate.mjs`, `armCheck`).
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
  return [...new Set([...line[1].matchAll(/#(\d+)/g)].map((m) => Number(m[1])))];
}

/**
 * The plan for one batch.
 * @param {object} o
 * @param {number[]} o.batch the PRs the owner approved, in any order
 * @param {{number:number, sha:string, head:string, base:string, changes:number, created_at:string,
 *   files:string[], armed?:boolean, queued?:boolean, stuck?:boolean, waitsOn?:number[]}[]} o.open every open PR the
 *   plan needs: each batch PR, and each PR that is armed or queued. `stuck`: armed, but CI failed on its head
 * @param {Set<number>} [o.merged] PRs a `waits on` line names that have merged
 * @returns {{order:number[][], arm:{number:number, sha:string}[], already:number[],
 *   held:{number:number, why:string}[], gone:number[]}}
 *   order: the batch as chains, each to land in turn (a lone PR is a chain of one); arm: arm now;
 *   already: batch PRs already armed or queued; held: why each waits; gone: batch PRs not open.
 */
export function planArming({ batch, open, merged = new Set() }) {
  const byNumber = new Map(open.map((p) => [p.number, { ...p, files: cleanFiles(p.files || []) }]));
  const wanted = [...new Set(batch)];
  const gone = wanted.filter((n) => !byNumber.has(n));
  const members = wanted.filter((n) => byNumber.has(n)).map((n) => byNumber.get(n));
  // An armed PR whose CI failed cannot enter the queue until a push, so it ejects nothing: it does not block.
  const busy = [...byNumber.values()].filter((p) => p.queued || (p.armed && !p.stuck));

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
      // A stuck one (armed, CI red) cannot land soon, so it holds nothing back.
      if (!p.stuck || p.queued) ahead.push(p);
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
  return { order: chainsInOrder(chains, order), arm, already, held, gone };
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
  return out.join('\n');
}

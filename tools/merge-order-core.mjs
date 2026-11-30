/**
 * The pure half of tools/merge-order.mjs: order PRs given their pairwise conflicts.
 * No git, no fs, so tools/pr-overlap.mjs reuses it on file overlaps and a test drives
 * it directly. The rule and its contract live in tools/merge-order.mjs's header.
 */
/**
 * Pure core: order `prs` given the pairwise `conflicts` and the PRs that
 * conflict with main. No git, so a test drives it directly.
 * @param {{number:number, head:string, base:string, changes:number, created_at:string}[]} prs
 * @param {{a:number, b:number, files:string[]}[]} conflicts pairs of PR numbers
 * @param {Set<number>} dirty PRs that conflict with main
 */
export function orderMerges(prs, conflicts, dirty = new Set()) {
  // A PR stacked on a PR that must rebase first is held with it, not ordered alone.
  const held = new Map([...dirty].map((n) => [n, 'conflicts with main; rebase first']));
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of prs) {
      if (held.has(p.number)) continue;
      const parent = prs.find((q) => q !== p && q.head === p.base && held.has(q.number));
      if (parent) {
        held.set(p.number, `built on #${parent.number}, which is held`);
        grew = true;
      }
    }
  }
  const live = prs.filter((p) => !held.has(p.number));
  const by = new Map(live.map((p) => [p.number, p]));
  const after = new Map(live.map((p) => [p.number, new Set()])); // u -> v: u lands before v
  const why = new Map(live.map((p) => [p.number, []]));
  const rebaseAfter = new Map();
  const dropped = [];

  const reaches = (from, to) => {
    const seen = new Set();
    const stack = [from];
    while (stack.length) {
      const n = stack.pop();
      if (n === to) return true;
      if (seen.has(n)) continue;
      seen.add(n);
      for (const m of after.get(n) || []) stack.push(m);
    }
    return false;
  };

  for (const p of live) {
    const parent = live.find((q) => q !== p && q.head === p.base);
    if (parent) {
      after.get(parent.number).add(p.number);
      why.get(p.number).push(`after #${parent.number}: built on its branch`);
    }
  }
  // A missing date sorts after every dated PR, then by number, so the order never
  // depends on the order of the input.
  const age = (x) => x.created_at || '~'; // missing or empty: after every date
  const byAge = (x, y) => (age(x) < age(y) ? -1 : age(x) > age(y) ? 1 : x.number - y.number);
  const older = (x, y) => (byAge(x, y) <= 0 ? x : y);
  for (const { a, b, files } of conflicts) {
    const x = by.get(a);
    const y = by.get(b);
    if (!x || !y) continue;
    const first = x.changes !== y.changes ? (x.changes < y.changes ? x : y) : older(x, y);
    const second = first === x ? y : x;
    if (reaches(second.number, first.number)) {
      dropped.push({ first: first.number, second: second.number, files });
      continue;
    }
    after.get(first.number).add(second.number);
    why.get(second.number).push(`after #${first.number}: conflicts (${files.slice(0, 3).join(', ')}); rebase once it lands`);
    rebaseAfter.set(second.number, [...(rebaseAfter.get(second.number) || []), first.number]);
  }

  // Kahn's topological sort; ties go to the oldest PR, so the order is deterministic.
  const indeg = new Map(live.map((p) => [p.number, 0]));
  for (const vs of after.values()) for (const v of vs) indeg.set(v, indeg.get(v) + 1);
  const ready = live.filter((p) => indeg.get(p.number) === 0);
  const order = [];
  while (ready.length) {
    ready.sort(byAge);
    const p = ready.shift();
    order.push(p.number);
    for (const v of after.get(p.number)) {
      indeg.set(v, indeg.get(v) - 1);
      if (indeg.get(v) === 0) ready.push(by.get(v));
    }
  }
  // Every input PR lands in exactly one list: a PR left with unmet edges sits on a
  // dependency cycle (two PRs each built on the other), which no order can satisfy.
  const placed = new Set(order);
  const unordered = live.filter((p) => !placed.has(p.number)).map((p) => p.number).sort((x, y) => x - y);
  // Of those, the ones on the cycle itself reach themselves; the rest only depend on it.
  const onCycle = unordered.filter((n) => [...after.get(n)].some((m) => reaches(m, n)));
  return {
    order: order.map((n) => ({ number: n, why: why.get(n).length ? why.get(n) : ['oldest first'] })),
    rebaseAfter: Object.fromEntries(rebaseAfter),
    dirty: [...dirty].sort((x, y) => x - y),
    held: [...held].filter(([n]) => !dirty.has(n)).map(([number, why]) => ({ number, why })),
    unordered,
    onCycle,
    dropped,
  };
}

/**
 * The pure half of `npm run conflicts` (tools/pr-overlap.mjs): which open PRs touch the
 * same files, which files are hot, and the order to merge them in.
 *
 * No gh, no git, no fs: the wrapper fetches, this module decides, and a test drives it
 * with plain objects. File overlap is a proxy for a conflict, not a proof: two PRs can
 * share a file and merge clean. `npm run merge:order` checks the real conflict, pair by
 * pair, on the PRs the merge desk is about to ask about; this tool is the cheap, fleet-wide
 * look before a branch starts or a merge question is built.
 *
 * Contract: engineering/workflow/merging.md §Merging, engineering/workflow/relay.md
 * §Starting a feature, .claude/skills/fleet/SKILL.md (the 🟠 row).
 */
import { orderMerges } from './merge-order-core.mjs';

/**
 * Paths no merge conflict is ever about: each PR adds its own changeset, and a generated
 * file is rebuilt after a merge rather than resolved by hand. GENERATED was measured, not
 * guessed (2026-11-30): the 88 committed files a fresh `npm run build` touched on a clean
 * `main`, plus the skill index (tools/skill-index.js skips an unchanged write, so the
 * timestamp sweep missed it). A file the build rewrites WHOLE is excluded; a file it rewrites only between
 * BEGIN/END GENERATED markers (the theme CSS, base.tokens.css, base.finish.css,
 * status-marks.js, the flowchart and state-chart layouts) stays counted, because a hand edit
 * outside the markers is a real conflict. `dist/` is never committed, so it never appears.
 */
export const EXCLUDE = [
  { why: 'changeset', test: (f) => f.startsWith('.changeset/') },
  { why: 'generated', test: (f) => /\.generated\.[a-z]+$/.test(f) },
  {
    why: 'generated',
    test: (f) =>
      ['tools/regex-census.json', '.vscode/lattice.code-snippets', 'docs/src/lib/ltt/ltt.schema.json', 'design/skills/index.json'].includes(f),
  },
  { why: 'generated', test: (f) => /^\.claude\/skills\/lattice-[^/]+\/SKILL\.md$/.test(f) },
  { why: 'generated', test: (f) => f.startsWith('docs/route-budget.d/') },
];

/** Two live PRs sharing more than this many files earn a 🟠 row on the fleet board. */
export const AT_RISK_SHARED = 5;
/** A file three or more open PRs touch is hot: a new branch coordinates before it edits one. */
export const HOT_MIN = 3;

/** The rule that excludes `file`, or null when the file counts. */
export function excludedBy(file) {
  const hit = EXCLUDE.find((e) => e.test(file));
  return hit ? hit.why : null;
}

/**
 * Keep the PRs this run is about. Drafts count by default: every line of work opens as a
 * draft (relay.md rule 6), so leaving them out would hide most live work.
 * @param {{number:number, draft?:boolean, bot?:boolean}[]} prs
 */
export function selectPrs(prs, { drafts = true, bots = false } = {}) {
  return prs.filter((p) => (drafts || !p.draft) && (bots || !p.bot));
}

/**
 * Which PRs need their file list fetched: those the cache lacks at their current head.
 * @param {{number:number, sha:string}[]} prs
 * @param {Record<string, {sha:string}>} cache keyed by PR number
 */
export function stalePrs(prs, cache = {}) {
  return prs.filter((p) => cache[p.number]?.sha !== p.sha || !Array.isArray(cache[p.number]?.files));
}

/** One row per PR number: a PR opened mid-walk can show on two list pages. */
export function dedupePrs(prs) {
  const seen = new Set();
  return prs.filter((p) => !seen.has(p.number) && seen.add(p.number));
}

/** Drop excluded paths and duplicates, sorted, so every later step sees one clean set. */
export function cleanFiles(files) {
  return [...new Set(files.filter((f) => !excludedBy(f)))].sort();
}

/**
 * Every pair of PRs that share at least one counted file, most shared first.
 * Builds a file -> PRs index first, so the cost follows the shared files, not N².
 * @param {{number:number, files:string[]}[]} prs files already cleaned
 * @returns {{a:number, b:number, files:string[]}[]} a < b
 */
export function overlapPairs(prs) {
  const byFile = fileIndex(prs);
  const pairs = new Map();
  for (const [file, owners] of byFile) {
    for (let i = 0; i < owners.length; i++) {
      for (let j = i + 1; j < owners.length; j++) {
        const key = `${owners[i]}:${owners[j]}`;
        if (!pairs.has(key)) pairs.set(key, { a: owners[i], b: owners[j], files: [] });
        pairs.get(key).files.push(file);
      }
    }
  }
  return [...pairs.values()]
    .map((p) => ({ ...p, files: p.files.sort() }))
    .sort((x, y) => y.files.length - x.files.length || x.a - y.a || x.b - y.b);
}

/** file -> sorted PR numbers that touch it. */
function fileIndex(prs) {
  const byFile = new Map();
  for (const p of [...prs].sort((x, y) => x.number - y.number)) {
    for (const f of p.files) {
      if (!byFile.has(f)) byFile.set(f, []);
      byFile.get(f).push(p.number);
    }
  }
  return byFile;
}

/** Files at least `min` PRs touch, most PRs first, then by name. */
export function hotFiles(prs, min = HOT_MIN) {
  return [...fileIndex(prs)]
    .filter(([, owners]) => owners.length >= min)
    .map(([file, owners]) => ({ file, prs: owners }))
    .sort((x, y) => y.prs.length - x.prs.length || (x.file < y.file ? -1 : 1));
}

/**
 * The merge order: PRs that share no file with any other go first (oldest first), then each
 * cluster of overlapping or stacked PRs (a connected group) in the order tools/merge-order-core.mjs
 * gives it: of two overlapping PRs the smaller lands first, so the larger rebases once per
 * partner and each conflict is met once. Clusters go biggest first, since they hold the most
 * rebases; ties by their lowest PR number.
 * @param {{number:number, head:string, base:string, changes:number, created_at:string}[]} prs
 * @param {{a:number, b:number, files:string[]}[]} pairs
 */
export function mergeOrder(prs, pairs) {
  const parent = new Map(prs.map((p) => [p.number, p.number]));
  const find = (n) => (parent.get(n) === n ? n : find(parent.get(n)));
  for (const { a, b } of pairs) if (parent.has(a) && parent.has(b)) parent.set(find(a), find(b));
  // A PR built on another PR's branch joins its cluster, so orderMerges sees the dependency.
  for (const p of prs) {
    const base = prs.find((q) => q !== p && q.head === p.base);
    if (base) parent.set(find(p.number), find(base.number));
  }
  const groups = new Map();
  for (const p of prs) {
    const root = find(p.number);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(p);
  }
  const independent = [];
  const clusters = [];
  for (const members of groups.values()) {
    if (members.length === 1) {
      independent.push(members[0]);
      continue;
    }
    const inside = new Set(members.map((p) => p.number));
    const edges = pairs.filter((e) => inside.has(e.a) && inside.has(e.b));
    const r = orderMerges(members, edges);
    clusters.push({ order: [...r.order.map((o) => o.number), ...r.unordered], rebaseAfter: r.rebaseAfter });
  }
  const age = (x) => x.created_at || '~';
  independent.sort((x, y) => (age(x) < age(y) ? -1 : age(x) > age(y) ? 1 : x.number - y.number));
  clusters.sort((x, y) => y.order.length - x.order.length || Math.min(...x.order) - Math.min(...y.order));
  return { independent: independent.map((p) => p.number), clusters };
}

/**
 * "Who else is in these files?" for a branch about to start or already open.
 * @param {{number:number, files:string[]}[]} prs cleaned
 * @param {string[]} files the branch's files (cleaned here)
 * @param {number|null} self the branch's own PR, left out
 */
export function whoElse(prs, files, self = null) {
  const mine = new Set(cleanFiles(files));
  const hot = new Set(hotFiles(prs).map((h) => h.file));
  return prs
    .filter((p) => p.number !== self)
    .map((p) => ({ number: p.number, files: p.files.filter((f) => mine.has(f)) }))
    .filter((p) => p.files.length)
    .map((p) => ({ ...p, hot: p.files.filter((f) => hot.has(f)) }))
    .sort((x, y) => y.files.length - x.files.length || x.number - y.number);
}

/** The whole model the text and --json outputs are built from. */
export function analyze(prs) {
  const clean = prs.map((p) => ({ ...p, files: cleanFiles(p.files) }));
  const pairs = overlapPairs(clean);
  return {
    prs: clean.map(({ number, title, draft, sha, changes }) => ({ number, title, draft, sha, changes })),
    pairs,
    atRisk: pairs.filter((p) => p.files.length > AT_RISK_SHARED).map(({ a, b, files }) => ({ a, b, shared: files.length })),
    hot: hotFiles(clean),
    order: mergeOrder(clean, pairs),
  };
}

const list = (files, n) => files.slice(0, n).join(', ') + (files.length > n ? `, +${files.length - n}` : '');
const nums = (ns) => ns.map((n) => `#${n}`).join(' ');

/**
 * The default report: about 25 lines. `verbose` lifts every cap.
 * @param {ReturnType<typeof analyze>} model
 * @param {{verbose?:boolean, header?:string}} opts
 */
export function formatReport(model, { verbose = false, header = '' } = {}) {
  const cap = (arr, n) => (verbose ? arr : arr.slice(0, n));
  const more = (arr, n, what) => (!verbose && arr.length > n ? [`  … ${arr.length - n} more ${what} (--verbose)`] : []);
  const out = [];
  if (header) out.push(header);
  out.push(`Overlapping pairs (${model.pairs.length}, shared files):`);
  if (!model.pairs.length) out.push('  none');
  for (const p of cap(model.pairs, 8)) {
    out.push(`  #${p.a} × #${p.b}  ${p.files.length}  ${verbose ? p.files.join(', ') : list(p.files, 3)}`);
  }
  out.push(...more(model.pairs, 8, 'pairs'));
  out.push(`Hot files (${HOT_MIN}+ PRs, ${model.hot.length}):`);
  if (!model.hot.length) out.push('  none');
  for (const h of cap(model.hot, 6)) out.push(`  ${h.file}  ${nums(h.prs)}`);
  out.push(...more(model.hot, 6, 'hot files'));
  out.push('Merge order:');
  if (model.order.independent.length) out.push(`  independent, oldest first: ${nums(model.order.independent)}`);
  for (const [i, c] of model.order.clusters.entries()) {
    out.push(`  cluster ${i + 1}: ${c.order.map((n) => `#${n}`).join(' → ')}`);
  }
  return out.join('\n');
}

/** The --branch report. A `*` marks a hot file (open in HOT_MIN or more PRs). */
export function formatWhoElse(rows, { branch, files, verbose = false }) {
  const counted = cleanFiles(files).length;
  const out = [`${branch}: ${counted} counted file(s); ${rows.length} open PR(s) share them.`];
  for (const r of verbose ? rows : rows.slice(0, 10)) {
    const hot = new Set(r.hot);
    const marked = r.files.map((f) => (hot.has(f) ? `${f}*` : f));
    out.push(`  #${r.number}  ${r.files.length}  ${verbose ? marked.join(', ') : list(marked, 3)}`);
  }
  if (!verbose && rows.length > 10) out.push(`  … ${rows.length - 10} more (--verbose)`);
  if (rows.some((r) => r.hot.length)) out.push(`* hot: open in ${HOT_MIN}+ PRs. Coordinate with those PRs' sessions, or wait for them to merge.`);
  return out.join('\n');
}

#!/usr/bin/env node
/**
 * May this PR merge without the owner's word? One answer, read from GitHub, the same way every time.
 *
 * The safe-to-undo flow (the owner's decisions, 2026-12-01: phase 1 "A", event 88a9ec6d; D1 A, D2 B,
 * D3 A, event 7f7ac51f) replaced the old modes: in the command center, the merge gate
 * (.claude/hooks/owner-merge-gate.mjs) lets the session's own merge of a PR through when THIS tool,
 * taken from `origin/main` rather than the working tree, finds it eligible, and the merge brake is off.
 * The rules, from the owner's choices of 2026-11-21 onward, each reviewed by a red team, an inversion
 * and a checker:
 *   - VERY HIGH only: the newest 🚦 card, posted by the owner's account and never edited,
 *     reads VERY HIGH on its confidence line, picks MERGE, names a checker on its graded-by line, and
 *     names the PR's current head sha (a card that names an older head graded other code);
 *   - the owner's own work: the PR and the card come from an owner login, from this
 *     repository (no forks), and not from the merging session itself;
 *   - green: the `ci` check from GitHub Actions succeeded on the head, GitHub reports the
 *     PR clean or merely behind `main`, and no nightly or golden-bless run on `main` is red;
 *   - not ejected: the merge queue has not already failed this head (`ejectedReason`, 2026-11-29);
 *   - safe to undo: every changed path, old and new, sits under an allowed root and matches no
 *     never-merge pattern (control plane, security, export, visual: those wait for the owner); no
 *     breaking record (a `**Breaking:**` line or a `major` changeset bump); no security, release or
 *     dependency label; not a release; no bot. The owner kept today's roots (D2 B).
 * Anything unreadable, missing or over a size limit is a no.
 *
 * A narrow HIGH (the owner's decision, 2026-11-30, "narrow", event 8d25891d-614f-4be1-bc77-a3991481dd88):
 * with `--allow-high`, which the gate passes, a HIGH card passes too when its ceiling block shows why
 * it cannot reach VERY HIGH, what that would take, and that only the owner or a real device could do
 * it (`ceilingReason`). Every other rule above still holds.
 *
 * Usage: node tools/merge-eligible.mjs <pr> --session <session_…> [--allow-high] [--json]
 *   exit 0 eligible · 1 not eligible (the reasons print) · 2 bad input · 3 GitHub could
 *   not be read (the gate treats every non-zero exit as "no", so it fails closed).
 * Needs GITHUB_TOKEN. Contract: engineering/workflow/merging.md §Merging, "The safe-to-undo flow".
 *
 * Behind an HTTPS proxy (a cloud session) it re-runs itself once with NODE_USE_ENV_PROXY=1: Node's built-in fetch
 * ignores HTTPS_PROXY, so a direct run went to GitHub with the sandbox's placeholder token and got 401 on every PR
 * (2026-11-30), which stalled the fleet pre-checks. Through the proxy the real credential is added.
 * The merge gate (.claude/hooks/owner-merge-gate.mjs) already sets the variable itself, so it never re-runs.
 */

const REPO = 'Laticent/lattice';
/** Logins whose PRs and cards count as the owner's. */
export const OWNER_LOGINS = ['saden1'];

/** A merge without the owner may only touch files under these roots (the safe-to-undo list). */
export const ALLOWED_ROOTS = [/^lib\//, /^tools\//, /^test\//, /^engineering\//, /^design\//, /^followups\.d\//, /^changelog\.d\//, /^\.changeset\/[^/]+\.md$/];

/** ...and never these, even under an allowed root: control plane, gates, export, visual. */
export const NEVER_PATHS = [
  // the merge gate, the card, the checker and the gates the next merge depends on
  /^tools\/(merge-eligible|merge-question)\.mjs$/,
  // the merge brake, the ejection check the gate copies beside this tool, and the retired-word check
  /^tools\/(merge-brake|retired-words)\.mjs$/,
  /^tools\/queue-eject\.js$/,
  // the command center's role card: where its duties on a stop are written
  /^engineering\/roles\//,
  /^test\/unit\/tools\/(merge-brake|retired-words)\.test\.js$/,
  // A fixed never-list, explicit paths (owner, 2026-12-01, design v4 phase 1, event 88a9ec6d): the
  // arming tool and what it imports, which the gate runs from main; the lock tool and relay readers;
  // the usage reader; the merge order; the question tools; the hook runner config.
  /^tools\/arm-batch[^/]*\.mjs$/,
  /^tools\/(pr-overlap-core|gh-pr-reader|ask-once)\.mjs$/,
  /^tools\/merge-order[^/]*\.mjs$/,
  /^tools\/baton\.js$/,
  /^tools\/relay-[^/]+\.js$/,
  /^tools\/cc-query[^/]*\.mjs$/,
  /^lefthook\.yml$/,
  /^test\/unit\/tools\/arm-batch\.test\.js$/,
  /^test\/fixtures\/arm-batch-[^/]+\.json$/,
  /^tools\/card\.js$/,
  /^tools\/check-ownership\.js$/,
  /^tools\/(affected-tests|lint-deck)\.js$/,
  /^tools\/check-commit-msg\.sh$/,
  /^tools\/flaky-test-baseline\.json$/,
  /^lib\/authoring\/lint-core\.js$/,
  /^test\/unit\/tools\/(owner-merge-gate|merge-eligible)(\.fuzz)?\.test\.js$/,
  /^test\/fixtures\/(owner-merge-gate|merge-eligible)-fuzz\.json$/,
  /^engineering\/(workflow|orchestration|house-style|hard-rules|operating-mode|owner-profile)\.md$/,
  /^engineering\/workflow\//, // engineering/workflow.md's topic folder, any file or depth (tools/split-doc-workflow.json)
  /^\.changeset\/README\.md$/,
  // security code (HARD RULE #22)
  /sanitize/i,
  // export and fonts
  /^lib\/(export|cli|fonts)\//,
  // visual surfaces: these wait for the owner's eyes
  /^lib\/(components|base|plugins|finishes|tokens|theme|typography|layout|forms|motion|shared|exemplars|samples)\//,
  /\.css$/,
  /\.(png|jpe?g|webp|gif|svg|pdf|pptx|woff2?|ttf|otf)$/i,
  /(^|\/)package(-lock)?\.json$/,
];

const NEVER_LABELS = /security|release|depend|breaking/i;
/**
 * Workflows that test `main` itself and must not be red: a red base stops every merge without the owner. Each
 * guard's newest completed run, read from its own workflow (a repo-wide run list holds only
 * hours of triage runs). CI is not one (owner's decision, 2026-11-27): ci.yml never runs on
 * `main`, and its merge-queue run goes red when one PR is ejected, while the queue merges only
 * green code, so it reported ejections, never a red `main`.
 */
export const MAIN_GUARDS = {
  'Golden bless (nightly)': 'golden-bless.yml/runs?branch=main',
  'Integration nightly (render-regression tier)': 'integration-nightly.yml/runs?branch=main',
};
const MAX_FILES = 300;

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
export const EJECT_MARGIN_MS = 5 * 60 * 1000;
/** True when `branch` is a merge-queue ref of PR `pr`. No pattern is built from input: a fixed prefix, then a 40-hex base. */
export function isQueueRefOf(pr, branch) {
  const prefix = `gh-readonly-queue/main/pr-${Number(pr)}-`;
  return Number.isInteger(Number(pr)) && typeof branch === 'string' && branch.startsWith(prefix) && /^[0-9a-f]{40}$/.test(branch.slice(prefix.length));
}

/** The first `ci` check on the head, less the margin, as an ISO string; '' when the head has none. */
export function ejectBound(ciChecks) {
  const first = (ciChecks || [])
    .filter((c) => c.name === 'ci' && c.app === 'github-actions' && c.startedAt)
    .map((c) => c.startedAt)
    .sort()[0];
  if (!first) return '';
  const t = Date.parse(first);
  return Number.isFinite(t) ? new Date(t - EJECT_MARGIN_MS).toISOString().replace(/\.\d{3}Z$/, 'Z') : '';
}

/** The reason a PR's current head may not be queued again, or '' when it may. Pure. */
export function ejectedReason(pr, headSha, ciChecks, queueRuns) {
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
 */
export async function queueFacts(sha, token, api = gh) {
  const checks = await api(`commits/${sha}/check-runs?check_name=ci&filter=all&per_page=100`, token);
  if ((checks.total_count ?? 0) > 100) throw new Error(`head ${sha.slice(0, 7)} has more than 100 ci checks`);
  const ciChecks = checks.check_runs.map((c) => ({ name: c.name, app: c.app?.slug, status: c.status, conclusion: c.conclusion, startedAt: c.started_at }));
  const bound = ejectBound(ciChecks);
  if (!bound) return { ciChecks, queueRuns: [] };
  const queueRuns = [];
  const MAX_PAGES = 5;
  for (let page = 1; ; page++) {
    const runs = await api(`actions/workflows/ci.yml/runs?event=merge_group&per_page=100&page=${page}&created=${encodeURIComponent(`>=${bound}`)}`, token);
    queueRuns.push(...runs.workflow_runs.map((r) => ({ id: r.id, headBranch: r.head_branch, conclusion: r.conclusion, createdAt: r.created_at })));
    if (runs.workflow_runs.length < 100) break;
    if (page === MAX_PAGES) throw new Error(`more than ${MAX_PAGES * 100} merge-queue runs since head ${sha.slice(0, 7)} first had a ci check`);
  }
  return { ciChecks, queueRuns };
}

/**
 * Pure: does this changelog record break a deck or a caller? A `changelog.d/` fragment says
 * so with a `**Breaking:**` line; a `.changeset/` file also says so by bumping a package
 * `major` in its front matter (owner's decision D3, 2026-11-27).
 */
export function isBreakingRecord(file, text) {
  const t = String(text).replace(/^\uFEFF/, '');
  if (/\*\*\s*breaking/i.test(t)) return true;
  if (!file.startsWith('.changeset/')) return false;
  // The same opening @changesets/parse accepts: optional leading whitespace, then `---`.
  const front = /^\s*---([\s\S]*?)\r?\n\s*---/.exec(t);
  // Fail closed: a file whose front matter cannot be read, yet says major, is breaking.
  if (!front) return /\bmajor\b/i.test(t);
  return front[1].split(/\r?\n/).some((line) => /:\s*["']?major["']?\s*(#.*)?$/i.test(line.trim()));
}

/**
 * A path written plainly, as git writes one: ASCII letters, digits and `._/+@-` only, no `.` or
 * `..` segment, no empty segment, no leading `/`. Anything else could name a refused file another
 * way (`engineering//workflow.md`, `lib/x/../components/a.css`, a lookalike letter), so it is
 * refused (seeded fuzz, 2026-11-29).
 */
const PLAIN = /^(?!\/)(?!.*\/\/)(?!(?:.*\/)?\.{1,2}(?:\/|$))[A-Za-z0-9._+@/-]+$/;
/** The never-merge list, case-blind: `HERO.CSS` is still CSS. */
const NEVER_ANY_CASE = NEVER_PATHS.map((re) => new RegExp(re.source, 'i'));

/** Pure: the reason a path may not merge without the owner, or '' if it may. */
export function pathReason(file) {
  if (typeof file !== 'string' || !PLAIN.test(file)) return `${JSON.stringify(file)} is not written as one plain repository path`;
  if (!ALLOWED_ROOTS.some((re) => re.test(file))) return `${file} is outside the roots on the safe-to-undo list`;
  if (NEVER_ANY_CASE.some((re) => re.test(file))) return `${file} is control-plane, security, export or visual, which waits for the owner`;
  return '';
}

// ── A small size-limit raise (owner, 2026-12-01: "approve all", event c09dafb9-b84e-4427-bcb0-e80209be3812,
// then option "c", event 47ad5cdd-fd5c-4fe3-93ee-59477f611992) ──────────────────────────────────────────────
//
// A PR that only raises one route's eager-JS ceiling (docs/route-budget.json) by a little may merge like any
// other non-visual PR, when the feature PR it is raised FOR already declares those bytes. The raise lands
// before its feature PR (the feature PR cannot pass the size check until the ceiling is up, as #3693 did for
// #3636), so the declaration is read from the open feature PR, at its current head:
//   - the raise touches only the ledger, its history file and at most one changeset;
//   - it raises exactly one route's eagerJsGz ceiling, by 1 to 512 bytes, and changes nothing else;
//   - its commit messages name exactly one open feature PR: a line `raise-for: #N` (commits are bound to the
//     head the card names; a PR body can change after the card);
//   - that PR's own docs/route-budget.d/ declaration for the route (a file it adds), less what raises already
//     merged for it took, is at least the raise;
//   - no commit on main changed that route's budget in the last 24 hours, and main has not changed it since
//     this branch left main.
// A declaration the raise PR writes itself never counts: a docs/route-budget.d/ file in the raise PR is
// outside the roots above, so it refuses the PR. Anything unreadable refuses it (facts() throws). Main merges
// by squash only, so every ledger change on main is a commit dated when it landed, which the windows read.
// TODO(oracle PR 1): a feature PR named by a merged raise that then closes unmerged is flagged by the oracle
// pass, since nothing here can see a future close.
export const RAISE_LEDGER = 'docs/route-budget.json';
export const RAISE_HISTORY = 'docs/route-budget.history.md';
export const RAISE_MAX_BYTES = 512;
export const RAISE_QUIET_MS = 24 * 60 * 60 * 1000;
const RAISE_CHANGESET = /^\.changeset\/(?!README\.md$)[^/]+\.md$/;
const DECLARATION_FILE = /^docs\/route-budget\.d\/(?!README\.md$)[^/]+\.md$/;

/** True when a PR edits the route-budget ledger or its history: it is then judged as a raise. Pure. */
export const isRaiseShape = (files) => (files || []).some((f) => [f.filename, f.previous].some((p) => p === RAISE_LEDGER || p === RAISE_HISTORY));

/**
 * The bytes per route an explanation file declares (`studio: +5123`), counted only when the file also gives
 * a reason. The same rule as docs/scripts/check-route-budget.mjs `parseDeclarations`, copied because the
 * merge gate runs this file alone; test/unit/tools/merge-eligible.test.js holds the two to the same answers.
 */
export function parseDeclarations(text) {
  const out = {};
  let prose = false;
  for (const raw of String(text).split('\n')) {
    const line = raw.trim();
    const m = line.match(/^[-*]?\s*`?([a-z][a-z0-9-]*):\s*\+(\d+)`?\s*$/);
    if (m) out[m[1]] = (out[m[1]] || 0) + Number(m[2]);
    else if (line && !/^[-*]?\s*`?(?:allowance:\s*[a-z][a-z0-9-]*\s+\+|plan:\s*https?:)/.test(line)) prose = true;
  }
  return prose ? out : {};
}

/**
 * Every leaf of a JSON value, keyed by its path as a JSON array, so a key that holds a dot
 * (`"routes.studio"`) can never stand in for the nested `routes` › `studio` (checker, 2026-12-01). Pure.
 */
function leaves(value, at = [], out = new Map()) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value)) leaves(v, [...at, k], out);
  } else out.set(JSON.stringify(at), JSON.stringify(value));
  return out;
}

/** The leaves that differ between two ledgers, as `[path array, before, after]`. Pure. */
function ledgerDiff(before, after) {
  const a = leaves(before);
  const b = leaves(after);
  return [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k)).map((k) => [JSON.parse(k), a.get(k), b.get(k)]);
}

/** The bytes a ledger change raised one route's eagerJsGz ceiling by (0 when it did not raise it). Pure. */
const ceilingRise = (before, after, route) => Math.max(0, Number(after?.routes?.[route]?.eagerJsGz?.hard) - Number(before?.routes?.[route]?.eagerJsGz?.hard) || 0);

/**
 * The feature PRs a raise names: `raise-for: #N`, alone on a line of a commit message (the commits are
 * bound to the head the card names; a PR body can be edited after the card). HTML comments and code
 * fences are not read. Pure.
 */
export function raiseFor(messages) {
  const found = [];
  for (const m of messages || []) {
    const visible = String(m)
      .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
      .replace(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, '');
    for (const x of visible.matchAll(/^raise-for: #(\d+)[ \t]*$/gm)) found.push(Number(x[1]));
  }
  return [...new Set(found)];
}

/**
 * Every reason a raise-shaped PR may not merge as a small raise; [] means it may. Pure.
 * @param {object} r `files` and `commitMessages` (this PR's), `baseLedger` (at the merge base),
 *   `headLedger`, `mainLedger`, `feature` (the named PR: `{ number, state, merged, headRepo,
 *   declarations: [{ filename, status, text }] }`), `recent` (commits on main that touched the ledger
 *   since the earlier of the feature PR's creation and 24 hours ago: `[{ sha, date, before, after,
 *   raiseFor }]`, `raiseFor` being what that commit's own PR raised for), `now`.
 */
export function raiseReasons(r, pr) {
  const out = [];
  const files = r.files || [];
  const odd = files.filter((f) => f.previous || ![RAISE_LEDGER, RAISE_HISTORY].includes(f.filename) && !RAISE_CHANGESET.test(f.filename));
  for (const f of odd) out.push(`a size-limit raise touches only ${RAISE_LEDGER}, ${RAISE_HISTORY} and one changeset, not ${f.filename}${f.previous ? ` (renamed from ${f.previous})` : ''}`);
  for (const need of [RAISE_LEDGER, RAISE_HISTORY]) if (!files.some((f) => f.filename === need && f.status === 'modified')) out.push(`a size-limit raise edits ${need}`);
  if (files.filter((f) => RAISE_CHANGESET.test(f.filename)).length > 1) out.push('a size-limit raise carries at most one changeset');
  if (out.length) return out;

  const diff = ledgerDiff(r.baseLedger, r.headLedger);
  const [keys] = diff[0] || [[]];
  const one = diff.length === 1 && keys.length === 4 && keys[0] === 'routes' && /^[a-z][a-z0-9-]*$/.test(keys[1]) && keys[2] === 'eagerJsGz' && keys[3] === 'hard';
  if (!one) return [`a size-limit raise changes one route's eagerJsGz ceiling and nothing else; this one changes ${diff.map(([k]) => k.join('.')).join(', ') || 'nothing'}`];
  const route = keys[1];
  const raise = Number(diff[0][2]) - Number(diff[0][1]);
  if (!Number.isInteger(raise) || raise < 1 || raise > RAISE_MAX_BYTES) out.push(`the ${route} ceiling moves by ${diff[0][1]} -> ${diff[0][2]}; a small raise is 1 to ${RAISE_MAX_BYTES} bytes up`);
  if (JSON.stringify(r.mainLedger?.routes?.[route]) !== JSON.stringify(r.baseLedger?.routes?.[route])) {
    out.push(`main changed the ${route} budget after this branch left it; merge main and measure again`);
  }
  const since = Date.parse(r.now) - RAISE_QUIET_MS;
  for (const c of r.recent || []) {
    if (Date.parse(c.date) >= since && JSON.stringify(c.before?.routes?.[route]) !== JSON.stringify(c.after?.routes?.[route])) {
      out.push(`${c.sha.slice(0, 7)} changed the ${route} budget on main at ${c.date}, less than 24 hours ago; one raise per route a day`);
    }
  }
  const named = raiseFor(r.commitMessages);
  if (named.length !== 1) return [...out, `a size-limit raise names exactly one feature PR in its commit messages, as a line \`raise-for: #N\`; this one names ${named.length ? named.map((n) => `#${n}`).join(', ') : 'none'}`];
  const f = r.feature;
  if (!f || f.number !== named[0]) return [...out, `the feature PR #${named[0]} could not be read`];
  if (f.number === pr) return [...out, 'a raise cannot name itself as its feature PR'];
  if (f.merged || f.state !== 'open') out.push(`the feature PR #${f.number} is ${f.merged ? 'merged' : f.state}; a raise is for an open PR`);
  if (f.headRepo !== REPO) out.push(`the feature PR #${f.number} comes from ${f.headRepo || 'an unknown repository'}, not ${REPO}`);
  // Only a file the feature PR adds (or renames to a new name) is its own declaration: one it edits is
  // already on main and was spent there (the docs build credits only added files; checker, 2026-12-01).
  const own = (f.declarations || []).filter((d) => d.status === 'added' || d.status === 'renamed');
  const declared = own.reduce((n, d) => n + (parseDeclarations(d.text)[route] || 0), 0);
  // A declaration backs its bytes once: raises already merged for this feature PR spend it (checker, 2026-12-01).
  const spent = (r.recent || []).filter((c) => (c.raiseFor || []).length === 1 && c.raiseFor[0] === f.number).reduce((n, c) => n + ceilingRise(c.before, c.after, route), 0);
  if (declared - spent < raise) {
    out.push(`the feature PR #${f.number} declares ${declared} bytes for ${route} in its own docs/route-budget.d/ file${spent ? `, ${spent} of them already raised on main for it,` : ','} less than the ${raise}-byte raise`);
  }
  return out;
}

/** Pure: the value lines under a card heading such as `confidence` or `graded by`. */
export function cardField(body, name) {
  const lines = body.split('\n');
  const i = lines.findIndex((l) => l.trim().toLowerCase() === name);
  if (i < 0) return '';
  const out = [];
  for (const l of lines.slice(i + 1)) {
    if (!/^\s{4,}\S/.test(l)) break;
    out.push(l.trim());
  }
  return out.join(' ');
}

/**
 * Pure core: every reason the PR may not merge without the owner; [] means it may.
 * @param {object} f facts read from GitHub
 */
/**
 * Why a card's ceiling block does not let a HIGH card through, or '' when it does. The block is the
 * card's `ceiling why`, `ceiling takes` and `ceiling who` fields (tools/agent-card.js). `who` must be
 * exactly `owner` or `device: <name>`, in plain ASCII, so a lookalike letter, a session, a checker or
 * anything a session could do itself is refused, and that PR is raised instead. PURE.
 */
export function ceilingReason(body) {
  // The block is read only when each label appears once, in order: a pair quoted inside another
  // field makes it ambiguous, and an ambiguous ceiling is no ceiling (checker, 2026-11-30).
  const lines = body.split('\n').map((l) => l.trim().toLowerCase());
  const at = ['ceiling why', 'ceiling takes', 'ceiling who'].map((name) => lines.flatMap((l, i) => (l === name ? [i] : [])));
  if (at.some((hits) => hits.length > 1) || (at.every((hits) => hits.length === 1) && !(at[0][0] < at[1][0] && at[1][0] < at[2][0]))) {
    return 'its HIGH card has more than one ceiling block, or one out of order';
  }
  const who = cardField(body, 'ceiling who');
  if (!cardField(body, 'ceiling why') || !cardField(body, 'ceiling takes') || !who) return 'its HIGH card has no ceiling block (why, takes, who)';
  if (who !== 'owner' && !DEVICE.test(who)) {
    return `its HIGH card's ceiling names "${who}", which a session could raise; only "owner" or "device: <a real device>" (such as "device: iPhone 15") lets a HIGH merge`;
  }
  return '';
}

/**
 * A real device, by class, with an optional model of numbers and model words. An allowlist, so
 * emulation, a headless browser, a sandbox or a session never reads as a device (rule #23).
 */
const DEVICE = /^device: (?:iPhone|iPad|Android phone|Android tablet|Apple TV|projector)(?: (?:\d{1,4}|Pro|Max|Plus|mini|Air|Ultra|SE|Pixel|Galaxy)){0,3}$/;

export function reasons(f, { allowHigh = false } = {}) {
  const out = [];
  const { pr } = f;
  const short = (f.headSha || '').slice(0, 7);
  if (!f.session || !/^session_[A-Za-z0-9]+$/.test(f.session)) out.push('the merging session id is missing, so its own PRs cannot be told apart');
  if (f.state !== 'open') out.push(`#${pr} is ${f.state}`);
  if (f.draft) out.push(`#${pr} is a draft`);
  if (!['clean', 'behind'].includes(f.mergeableState)) out.push(`GitHub reports #${pr} ${f.mergeableState || 'unknown'}, not clean`);
  if (!OWNER_LOGINS.includes(f.author)) out.push(`#${pr} was opened by ${f.author || 'unknown'}, not the owner's account`);
  if (f.headRepo !== REPO) out.push(`#${pr} comes from ${f.headRepo || 'an unknown repository'}, not ${REPO}`);
  if (/\brelease\b/i.test(f.headRef || '') || /\brelease\b/i.test(f.title || '')) out.push(`#${pr} is a release`);
  for (const l of f.labels || []) if (NEVER_LABELS.test(l)) out.push(`#${pr} is labeled ${l}`);
  if (f.session && (f.commitMessages || []).some((m) => m.includes(`/${f.session}`))) {
    out.push(`#${pr} has commits from the merging session (no self-approval)`);
  }
  // A head can carry several `ci` runs (a skipped draft run, a re-run): the newest one decides.
  const ci = (f.checks || [])
    .filter((c) => c.name === 'ci' && c.app === 'github-actions')
    .sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')))[0];
  if (!ci) out.push(`no \`ci\` check from GitHub Actions on head ${short}`);
  else if (ci.conclusion !== 'success') out.push(`\`ci\` on head ${short} is ${ci.conclusion || ci.status}`);
  for (const red of f.redOnMain || []) out.push(`the latest ${red} run on main is red, so nothing merges without the owner`);
  const ejected = ejectedReason(pr, f.headSha, f.checks, f.queueRuns);
  if (ejected) out.push(ejected);
  if (!Number.isInteger(f.changedFiles) || (f.files || []).length !== f.changedFiles) {
    out.push(`#${pr}'s file list could not be read in full`);
  }
  if ((f.commitMessages || []).length >= 250) out.push(`#${pr} has 250 or more commits, more than GitHub lists, so they could not all be read`);
  if (f.changedFiles > MAX_FILES) out.push(`#${pr} changes ${f.changedFiles} files, over the limit of ${MAX_FILES}`);
  // A size-limit raise is judged by its own rules (raiseReasons); its two docs/ files are the only paths
  // outside the roots it may touch, and every other path still answers to pathReason.
  const raise = isRaiseShape(f.files);
  for (const file of f.files || []) {
    for (const p of [file.filename, file.previous].filter(Boolean)) {
      if (raise && (p === RAISE_LEDGER || p === RAISE_HISTORY)) continue;
      const why = pathReason(p);
      if (why) out.push(why);
    }
  }
  if (raise) {
    if (!f.raise) out.push(`#${pr} edits the route budget, but its raise facts were not read`);
    else out.push(...raiseReasons({ ...f.raise, files: f.files, commitMessages: f.commitMessages }, pr));
  }
  for (const frag of f.breakingFragments || []) out.push(`#${pr} carries a breaking-change changelog record (${frag})`);
  const cards = (f.comments || []).filter((c) => new RegExp(`🚦 Pre-merge — #${pr}\\b`).test(c.body || ''));
  const card = cards[cards.length - 1];
  if (!card) out.push(`#${pr} has no 🚦 pre-merge card`);
  else {
    if (!OWNER_LOGINS.includes(card.author)) out.push(`#${pr}'s newest card was posted by ${card.author}, not the owner's account`);
    if (card.updatedAt !== card.createdAt) out.push(`#${pr}'s newest card was edited after it was posted`);
    const level = cardField(card.body, 'confidence');
    if (!/^VERY HIGH\b/.test(level)) {
      const ceiling = allowHigh && /^HIGH\b/.test(level) ? ceilingReason(card.body) : null;
      if (ceiling === null) out.push(`#${pr}'s newest card is not VERY HIGH`);
      else if (ceiling) out.push(`#${pr}: ${ceiling}`);
    }
    if (!/^MERGE\b/.test(cardField(card.body, 'pick'))) out.push(`#${pr}'s newest card does not pick MERGE`);
    if (!/^checker\b/i.test(cardField(card.body, 'graded by'))) out.push(`#${pr}'s newest card was not graded by a checker`);
    if (!short || !card.body.includes(short)) out.push(`#${pr}'s newest card does not name its head ${short}, so it may have graded other code`);
  }
  return [...new Set(out)];
}

// The re-run that sends fetch through the proxy, or null when none is needed: no proxy is set (CI, a laptop), or this is
// already the re-run. Pure, so the test pins it. Node 22.21+ reads NODE_USE_ENV_PROXY; an older Node ignores it and
// behaves as before. --disable-warning keeps undici's "experimental" notice out of the gate's output.
export function proxyRerun(env, execArgv, argv) {
  if (!(env.HTTPS_PROXY || env.https_proxy) || env.NODE_USE_ENV_PROXY) return null;
  return {
    args: [...execArgv, '--disable-warning=UNDICI-EHPA', ...argv.slice(1)],
    env: { ...env, NODE_USE_ENV_PROXY: '1' },
  };
}

export async function gh(path, token, accept = 'application/vnd.github+json') {
  const r = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: accept, 'User-Agent': 'lattice-merge-eligible' },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`GitHub ${path}: ${r.status}`);
  return accept.endsWith('raw') ? r.text() : r.json();
}

async function pages(path, token, max = 10) {
  const all = [];
  for (let page = 1; page <= max; page++) {
    const batch = await gh(`${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`, token);
    all.push(...batch);
    if (batch.length < 100) return all;
  }
  throw new Error(`${path} has more than ${max * 100} items`);
}

/**
 * The guard workflows whose newest completed run on main failed, or that have no run to
 * read (fail closed).
 */
async function redOnMain(token) {
  const red = [];
  for (const [name, query] of Object.entries(MAIN_GUARDS)) {
    const last = (await gh(`actions/workflows/${query}&status=completed&per_page=1`, token)).workflow_runs[0];
    if (!last) red.push(`${name} (no completed run found)`);
    else if (last.conclusion !== 'success' && last.conclusion !== 'skipped') red.push(name);
  }
  return red;
}

/** A file's text at a ref, through the contents API. */
const rawAt = (file, ref, token) => gh(`contents/${file.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`, token, 'application/vnd.github.raw');

/**
 * The facts raiseReasons needs, read from GitHub: the ledger at the merge base, the head and main; the
 * feature PR the body names, with its docs/route-budget.d/ files at its head; and every commit on main that
 * touched the ledger in the last 24 hours, with the ledger before and after it. Throws on anything it
 * cannot read, so the caller fails closed.
 */
export async function raiseFacts(p, token, commitMessages) {
  const now = new Date().toISOString();
  const cmp = await gh(`compare/main...${p.head.sha}`, token);
  const base = cmp.merge_base_commit?.sha;
  if (!/^[0-9a-f]{40}$/.test(base || '')) throw new Error('the merge base could not be read');
  const [baseLedger, headLedger, mainLedger] = (await Promise.all([base, p.head.sha, 'main'].map((ref) => rawAt(RAISE_LEDGER, ref, token)))).map((s) => JSON.parse(s));
  const featureNumbers = raiseFor(commitMessages);
  let feature = null;
  if (featureNumbers.length === 1 && featureNumbers[0] !== p.number) {
    const fp = await gh(`pulls/${featureNumbers[0]}`, token);
    const ffiles = await pages(`pulls/${fp.number}/files`, token, 3);
    const decls = ffiles.filter((x) => DECLARATION_FILE.test(x.filename) && x.status !== 'removed');
    const declarations = await Promise.all(decls.map(async (x) => ({ filename: x.filename, status: x.status, text: await rawAt(x.filename, fp.head.sha, token) })));
    feature = { number: fp.number, state: fp.state, merged: Boolean(fp.merged), headRepo: fp.head.repo?.full_name, createdAt: fp.created_at, declarations };
  }
  // Back to the earlier of a day ago and the feature PR's creation: a raise merged for it since then spent its bytes.
  const dayAgo = Date.parse(now) - RAISE_QUIET_MS;
  const since = new Date(Math.min(dayAgo, Date.parse(feature?.createdAt) || dayAgo)).toISOString();
  const commits = await gh(`commits?sha=main&path=${encodeURIComponent(RAISE_LEDGER)}&since=${encodeURIComponent(since)}&per_page=100`, token);
  if (commits.length >= 100) throw new Error(`100 or more ledger commits on main since ${since}`);
  const recent = await Promise.all(
    commits.map(async (c) => {
      const parent = c.parents?.[0]?.sha;
      if (!parent) throw new Error(`ledger commit ${c.sha.slice(0, 7)} has no parent to compare with`);
      const [before, after] = (await Promise.all([parent, c.sha].map((ref) => rawAt(RAISE_LEDGER, ref, token)))).map((s) => JSON.parse(s));
      // What that commit's own PR raised for, read from its commits as this PR's are (a squash keeps them in its message).
      const raiseForThen = raiseFor([c.commit.message]);
      return { sha: c.sha, date: c.commit.committer.date, before, after, raiseFor: raiseForThen };
    }),
  );
  return { baseLedger, headLedger, mainLedger, feature, recent, now };
}

/** Read every fact `reasons` needs from GitHub. */
export async function facts(pr, session, token) {
  const p = await gh(`pulls/${pr}`, token);
  const sha = p.head.sha;
  if (p.changed_files > MAX_FILES) {
    return { pr, session, state: p.state, changedFiles: p.changed_files, files: [], headSha: sha };
  }
  const [files, comments, queue, commits, red] = await Promise.all([
    pages(`pulls/${pr}/files`, token, 3),
    pages(`issues/${pr}/comments`, token),
    queueFacts(sha, token),
    pages(`pulls/${pr}/commits`, token, 3),
    redOnMain(token),
  ]);
  const raise = isRaiseShape(files.map((x) => ({ filename: x.filename, previous: x.previous_filename })))
    ? await raiseFacts(p, token, commits.map((c) => c.commit?.message || ''))
    : null;
  const breakingFragments = [];
  const records = files.filter((x) => /^(changelog\.d\/.+|\.changeset\/[^/]+)\.md$/.test(x.filename) && x.status !== 'removed');
  for (const f of records) {
    const text = await gh(`contents/${f.filename.split('/').map(encodeURIComponent).join('/')}?ref=${sha}`, token, 'application/vnd.github.raw');
    if (isBreakingRecord(f.filename, text)) breakingFragments.push(f.filename);
  }
  return {
    pr,
    session,
    state: p.merged ? 'merged' : p.state,
    draft: p.draft,
    mergeableState: p.mergeable_state,
    author: p.user?.login,
    headRepo: p.head.repo?.full_name,
    headRef: p.head.ref,
    headSha: sha,
    title: p.title,
    labels: (p.labels || []).map((l) => l.name),
    changedFiles: p.changed_files,
    files: files.map((f) => ({ filename: f.filename, previous: f.previous_filename, status: f.status })),
    raise,
    breakingFragments,
    commitMessages: commits.map((c) => c.commit?.message || ''),
    checks: queue.ciChecks,
    queueRuns: queue.queueRuns,
    redOnMain: red,
    comments: comments.map((c) => ({ body: c.body || '', author: c.user?.login, createdAt: c.created_at, updatedAt: c.updated_at })),
  };
}

async function main() {
  const rerun = proxyRerun(process.env, process.execArgv, process.argv);
  if (rerun) {
    const { spawnSync } = await import('node:child_process');
    const r = spawnSync(process.execPath, rerun.args, { env: rerun.env, stdio: 'inherit' });
    process.exit(r.status ?? 3);
  }
  const args = process.argv.slice(2);
  const pr = Number(args[0]);
  const si = args.indexOf('--session');
  const session = si >= 0 ? args[si + 1] || '' : '';
  const json = args.includes('--json');
  const allowHigh = args.includes('--allow-high');
  const say = (out, code) => {
    if (json) console.log(JSON.stringify(out));
    process.exit(code);
  };
  if (!Number.isInteger(pr) || pr < 1) {
    console.error('usage: node tools/merge-eligible.mjs <pr> --session <session_…> [--allow-high] [--json]');
    process.exit(2);
  }
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    console.error('merge-eligible: GITHUB_TOKEN is not set, so GitHub cannot be read');
    say({ pr, eligible: false, reasons: ['GITHUB_TOKEN is not set'] }, 3);
  }
  let f;
  try {
    f = await facts(pr, session, token);
  } catch (err) {
    console.error(`merge-eligible: ${err.message}`);
    say({ pr, eligible: false, reasons: [`GitHub could not be read: ${err.message}`] }, 3);
  }
  const why = reasons(f, { allowHigh });
  if (json) say({ pr, head: f.headSha, eligible: why.length === 0, reasons: why }, why.length ? 1 : 0);
  for (const r of why) console.log(`no: ${r}`);
  if (!why.length) console.log(`yes: #${pr} at ${f.headSha.slice(0, 7)} may merge without the owner's word`);
  process.exit(why.length ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) main();

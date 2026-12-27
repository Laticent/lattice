/**
 * The proof plan: the block a PR body carries, written before the code, that names each claim, the
 * surface that must prove it and the highest level the session can reach alone
 * (engineering/workflow/pre-merge-card.md §Proof plan first). `npm run card` reads it from the PR body
 * and holds the 🚦 card's `plan:` rows to it.
 *
 * The block is a `## Proof plan` heading, then a markdown table `| # | Claim | Surface | Ceiling |`, then
 * a line `Plan reviewed by: checker …`. Everything here is pure except `readPrBody`, which reads the PR
 * from GitHub with one `gh api` call; its `exec` is injectable so tests run without a network.
 */

const { spawnSync } = require('node:child_process');
const { describeExit } = require('./spawn-exit');
// One forward scan; an unclosed `<!--` hides the rest, as GitHub renders a PR body.
const { withoutComments } = require('../../lib/export/marp-bundle-html');

/**
 * PRs opened before this rule carry no plan: their cards get a warning, not a refusal. Every PR opened
 * from this day on writes the plan before the code.
 */
const PLAN_REQUIRED_FROM = '2026-12-19T00:00:00Z';

/**
 * PRs opened from this day on owe an interaction claim per pair of kinds when their diff spans several
 * (pre-merge-card.md §Verification profiles); a PR opened earlier gets a warning instead.
 */
const INTERACTION_REQUIRED_FROM = '2026-12-20T00:00:00Z';

/** The surfaces a claim can name. A session reaches the first six; the rest need someone else. */
const SESSION_SURFACES = ['unit', 'browser', 'live', 'review', 'macos', 'windows'];
const DEVICE_SURFACES = ['iphone', 'ipad', 'android phone', 'android tablet'];
const OTHER_SURFACES = ['post-merge', 'person'];
const SURFACES = [...SESSION_SURFACES, ...DEVICE_SURFACES, ...OTHER_SURFACES];
const LEVELS = ['very high', 'high', 'medium', 'low'];

/**
 * Whether the plan foresaw a card stopping at `level`: some claim needs a surface the session cannot
 * reach, or names a ceiling at or below it. Below VERY HIGH, a card with no raise round needs this.
 */
function planExpects(plan, level) {
  const rank = (l) => LEVELS.length - LEVELS.indexOf(l);
  return plan.claims.some((c) => c.surfaces.some((s) => !SESSION_SURFACES.includes(s)) || (LEVELS.includes(c.ceiling) && rank(c.ceiling) <= rank(level)));
}

/** Whether a surface needs the owner's steps on the card: a real device, a person, or after merge. */
const needsSteps = (surface) => !SESSION_SURFACES.includes(surface);

/**
 * The cells of one markdown table row, trimmed; null when the line is not a row. A pipe splits cells
 * only when it is unescaped and outside backticks, as GitHub renders it: `| a \\| b |` and
 * `` | `a|b` | `` are one cell each.
 */
function cells(line) {
  const t = line.trim();
  if (!t.startsWith('|')) return null;
  const out = [];
  let cell = '';
  let code = false;
  for (let i = 1; i < t.length; i++) {
    const ch = t[i];
    if (ch === '\\' && t[i + 1] === '|') {
      cell += '|';
      i++;
    } else if (ch === '`') {
      code = !code;
      cell += ch;
    } else if (ch === '|' && !code) {
      out.push(cell.trim());
      cell = '';
    } else cell += ch;
  }
  if (cell.trim()) out.push(cell.trim());
  return out;
}

/** The body as GitHub shows it: HTML comments and fenced code blocks hold no plan. */
function visibleLines(body) {
  const lines = withoutComments(String(body || '')).split(/\r?\n/);
  let fence = null;
  return lines.filter((l) => {
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
    if (m && (!fence || m[1][0] === fence[0])) {
      fence = fence ? null : m[1];
      return false;
    }
    return !fence;
  });
}

/** One claim row's { n, claim, surfaces, ceiling }, with its problems pushed onto `errors`; null for a non-row. */
function claimRow(c, errors) {
  if (!c || c.length < 4 || !/^\d+$/.test(c[0])) return null;
  const n = Number(c[0]);
  const surfaces = c[2]
    .toLowerCase()
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const ceiling = c[3].toLowerCase().replace(/[*_]/g, '').replace(/\s+/g, ' ').trim();
  for (const s of surfaces) {
    if (!SURFACES.includes(s)) errors.push(`proof plan, claim ${n}: surface "${s}" is not one of: ${SURFACES.join(', ')}`);
  }
  if (!surfaces.length) errors.push(`proof plan, claim ${n}: name the surface that must prove it`);
  if (!LEVELS.includes(ceiling)) errors.push(`proof plan, claim ${n}: ceiling "${c[3]}" is not one of: ${LEVELS.join(', ')}`);
  return { n, claim: c[1], surfaces, ceiling };
}

/**
 * The plan in a PR body: { claims: [{ n, claim, surfaces, ceiling }], reviewedBy, errors }, or null when
 * the body has no `## Proof plan` heading. A claim may name more than one surface, comma-separated.
 */
function parsePlan(body) {
  const lines = visibleLines(body);
  const start = lines.findIndex((l) => /^#{2,3}\s+proof plan\b/i.test(l.trim()));
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && /^#{1,3}\s/.test(l.trim()));
  const block = lines.slice(start + 1, end < 0 ? undefined : end);
  const errors = [];
  const claims = [];
  for (const line of block) {
    const claim = claimRow(cells(line), errors);
    if (!claim) continue;
    if (claims.some((x) => x.n === claim.n)) errors.push(`proof plan: claim ${claim.n} appears twice`);
    claims.push(claim);
  }
  if (!claims.length) errors.push('proof plan: the table has no claim rows (| # | Claim | Surface | Ceiling |)');
  const reviewed = block.map((l) => /^\s*plan reviewed by:\s*(.*)$/i.exec(l)).find(Boolean);
  const reviewedBy = reviewed ? reviewed[1].trim() : '';
  if (!/^checker\b/i.test(reviewedBy)) {
    errors.push('proof plan: add "Plan reviewed by: checker …", the line that says a checker read the plan before the code');
  }
  return { claims, reviewedBy, errors };
}

/**
 * Every problem between a 🚦 card's `plan:` rows and the PR body's plan. `rows` is the card's list of
 * { claim, proof?, steps? }. Pure.
 */
function planErrors(plan, rows) {
  if (!plan) {
    return ['the PR body has no "## Proof plan": write it before the code (engineering/workflow/pre-merge-card.md §Proof plan first)'];
  }
  const errors = [...plan.errors];
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) errors.push('plan: list each proof plan claim with its proof (or, for a device, person or post-merge claim, the owner\'s steps)');
  for (const r of list) {
    const c = plan.claims.find((x) => x.n === r.claim);
    if (!c) {
      errors.push(`plan: claim ${r.claim} is not in the PR body's proof plan; add it there as a new row (a surprise the plan missed)`);
      continue;
    }
    const offSession = c.surfaces.filter(needsSteps);
    if (offSession.length && !r.proof) {
      if (!r.steps) errors.push(`plan: claim ${c.n} needs ${offSession.join(', ')}, so give the owner's steps (open, tap, see, how to reply) or the proof they already gave`);
      else if (!/\breply\b/i.test(r.steps)) errors.push(`plan: claim ${c.n}'s steps must say how to reply, e.g. reply "ok ${c.n}" or "bad ${c.n}: what you saw"`);
    } else if (!r.proof) {
      errors.push(`plan: claim ${c.n} is on ${c.surfaces.join(', ')}, which the session reaches; give its proof, not steps`);
    }
  }
  for (const c of plan.claims) {
    if (!list.some((r) => r.claim === c.n)) errors.push(`plan: the card skips proof plan claim ${c.n} ("${c.claim.slice(0, 40)}"); give its proof or the owner's steps`);
  }
  return errors;
}

const ghExec = (args) => spawnSync('gh', args, { encoding: 'utf8', timeout: 20_000 });

/**
 * PR #n's body and when it was opened, from GitHub: { body, createdAt } or { error }. `repo` is
 * "https://github.com/Owner/repo" or "Owner/repo".
 */
function readPrBody(repo, n, exec = ghExec) {
  const slug = String(repo).replace(/^https:\/\/github\.com\//, '');
  const r = exec(['api', `repos/${slug}/pulls/${n}`, '--jq', '{body: (.body // ""), createdAt: .created_at}']);
  if (r.status !== 0 || !r.stdout) return { error: r.error?.code || String(r.stderr || '').trim().split('\n')[0] || `gh ${describeExit(r)}` };
  try {
    return JSON.parse(r.stdout);
  } catch {
    return { error: 'gh returned something that is not JSON' };
  }
}

/** Whether a PR opened at `createdAt` must carry a proof plan. */
const planRequired = (createdAt) => !createdAt || String(createdAt) >= PLAN_REQUIRED_FROM;

/** Whether a PR opened at `createdAt` must carry its interaction claims. */
const interactionRequired = (createdAt) => !createdAt || String(createdAt) >= INTERACTION_REQUIRED_FROM;

/**
 * One error naming every pair of kinds (tools/work-kinds.js) the plan has no interaction claim for: a
 * claim that starts `Interaction: A × B:`, in either order. One kind owes none. Pure.
 */
function interactionErrors(plan, kinds = []) {
  if (!plan || kinds.length < 2) return [];
  // The pair is the claim's head, `Interaction: A × B: what`, matched whole: a kind's name inside the prose
  // (`ci` in "spacing") does not count, nor does a head with nothing after it or evidence's `<…>` placeholder
  // left unedited. Emphasis is ignored, and `x` stands for `×`.
  const said = new Set(
    plan.claims
      .map((c) => /^\s*interaction:\s*([^:×]+?)\s+(?:×|x)\s+([^:×]+?)\s*:\s*(.*)$/i.exec(c.claim.replace(/[*_]/g, '')))
      .filter((m) => m?.[3].trim() && !/<[^>]*>/.test(m[3]))
      .flatMap(([, a, b]) => [`${a.toLowerCase()}|${b.toLowerCase()}`, `${b.toLowerCase()}|${a.toLowerCase()}`]),
  );
  const missing = [];
  for (let i = 0; i < kinds.length; i++) {
    for (let j = i + 1; j < kinds.length; j++) {
      if (!said.has(`${kinds[i]}|${kinds[j]}`)) missing.push(`${kinds[i]} × ${kinds[j]}`);
    }
  }
  if (!missing.length) return [];
  return [
    `proof plan: this diff spans ${kinds.join(', ')}, so each pair needs a claim "Interaction: A × B: …" saying what one does where the other uses it (a "<…>" placeholder left as printed does not count); missing: ${missing.join('; ')} (npm run evidence pre-fills them; pre-merge-card.md §Verification profiles)`,
  ];
}

module.exports = { cells, INTERACTION_REQUIRED_FROM, interactionErrors, interactionRequired, readPrBody, planRequired, planExpects, PLAN_REQUIRED_FROM, parsePlan, planErrors, needsSteps, SURFACES, SESSION_SURFACES, DEVICE_SURFACES };

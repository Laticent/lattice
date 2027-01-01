#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
/**
 * Arm the Dependabot PRs the owner's dependency policy lets merge on their own (owner, 2026-12-14,
 * via the command center: "Security+patch auto", "Scheduled workflow").
 *
 * Who merges what (engineering/workflow/automation.md § Dependency updates):
 *   - the `security` group, and an ungrouped security update, when the step is a patch or a minor;
 *   - the `patch` group;
 *   - the `minor` group, only once the deps desk has read its release notes and added `deps:reviewed`;
 *   - never the `reviewed` group, never a major, and never a PR that moves a package the `reviewed`
 *     group names (export bytes and the sanitizer stop for the owner), even as a security fix.
 *
 * It reads each PR's head commit, whose `updated-dependencies` block Dependabot writes: every
 * dependency's name, its `update-type` (version updates only) and its `dependency-group`. A security
 * update carries no `update-type`, so its step comes from the PR title ("from A to B").
 *
 * It arms only a head whose check runs have all finished without a failure, and only that head
 * (`--match-head-commit`). The merge queue still runs the full `ci` on top of `main`.
 *
 * It arms a head at most once, and leaves a marker comment saying so. A head it armed that has
 * auto-merge off again was stopped (the owner's `stop` or `hold`, through tools/stop-merges.mjs) or
 * taken into the queue, which clears the flag: either way it is not re-armed, and a person decides.
 * `disarm-on-push.yml` turns auto-merge off when Dependabot pushes a new head; that head is new, so
 * the next run judges it afresh. A `deps:reviewed` label counts only when it was added after the head
 * was committed: a new head carries minors the desk has not read.
 *
 * Runs from `.github/workflows/dependabot-arm.yml` on a schedule, with AUTOMATION_PAT: a scheduled run
 * can read that secret, and the merge queue takes a PR armed with it. A Dependabot-triggered run can
 * read neither (why the retired dependabot-auto-merge.yml never landed a PR).
 *
 * Usage: node tools/dependabot-arm.mjs [--dry-run]   (needs `gh` and GH_TOKEN; GITHUB_REPOSITORY or --repo o/r)
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const REVIEWED_LABEL = 'deps:reviewed';

/** Package names (or `*` globs) in every `reviewed` group of a dependabot.yml text. */
export function reviewedPatterns(configText) {
  const cfg = YAML.parse(configText);
  const out = new Set();
  for (const u of cfg.updates ?? []) for (const p of u.groups?.reviewed?.patterns ?? []) out.add(p);
  return [...out];
}

function matches(name, pattern) {
  if (!pattern.includes('*')) return name === pattern;
  const re = new RegExp(`^${pattern.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\/]/g, '\\$&')).join('.*')}$`);
  return re.test(name);
}

/** The `updated-dependencies` entries of a Dependabot commit message. */
export function parseUpdates(message) {
  const m = /^updated-dependencies:\n([\s\S]*?)^\.\.\.$/m.exec(message);
  if (!m) return [];
  const list = YAML.parse(m[1]);
  if (!Array.isArray(list)) return [];
  return list.map((d) => ({
    name: String(d['dependency-name']),
    updateType: d['update-type'] ?? null,
    group: d['dependency-group'] ?? null,
  }));
}

/** 'major' | 'minor' | 'patch' | null for a "from A to B" title. In 0.x a minor step is a major one. */
export function titleStep(title) {
  const m = /\bfrom v?(\d+)\.(\d+)\.(\d+)\S* to v?(\d+)\.(\d+)\.(\d+)/.exec(title);
  if (!m) return null;
  const [a1, a2, , b1, b2] = m.slice(1).map(Number);
  if (a1 !== b1) return 'major';
  if (a1 === 0 && a2 !== b2) return 'major';
  return a2 !== b2 ? 'minor' : 'patch';
}

/** Why one dependency keeps its PR from merging on green, or null when it may. */
function depHold(d, labels) {
  if (d.updateType === 'version-update:semver-major') return `${d.name} is a major`;
  if (d.group === 'reviewed') return `${d.name} is in the reviewed group`;
  if (d.group === 'minor' && !labels.includes(REVIEWED_LABEL)) {
    return `minor group without ${REVIEWED_LABEL}: the deps desk has not read its release notes`;
  }
  const known = d.group === 'security' || d.group === 'patch' || d.group === 'minor';
  // Ungrouped and typeless is a security update: version updates of patches and minors are all grouped.
  if (!known && !isUngroupedSecurity(d)) {
    return `${d.name}: group ${d.group ?? 'none'}, ${d.updateType ?? 'no update type'} is not a merge-on-green kind`;
  }
  return null;
}

const isUngroupedSecurity = (d) => d.group === null && d.updateType === null;

/**
 * A security update names no update type: take the step from the title. A single-package title has one;
 * a group title ("bump the security group …") has none, and the security group only takes what Dependabot
 * calls patch and minor. Dependabot calls 0.26 → 0.27 a minor, so a grouped 0.x step can arm where a
 * single-package title showing it would be held: the owner's word was "security fixes (patch/minor)".
 */
function securityStepHold(deps, title) {
  if (!deps.some((d) => d.group === 'security' || isUngroupedSecurity(d))) return null;
  const step = titleStep(title);
  if (step === 'major') return 'a security fix that needs a major waits for the owner';
  if (step === null && !deps.every((d) => d.group === 'security')) return 'an ungrouped update whose step the title does not show';
  return null;
}

/**
 * Whether the policy lets one Dependabot PR merge on its own.
 * @param {{ message: string, title: string, labels: string[], reviewed: string[] }} pr
 * @returns {{ arm: boolean, reason: string }}
 */
export function classify({ message, title, labels, reviewed }) {
  const deps = parseUpdates(message);
  if (deps.length === 0) return { arm: false, reason: 'no updated-dependencies block in the head commit' };
  const held = deps.find((d) => reviewed.some((p) => matches(d.name, p)));
  if (held) return { arm: false, reason: `${held.name} is in the reviewed group: export bytes or the sanitizer wait for the owner` };
  for (const d of deps) {
    const why = depHold(d, labels);
    if (why) return { arm: false, reason: why };
  }
  const why = securityStepHold(deps, title);
  if (why) return { arm: false, reason: why };
  return { arm: true, reason: deps.map((d) => `${d.name} (${d.group ?? 'security'})`).join(', ') };
}

export const MARKER = (sha) => `<!-- dependabot-arm:${sha} -->`;

/** Whether this script already armed `sha`, from the PR's comment bodies. */
export function armedBefore(commentBodies, sha) {
  return commentBodies.some((b) => typeof b === 'string' && b.includes(MARKER(sha)));
}

/** Whether `deps:reviewed` was last added at or after the head commit's time, from the PR's issue events. */
export function reviewedForHead(events, headCommittedAt) {
  const added = events.filter((e) => e.event === 'labeled' && e.label?.name === REVIEWED_LABEL).map((e) => Date.parse(e.created_at));
  if (added.length === 0) return false;
  return Math.max(...added) >= Date.parse(headCommittedAt);
}

/** Whether every check run on a head has finished, at least one ran, and none failed. */
export function checksGreen(runs) {
  if (runs.length === 0) return false;
  return runs.every((r) => r.status === 'completed' && ['success', 'skipped', 'neutral'].includes(r.conclusion));
}

function gh(args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 64 * 1024 * 1024 });
}

/** One `gh api` read, cut by `jq` to the fields used: the list of open PRs is past 1 MB with every field. */
function ghJson(endpoint, jq) {
  return JSON.parse(gh(['api', endpoint, '--jq', jq]));
}

/** Every page of a list; `jq` makes one array of a page and keeps each item, so a short page is the last. */
function pages(endpoint, jq) {
  const out = [];
  for (let page = 1; page < 20; page++) {
    const items = ghJson(`${endpoint}${endpoint.includes('?') ? '&' : '?'}per_page=100&page=${page}`, jq);
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

const OPEN_PRS = '[.[] | {number, title, html_url, draft, user: {login: .user.login}, labels: [.labels[] | {name}], head: {sha: .head.sha}, auto_merge: (.auto_merge != null)}]';

function armOne(repo, pr, reviewed, dry) {
  const tag = `#${pr.number} ${pr.title}`;
  if (pr.auto_merge) return `armed already  ${tag}`;
  const sha = pr.head.sha;
  const commit = ghJson(`repos/${repo}/commits/${sha}`, '{message: .commit.message, committedAt: .commit.committer.date}');
  const comments = pages(`repos/${repo}/issues/${pr.number}/comments`, '[.[].body]');
  if (armedBefore(comments, sha)) return `held           ${tag}: armed on this head before and off now (a stop, or in the queue); a person decides`;
  let labels = pr.labels.map((l) => l.name);
  if (labels.includes(REVIEWED_LABEL) && !reviewedForHead(pages(`repos/${repo}/issues/${pr.number}/events`, '[.[] | {event, created_at, label}]'), commit.committedAt)) {
    labels = labels.filter((l) => l !== REVIEWED_LABEL);
  }
  const verdict = classify({ message: commit.message, title: pr.title, labels, reviewed });
  if (!verdict.arm) return `held           ${tag}: ${verdict.reason}`;
  if (!checksGreen(pages(`repos/${repo}/commits/${sha}/check-runs`, '[.check_runs[] | {status, conclusion}]'))) return `not green yet  ${tag}`;
  if (dry) return `would arm      ${tag}: ${verdict.reason}`;
  gh(['pr', 'merge', '--auto', '--squash', '--match-head-commit', sha, pr.html_url]);
  gh(['api', '-X', 'POST', `repos/${repo}/issues/${pr.number}/comments`, '-f', `body=Armed by dependabot-arm.yml under the dependency policy (engineering/workflow/automation.md § Dependency updates): ${verdict.reason}. A new head is judged afresh; this head is not armed again if auto-merge comes off.\n\n${MARKER(sha)}`]);
  return `armed          ${tag}: ${verdict.reason}`;
}

function main(argv) {
  const dry = argv.includes('--dry-run');
  const ri = argv.indexOf('--repo');
  const repo = ri >= 0 ? argv[ri + 1] : process.env.GITHUB_REPOSITORY;
  if (!repo) throw new Error('dependabot-arm: no repository (set GITHUB_REPOSITORY or pass --repo o/r)');
  const reviewed = reviewedPatterns(fs.readFileSync(path.join(ROOT, '.github', 'dependabot.yml'), 'utf8'));
  const lines = [];
  for (const pr of pages(`repos/${repo}/pulls?state=open`, OPEN_PRS)) {
    if (pr.user?.login !== 'dependabot[bot]' || pr.draft) continue;
    // One PR's failure (a gh error, a malformed commit block) is reported and the rest still run.
    try {
      lines.push(armOne(repo, pr, reviewed, dry));
    } catch (err) {
      const why = (err?.message || String(err)).split('\n')[0];
      console.log(`::warning::dependabot-arm: #${pr.number}: ${why}`);
      lines.push(`error          #${pr.number} ${pr.title}: ${why}`);
    }
  }
  const text = lines.length ? lines.join('\n') : 'No open Dependabot PRs.';
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\`\`\`\n${text}\n\`\`\`\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main(process.argv.slice(2));

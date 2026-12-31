/**
 * Cabina's git-host adapter for GitHub. The approval core makes no platform call; three questions come
 * through here: when a change's head was pushed, what its newest 🚦 card says, and whether a tool call
 * merges a change. Another host (GitLab, say) implements the same three. PROVISIONAL until a second
 * adapter exists: it holds only what the core calls today.
 *
 * The host interface (each throws when the host cannot say; the core then refuses):
 *   githubPushedAt(repo, pr)    when the change's current head was pushed (ms)
 *   githubNewestCard(repo, pr)  { bot, head, author, comments: [{ body, author, createdAt, updatedAt }],
 *                             files: [{ filename, previous_filename }], filesIncomplete }
 *   mergeToolCall(name, input)  { pr, repo, autoMerge } when a tool call merges a change, else null
 */
import { spawnSync } from 'node:child_process';

/**
 * GitHub's own merge tools, as Claude Code names the GitHub MCP server's tools (the runtime's naming, kept
 * here for now; the gate's hook runs only on these two).
 */
const MERGE_TOOLS = /^mcp__[\w-]*github__(?:merge_pull_request|enable_pr_auto_merge)$/;

/** The PR a merge tool call names, as { pr, repo, autoMerge } (`repo` null when the call names none), or null. PURE. */
export function mergeToolCall(name, input) {
  if (!MERGE_TOOLS.test(name || '')) return null;
  const ti = input || {};
  return {
    pr: Number(ti.pullNumber ?? ti.pull_number ?? ti.number),
    repo: ti.owner && ti.repo ? `${ti.owner}/${ti.repo}` : null,
    autoMerge: /enable_pr_auto_merge/.test(name),
  };
}

/** afkCardReason's facts from GitHub. Throws when GitHub cannot say, or a PR has too many comments to read. */
export function githubNewestCard(repo, pr) {
  const [type, head, author] = gh(`repos/${repo}/pulls/${pr}`, '[.user.type, .head.sha, .user.login] | @tsv').split('\t');
  const comments = [];
  for (let page = 1; ; page++) {
    if (page > 20) throw new Error(`#${pr} has more than 2000 comments`);
    const got = JSON.parse(gh(`repos/${repo}/issues/${pr}/comments?per_page=100&page=${page}`, '[.[] | {body, author: .user.login, createdAt: .created_at, updatedAt: .updated_at}]') || '[]');
    comments.push(...got);
    if (got.length < 100) break;
  }
  const files = [];
  let changed = 0;
  for (let page = 1; page <= 30; page++) {
    const got = JSON.parse(gh(`repos/${repo}/pulls/${pr}/files?per_page=100&page=${page}`, '[.[] | {filename, previous_filename}]') || '[]');
    files.push(...got);
    if (got.length < 100) break;
  }
  changed = Number(gh(`repos/${repo}/pulls/${pr}`, '.changed_files'));
  return { bot: type === 'Bot', head, author, comments, files, filesIncomplete: !(files.length >= changed) };
}

/** One `gh api` read, parsed. Throws on failure. */
function gh(endpoint, jq) {
  const r = spawnSync('gh', ['api', endpoint, '--jq', jq], { encoding: 'utf8', timeout: 15_000, maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error((r.stderr || r.error?.message || `exit ${r.status}`).trim().split('\n')[0]);
  return r.stdout.trim();
}

/**
 * When a PR's current head was pushed: the later of the first check suite GitHub made for that commit
 * (it makes one on the push) and the PR's last force-push (which also catches a force-push back to an
 * older commit whose suites predate the word). A head with no check suite yet was pushed a moment ago.
 */
export function githubPushedAt(repo, pr) {
  const sha = gh(`repos/${repo}/pulls/${pr}`, '.head.sha');
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`no head for #${pr}`);
  const first = gh(`repos/${repo}/commits/${sha}/check-suites?per_page=100`, '[.check_suites[].created_at] | min // ""');
  // Events come oldest first, so read every page: the last force-push may be past the first 100.
  let forced = 0;
  for (let page = 1; page <= 20; page++) {
    const got = gh(`repos/${repo}/issues/${pr}/events?per_page=100&page=${page}`, '[length, ([.[] | select(.event == "head_ref_force_pushed") | .created_at] | max // "")] | @tsv');
    const [count, last] = got.split('\t');
    if (last) forced = Math.max(forced, Date.parse(last));
    if (Number(count) < 100) break;
    if (page === 20) throw new Error(`#${pr} has more than 2000 events`);
  }
  return Math.max(first ? Date.parse(first) : Date.now(), forced);
}

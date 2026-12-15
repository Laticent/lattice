/**
 * Pure logic for the "closing keyword names an open PR" arm of
 * .github/workflows/pr-closing-keywords.yml.
 *
 * GitHub closes a same-repo issue OR pull request when a merged change says
 * `fix #N` (and its kin), in the PR body or in a commit message that lands on
 * the default branch. On 2026-12-15 the merge of #4241 closed the still-open
 * PR #4137 that way. This module finds every number a closing keyword binds,
 * so the workflow can ask GitHub which of them are open PRs and fail early.
 *
 * Semantics, mirroring GitHub:
 *  - keywords: close/closes/closed, fix/fixes/fixed, resolve/resolves/resolved;
 *  - only the FIRST ref after each keyword binds (`Fixes #1, #2` binds #1);
 *  - a ref is `#N`, `owner/repo#N` or a github.com issues/pull URL; only
 *    same-repo refs count;
 *  - the PR body ignores code spans and blocks; commit messages do not (a
 *    squash merge copies them into main as plain text, backticks and all).
 */

const KEYWORD = '(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)';
const REF =
  '(?:https?:\\/\\/github\\.com\\/([\\w.-]+)\\/([\\w.-]+)\\/(?:issues|pull)\\/(\\d+)' +
  '|(?:([\\w.-]+)\\/([\\w.-]+))?#(\\d+))';

function stripCode(text) {
  return text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ');
}

/**
 * Numbers a closing keyword binds in `text`, same repo only.
 * @param {string} text
 * @param {{owner: string, repo: string, ignoreCode?: boolean}} opts
 * @returns {number[]} unique, in order of first appearance
 */
function closingRefs(text, { owner, repo, ignoreCode = false }) {
  const src = ignoreCode ? stripCode(text || '') : text || '';
  const re = new RegExp(`\\b${KEYWORD}\\b(?:[ \\t]*:[ \\t]*|[ \\t]+)${REF}(?!\\w)`, 'gi');
  const same = (o, r) =>
    !o || (o.toLowerCase() === owner.toLowerCase() && r.toLowerCase() === repo.toLowerCase());
  const out = [];
  for (const m of src.matchAll(re)) {
    const [, uo, ur, un, ro, rr, rn] = m;
    const ok = un ? same(uo, ur) : same(ro, rr);
    const n = Number(un || rn);
    if (ok && !out.includes(n)) out.push(n);
  }
  return out;
}

/**
 * Every number a merge of this PR would close, minus the PR itself.
 * @param {{body?: string, title?: string, commits?: string[], owner: string,
 *   repo: string, self: number}} pr
 * @returns {{number: number, where: string}[]}
 */
function mergeClosingRefs({ body, title, commits = [], owner, repo, self }) {
  const seen = new Map();
  const add = (nums, where) => {
    for (const n of nums) if (n !== self && !seen.has(n)) seen.set(n, where);
  };
  add(closingRefs(body, { owner, repo, ignoreCode: true }), 'the PR description');
  add(closingRefs(title, { owner, repo }), 'the PR title');
  for (const msg of commits) add(closingRefs(msg, { owner, repo }), 'a commit message');
  return [...seen].map(([number, where]) => ({ number, where }));
}

/**
 * Keep the refs that name an open pull request. `lookup(n)` makes the one API
 * read per number and resolves to `{ isPr, state }`, or null if not found.
 */
async function openPrRefs(refs, lookup) {
  const hits = [];
  for (const ref of refs) {
    const info = await lookup(ref.number);
    if (info && info.isPr && info.state === 'open') hits.push(ref);
  }
  return hits;
}

/**
 * The PR a merge-queue run is testing, from `merge_group.head_ref`
 * (`refs/heads/gh-readonly-queue/main/pr-4245-<sha>`); null when it names none.
 */
function queuePrNumber(headRef) {
  const m = /\/gh-readonly-queue\/[^/]+(?:\/[^/]+)*\/pr-(\d+)-[0-9a-f]+$/.exec(headRef || '');
  return m ? Number(m[1]) : null;
}

module.exports = { closingRefs, mergeClosingRefs, openPrRefs, queuePrNumber, stripCode };

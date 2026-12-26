/**
 * The two-person relay kernel: who is signing, and how a signature reads.
 * Pure apart from `loadRoster`, `ghApi` and `readHead` (the injectable defaults), so the card tool, the baton and their tests share one
 * definition. Design and the owner's decisions: engineering/decisions/2026-11-22-two-person-relay.md
 * (D3: the actor comes from the non-secret FEYBON_ACTOR variable, validated against the committed
 * roster `.github/actors.json`; unset means no signature, never a guessed name).
 */
const fs = require('node:fs');
const path = require('node:path');

const ROSTER_PATH = path.join(__dirname, '..', '.github', 'actors.json');

/** The committed roster: `{ key: "Display Name" }`, for example `{ picard: "John Luke Picard" }`. */
function loadRoster(file = ROSTER_PATH) {
  const roster = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!roster || typeof roster !== 'object' || Array.isArray(roster)) {
    throw new Error(`${file} must be a JSON object of { key: "Display Name" }`);
  }
  for (const [key, name] of Object.entries(roster)) {
    if (!/^[a-z][a-z0-9-]*$/.test(key) || typeof name !== 'string' || !name.trim()) {
      throw new Error(`${file}: "${key}" must be a lower-case key with a non-empty display name`);
    }
  }
  return roster;
}

const HOW_TO_SET = 'set it on your own cloud environment, then start a new session (a variable reaches a session only when it starts)';

/**
 * Who this session signs as.
 * @returns {{status: 'ok', key: string, name: string}
 *   | {status: 'unset', message: string}
 *   | {status: 'invalid', message: string}}
 */
function resolveActor(env, roster) {
  const raw = env.FEYBON_ACTOR;
  const keys = Object.keys(roster).join(' | ');
  if (raw === undefined || raw.trim() === '') {
    return { status: 'unset', message: `FEYBON_ACTOR is not set, so nothing is signed (valid: ${keys}); ${HOW_TO_SET}.` };
  }
  const key = raw.trim();
  if (!Object.hasOwn(roster, key)) {
    return {
      status: 'invalid',
      message: `FEYBON_ACTOR="${raw}" is not in .github/actors.json (valid: ${keys}); ${HOW_TO_SET}.`,
    };
  }
  return { status: 'ok', key, name: roster[key] };
}

/**
 * This session's id as it appears in the `Claude-Session:` trailer (`session_<id>`), or null.
 * FEYBON_SESSION wins; otherwise the cloud harness's CLAUDE_CODE_REMOTE_SESSION_ID (`cse_<id>`),
 * which names the same session with a different prefix.
 */
function sessionId(env) {
  for (const raw of [env.FEYBON_SESSION, env.CLAUDE_CODE_REMOTE_SESSION_ID]) {
    if (!raw) continue;
    const m = /^(?:session_|cse_)([A-Za-z0-9]+)$/.exec(raw.trim());
    if (m) return `session_${m[1]}`;
  }
  return null;
}

/** The signature line that goes ABOVE the usual footers: `— John Luke Picard · session_01…`. */
function signature(name, session) {
  return session ? `— ${name} · ${session}` : `— ${name}`;
}


// ── The baton ──────────────────────────────────────────────────────────────────────────────────
// Who may push to a relay branch now. The lock itself is git: a push without --force lands only if
// it fast-forwards, so of two sessions racing for a free baton exactly one push wins. This code only
// answers "is it free?" from two records:
//   - the holder: the newest commit on the branch's first-parent line (merges included) that carries a
//     Claude-Session trailer, so a merge of main keeps the holder and a person's web commit does not
//     unseat it;
//   - the release: `baton: released` in the living comment, valid only while the branch tip is still
//     the `head:` it names, so any push after a release re-takes the baton.
// No clock frees a branch (the owner's answer, 2026-11-23: "No: only explicit release"). A branch frees
// only by its holder's release or a person's "take over"; silence alone never does.

const MARKER = '<!-- relay-handoff -->';

/**
 * The `Relay-Actor:` and `Claude-Session:` trailers of a commit message, read from its LAST paragraph
 * only (the trailer block): a session id quoted in the body, or a cherry-pick's copied trailers above
 * the real ones, must not name the author.
 */
function parseTrailers(message) {
  const lines = String(message).trim().split(/\r\n?|\n/);
  const blank = lines.findLastIndex((l) => !l.trim());
  let actor = null;
  let session = null;
  for (const line of lines.slice(blank + 1)) {
    const a = /^Relay-Actor:\s*(\S.*?)\s*$/.exec(line);
    if (a) actor = a[1];
    const s = /^Claude-Session:.*?\b(session_[A-Za-z0-9]+)\b/.exec(line);
    if (s) session = s[1];
  }
  return { actor, session };
}

/**
 * Read the living comment's BATON block: the first fenced block of a body that STARTS with the
 * marker. A comment that merely quotes the marker is not a living comment.
 * @returns {{released: boolean, gate: string|null, pause: string|null, holder: string|null, session: string|null, since: string|null, checkpoint: string|null, head: string|null, next: string|null, goal: string|null, waitsOn: string|null, unblocks: string|null}|null}
 */
function parseLiving(body) {
  if (typeof body !== 'string' || !body.startsWith(MARKER)) return null;
  const block = /```\n([\s\S]*?)\n```/.exec(body);
  const text = block ? block[1] : '';
  const line = (key) => {
    const m = new RegExp(`^${key}: (.*)$`, 'm').exec(text);
    return m ? m[1].trim() : null;
  };
  const holder = line('holder');
  const sm = holder && /\b(session_[A-Za-z0-9]+)\b/.exec(holder);
  const head = line('head');
  const gate = /^parked at ([0-9a-f]{7,40})$/.exec(line('gate') || '');
  const pause = line('pause');
  return {
    released: line('baton') === 'released',
    gate: gate ? gate[1] : null,
    pause: pause && pause !== 'none' ? pause : null,
    holder: holder ? holder.replace(/\s*·\s*session_[A-Za-z0-9]+.*$/, '') || null : null,
    session: sm ? sm[1] : null,
    since: line('since'),
    checkpoint: line('checkpoint'),
    head: head && /^[0-9a-f]{7,40}$/.test(head) ? head : null,
    next: line('next'),
    goal: line('goal'),
    waitsOn: line('waits on'),
    unblocks: line('unblocks'),
  };
}

/**
 * Is the baton free?  Pure: every input is passed in.
 *
 * @param {object} o
 * @param {{sha: string, session: string|null, actor: string|null}|null} o.head the branch tip beyond main,
 *   with the holder read from the newest trailer-carrying first-parent commit, or null when the branch
 *   has no commits beyond main
 * @param {{released: boolean, head: string|null}|null} o.living the living comment's trusted release
 *   (see trustedLiving), or null when the PR has none (or there is no PR yet)
 * @param {string|null} o.me this session's `session_<id>`
 * @param {boolean} [o.override] a person typed "take over <branch>" in this session
 * @param {boolean} [o.holderArchived] the holder's session is archived, as this session's own
 *   `get_session` or `list_sessions` output shows it (owner, 2026-12-01, phase 1 of the fleet workflow
 *   design): an archived session pushes nothing more, so its lock frees itself. Not a clock: a session
 *   that is merely quiet keeps its lock (the owner, 2026-11-23).
 * @returns {{state: 'yours'|'free'|'held', reason: string, holder: string|null, actor: string|null}}
 */
function batonVerdict({ head, living, me, override = false, holderArchived = false }) {
  const holder = head ? head.session : null;
  const actor = head ? head.actor : null;
  const v = (state, reason) => ({ state, reason, holder, actor });

  if (!head) return v('free', 'no commits beyond main: a new line of work');
  // A release holds only while the tip is still the commit it was written at.
  const released = Boolean(living?.released && living.head && head.sha.startsWith(living.head));
  if (me && holder === me && !released) return v('yours', 'your session holds it (the newest commit with a session trailer)');
  if (released) return v('free', `the living comment says baton: released at ${living.head}, still the tip`);
  if (holderArchived && holder && holder !== me) return v('free', `its holder ${holder} is archived, so the lock freed itself`);
  if (override) return v('free', 'a person typed "take over" in this session (the override)');
  if (!holder) return v('held', 'no commit on the branch carries a Claude-Session trailer (a person\'s work): ask the owner, who can say "take over"');
  return v('held', `held by ${actor ? `${actor} · ` : ''}${holder}; it frees only when its holder releases it or the owner types "take over"`);
}

/** Replace one `key: value` line inside the living comment's BATON block. */
function setLivingLine(body, key, value) {
  const block = /```\n([\s\S]*?)\n```/.exec(body);
  if (!block) throw new RelayError('the living comment has no BATON block to edit');
  const re = new RegExp(`^${key}: .*$`, 'm');
  const inner = re.test(block[1]) ? block[1].replace(re, `${key}: ${value}`) : `${block[1]}\n${key}: ${value}`;
  return body.slice(0, block.index) + '```\n' + inner + '\n```' + body.slice(block.index + block[0].length);
}

/** The BATON block that heads the living comment. Plain `key: value` lines so parseLiving reads it. */
function livingHeader({ baton, holder, since, checkpoint, head, next, goals = null }) {
  // The oracle's lines (tools/oracle-core.mjs), from the brief's context: goal, waits on, unblocks.
  const goalLines = goals ? [`goal: ${goals.goal}`, `waits on: ${goals.waits_on}`, `unblocks: ${goals.unblocks}`] : [];
  return [
    MARKER,
    '**🔁 Living record** · one comment, edited in place at every checkpoint (`npm run checkpoint`)',
    '',
    '```',
    `baton: ${baton}`,
    `holder: ${holder}`,
    `since: ${since}`,
    `checkpoint: ${checkpoint}`,
    `head: ${head}`,
    `next: ${next}`,
    ...goalLines,
    '```',
  ].join('\n');
}

/** The backup ref a race loser pushes to (owner's D1, 2026-11-22): `relay-rescue/<branch>/<session>`. */
function rescueRef(branch, session) {
  return `relay-rescue/${branch}/${session}`;
}

/** The rescue refs waiting on `branch`: `[{ref, sha}]`, from `git ls-remote` output. */
function parseRescueRefs(lsRemote, branch) {
  const prefix = `refs/heads/${rescueRef(branch, '')}`;
  return String(lsRemote)
    .split('\n')
    .map((l) => l.split('\t'))
    // A session id holds no '/', so a deeper ref is another branch's rescue (`claude` vs `claude/x`).
    .filter(([sha, ref]) => sha && ref?.startsWith(prefix) && ref.length > prefix.length && !ref.slice(prefix.length).includes('/'))
    .map(([sha, ref]) => ({ ref: ref.replace(/^refs\/heads\//, ''), sha }));
}

/** How long ago, roughly: "12 min", "3 h", "2 d". */
function ago(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 120) return `${m} min`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h`;
  return `${Math.round(m / 1440)} d`;
}

// ── GitHub, through `gh api` (REST; cloud sessions cannot use GraphQL) ──────────────────────────

// The remote's repository, so the relay works before and after a rename (tools/lib/repo-slug.js).
const REPO = require('./lib/repo-slug').resolveRepo();

class RelayError extends Error {
  constructor(message, code = 3) {
    super(message);
    this.code = code;
  }
}

/**
 * The real GitHub client. `body` goes as JSON on stdin; a GET with `paginate` returns every page
 * as one flat array. pr-draft.mjs's ghApi sends no body, which edits need, so this is its sibling.
 */
function ghApi(method, apiPath, { body, paginate = false } = {}) {
  const { spawnSync } = require('node:child_process');
  const args = ['api', '-X', method, apiPath];
  if (paginate) args.push('--paginate', '--slurp');
  if (body !== undefined) args.push('--input', '-');
  // The open-PR list runs to megabytes (each PR carries its full body and repo objects); spawnSync's
  // 1 MB default buffer failed it with ENOBUFS on the first real board run.
  const out = spawnSync('gh', args, {
    encoding: 'utf8',
    input: body === undefined ? undefined : JSON.stringify(body),
    maxBuffer: 256 * 1024 * 1024,
  });
  if (out.error) throw new RelayError(`could not run gh (${out.error.code || out.error.message})`);
  if (out.status !== 0) throw new RelayError(`gh api ${method} ${apiPath} failed: ${(out.stderr || out.stdout || '').trim() || `exit ${out.status}`}`);
  const data = out.stdout.trim() ? JSON.parse(out.stdout) : {};
  return paginate ? data.flat() : data;
}

/** The login GitHub authenticates these calls as: the only author whose living comment counts. */
function authLogin(api) {
  const me = api('GET', 'user');
  if (!me?.login) throw new RelayError('could not read the authenticated GitHub login');
  return me.login;
}

/** The open PR whose head is `branch`, or null. */
function prForBranch(api, branch) {
  const owner = REPO.split('/')[0];
  const list = api('GET', `repos/${REPO}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}&per_page=5`);
  return Array.isArray(list) && list.length ? list[0] : null;
}

/**
 * The PR's living comment `{id, body, updatedAt(ms), url}`, or null: the OLDEST comment that starts
 * with the marker and was written by `login`. A stranger's comment, or a card that quotes the marker,
 * never counts (the repository is public).
 */
function livingComment(api, pr, login) {
  const comments = api('GET', `repos/${REPO}/issues/${pr}/comments?per_page=100`, { paginate: true });
  const c = comments.find((x) => typeof x.body === 'string' && x.body.startsWith(MARKER) && x.user?.login === login);
  return c ? { id: c.id, body: c.body, updatedAt: Date.parse(c.updated_at), url: c.html_url } : null;
}

/** A baton claim (tools/baton.js `claim`): an empty commit whose subject is exactly this. */
const CLAIM_SUBJECT = 'chore(relay): take the baton';
const isClaim = (message) => String(message || '').split(/\r?\n/)[0].trim() === CLAIM_SUBJECT;

/**
 * The holder: the newest session on a first-parent line (`commits`, newest first). Each commit may carry `side`, the message of its second
 * parent when it is a merge. A merge with no trailer of its own whose side parent is a baton CLAIM
 * names that claim's session: `baton take` pushes the claim and then tells the taker to merge it into
 * their local work, so the claim is the newest act on the line (#3727, 2026-12-03: two `--no-edit`
 * merges handed the baton back to a session two rotations old). Any other side parent, a merged-in
 * rescue ref above all, still never names the holder: a rescue's tip is its session's work, not a claim.
 */
function holderOf(commits) {
  for (const c of commits) {
    const t = parseTrailers(c.message);
    if (t.session) return t;
    if (c.side && isClaim(c.side)) {
      const s = parseTrailers(c.side);
      if (s.session) return s;
    }
  }
  return { actor: null, session: null };
}

/**
 * The holder of a PR's tip from GitHub's commit list (`pulls/<N>/commits`: `{sha, parents, commit:
 * {message}}`, the commits beyond the base), for a reader with no checkout. It walks first parents
 * from the tip, as `readHead`'s `git log --first-parent` does, so a merged-in side branch never names
 * the holder. `{sha, session, actor}`; null when the tip is not in the list (fail closed: unread).
 */
function tipHolder(commits, tipSha) {
  const bySha = new Map((commits || []).map((c) => [c.sha, c]));
  if (!bySha.has(tipSha)) return null;
  const line = [];
  for (let c = bySha.get(tipSha); c && line.length <= bySha.size; c = bySha.get(c.parents?.[0]?.sha)) {
    const side = bySha.get(c.parents?.[1]?.sha);
    line.push({ message: c.commit?.message || '', side: side?.commit?.message });
  }
  return { sha: tipSha, ...holderOf(line) };
}

/** The real git: fetch the branch and main, then read the tip and the holder beyond main. */
function readHead(branch, { fetch }) {
  const { spawnSync } = require('node:child_process');
  const git = (...args) => spawnSync('git', args, { encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024 });
  if (git('check-ref-format', '--branch', branch).status !== 0) throw new RelayError(`'${branch}' is not a valid branch name`, 64);
  if (fetch) {
    const ls = git('ls-remote', '--exit-code', '--heads', 'origin', branch);
    if (ls.status === 2) return { exists: false, head: null };
    if (ls.status !== 0) throw new RelayError(`could not ask the remote about origin/${branch} (git ls-remote exit ${ls.status})`);
    const f = git('fetch', '--quiet', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`, '+refs/heads/main:refs/remotes/origin/main');
    if (f.status !== 0) throw new RelayError(`git fetch origin ${branch} main failed`);
  }
  for (const ref of [`origin/${branch}`, 'origin/main']) {
    if (git('rev-parse', '--verify', '--quiet', ref).status !== 0) throw new RelayError(`no local ref ${ref}: cannot tell; run without --no-fetch`);
  }
  // --first-parent: the line's own history. A merged-in rescue ref (or any side branch) must not make its
  // commits' session the holder.
  const log = git('log', '--first-parent', '-200', '--format=%H%x1f%ct%x1f%P%x1f%B%x1e', `origin/main..origin/${branch}`);
  if (log.status !== 0) throw new RelayError(`git log origin/main..origin/${branch} failed (shallow clone?)`);
  const commits = log.stdout
    .split('\x1e')
    .map((r) => r.replace(/^\n/, ''))
    .filter((r) => r.includes('\x1f'))
    .map((r) => {
      const [sha, ct, parents, ...rest] = r.split('\x1f');
      const message = rest.join('\x1f');
      // A trailer-less merge: read its side parent's message, so a merged-in baton claim names the holder.
      const side = parents.split(' ')[1];
      const sideMsg = side && !parseTrailers(message).session ? git('log', '-1', '--format=%B', side) : null;
      return { sha, committedAt: Number(ct) * 1000, message, side: sideMsg?.status === 0 ? sideMsg.stdout : undefined };
    });
  if (!commits.length) return { exists: true, head: null };
  // committedAt: when the tip was committed, so a relayed owner's word older than the tip frees nothing.
  return { exists: true, head: { sha: commits[0].sha, committedAt: commits[0].committedAt, ...holderOf(commits) } };
}

/**
 * The same read as `readHead`, from GitHub's compare API instead of a fetch: one call, a few seconds,
 * and no git objects. `git fetch origin <branch> main` in a shallow clone took 123.6 s (a depth-1
 * clone, 2026-12-11), past the 120 s a tool call may run. `compare/main...<branch>` lists the commits
 * on the branch that are not on main, oldest first, with their parents, which is what `tipHolder`
 * walks. It lists at most 250; a longer line cannot be read here, so it fails closed (exit 3) and
 * names `--git`. `status` uses it; `take` keeps `readHead`, because a claim is pushed from a local ref.
 */
function readHeadApi(branch, { api = ghApi, refFormat = gitRefFormat } = {}) {
  if (!refFormat(branch)) throw new RelayError(`'${branch}' is not a valid branch name`, 64);
  const ref = encodeURIComponent(branch);
  let cmp;
  try {
    cmp = api('GET', `repos/${REPO}/compare/main...${ref}?per_page=250`);
  } catch (e) {
    if (!/HTTP 404|Not Found/.test(e.message)) throw e;
    // compare also answers 404 for a branch that shares no history with main (an orphan branch), which
    // `readHead` reads as held. Absent only when the ref itself is absent; anything else is unread.
    try {
      api('GET', `repos/${REPO}/git/ref/heads/${ref}`);
    } catch (e2) {
      if (/HTTP 404|Not Found/.test(e2.message)) return { exists: false, head: null };
      throw e2;
    }
    throw new RelayError(`${branch} exists but compare against main cannot read it (no common history?); run with --git`);
  }
  // Read it whole or not at all: a reply without a commit list and a total is never "no commits".
  const commits = cmp?.commits;
  if (!Array.isArray(commits) || !Number.isInteger(cmp?.total_commits)) throw new RelayError(`the compare API's reply for ${branch} has no commit list; run with --git`);
  if (cmp.total_commits > commits.length) {
    throw new RelayError(`${branch} is ${cmp.total_commits} commits beyond main, more than the compare API lists; run with --git`);
  }
  if (cmp.total_commits === 0) return { exists: true, head: null };
  // The tip is the one listed commit no other listed commit has as a parent: by the graph, not by the
  // list's order, which GitHub documents only as chronological.
  const parents = new Set(commits.flatMap((c) => (c.parents || []).map((p) => p.sha)));
  const tips = commits.filter((c) => !parents.has(c.sha));
  if (tips.length !== 1) throw new RelayError(`the compare API's commits for ${branch} have ${tips.length} tips, not one; run with --git`);
  const tip = tips[0];
  const holder = tipHolder(commits, tip.sha);
  if (!holder) throw new RelayError(`could not walk ${branch}'s first-parent line from the compare API; run with --git`);
  return { exists: true, head: { ...holder, committedAt: Date.parse(tip.commit?.committer?.date) } };
}

/** git's own branch-name rule (`git check-ref-format --branch`), which `readHead` applies too. */
function gitRefFormat(branch) {
  const { spawnSync } = require('node:child_process');
  return spawnSync('git', ['check-ref-format', '--branch', branch], { encoding: 'utf8', timeout: 10000 }).status === 0;
}

/**
 * Which reader `npm run baton` uses. `status` reads from the compare API (seconds); `take` and
 * `release` keep `readHead`, because a claim is pushed from the local ref the fetch updates; `--git`
 * and `--no-fetch` keep it for status too. An injected reader (tests) always wins.
 */
function headReader({ verb, fetch, git: useGit }, injected, api) {
  if (injected !== readHead) return injected;
  return verb === 'status' && fetch && !useGit ? (b) => readHeadApi(b, { api }) : readHead;
}

/**
 * Has the merge queue already ejected PR `pr` at `sha`? The reason, or '' (tools/queue-eject.js).
 * A read that fails counts as not ejected, so the merge-gate park stays: the safe direction.
 */
function ejectedAt(api, pr, sha) {
  const eject = require('./queue-eject.js');
  try {
    const { ciChecks, queueRuns } = eject.queueFactsSync(sha, (p) => api('GET', `repos/${REPO}/${p}`));
    const why = eject.ejectedReason(pr, sha, ciChecks, queueRuns);
    // ejectedReason also explains a head it cannot date ("…whether the merge queue already ejected it cannot
    // be told"): that is not an ejection, so only its own ejection sentence counts.
    if (!why.startsWith('the merge queue already ejected')) return '';
    // A group can fail because of the PR ahead of it, and GitHub then keeps this PR queued and runs it
    // again: lifting the park then would let a taker abort a merge the owner approved. So the PR must
    // also have left the queue: its newest queue event on the timeline is a removal.
    const timeline = api('GET', `repos/${REPO}/issues/${pr}/timeline?per_page=100`, { paginate: true });
    const last = timeline.filter((e) => e?.event === 'added_to_merge_queue' || e?.event === 'removed_from_merge_queue').pop();
    return last?.event === 'removed_from_merge_queue' ? why : '';
  } catch {
    return '';
  }
}

/**
 * Everything the baton commands need, read once: the tip and holder (git), GitHub's push time for
 * the tip, the PR and its living comment, and the verdict. Shared by `npm run baton` and
 * `npm run card -- --living` so they can never disagree. `archived(session)` says whether a session is
 * archived, from this session's own `get_session` or `list_sessions` output (true, false, or null when
 * the output does not show it, which keeps the lock: fail closed).
 */
function readBaton({ branch, pr = null, me, override = false, fetch = true, api = ghApi, git = readHead, archived = () => null }) {
  const { exists, head } = git(branch, { fetch });
  const pull = pr ? api('GET', `repos/${REPO}/pulls/${pr}`) : exists ? prForBranch(api, branch) : null;
  const number = pull?.number ?? pr ?? null;
  const comment = number ? livingComment(api, number, authLogin(api)) : null;
  const parsed = comment ? parseLiving(comment.body) : null;
  const living = trustedLiving(parsed, comment, head);
  const holderArchived = Boolean(head?.session && head.session !== me && archived(head.session) === true);
  const base = batonVerdict({ head, living, me, override, holderArchived });
  // Read the queue only when the park is all that holds the branch: GitHub calls cost, and most reads never need it.
  const parked = Boolean(living?.gate && head?.sha.startsWith(living.gate) && base.state === 'free' && !override && base.holder !== me);
  const ejected = parked && number ? ejectedAt(api, number, head.sha) : '';
  const verdict = applyGate(base, { gate: living?.gate, head, me, override, ejected });
  const open = Boolean(pull && pull.state !== 'closed');
  const ready = open && pull.draft === false;
  return { exists, head, pr: number, open, ready, comment, parsed, verdict };
}

/**
 * The living comment's release and gate count only when its BATON block names the tip's holder. Both
 * people share one GitHub login, so any session can edit the comment; a `baton: released` or a gate
 * written under someone else's holder line is a forgery or a stale edit, and is ignored.
 */
function trustedLiving(parsed, comment, head) {
  if (!comment) return null;
  const trusted = Boolean(parsed?.session && head?.session && parsed.session === head.session);
  return {
    released: trusted && parsed.released,
    head: parsed?.head ?? null,
    gate: trusted ? parsed.gate : null,
    updatedAt: comment.updatedAt,
  };
}

/**
 * A branch parked at the merge gate (its 🚦 card is for this exact tip) is not takeable even with a free
 * baton: any push voids the card the owner is deciding on. Only a person's words reopen it (`override`).
 * The session that parked it is not locked out: it can still release again or refresh its handoff.
 * Once the merge queue ejected that tip (`ejected`, a reason from tools/queue-eject.js), the owner's merge
 * of it is spent and the head cannot merge again until a push changes it, so the park no longer protects
 * anything: the command center may hand the branch to another session (owner, 2026-12-01).
 */
/**
 * Is the branch parked at the merge gate right now? Only the tip holder's own living comment counts
 * (trustedLiving: a gate line under another session's holder line is anyone's writing, since every
 * session shares one login), and only when its gate names the current tip: a gate line left from an
 * earlier park, with the holder working again since, is not a park (red-team, #3727). PURE.
 */
function isParked(parsed, comment, head) {
  const gate = trustedLiving(parsed, comment, head)?.gate;
  return Boolean(gate && head?.sha?.startsWith(gate));
}

function applyGate(verdict, { gate, head, me, override = false, ejected = '' }) {
  if (!gate || !head?.sha.startsWith(gate) || verdict.state === 'held' || override) return verdict;
  if (me && verdict.holder === me) return verdict;
  if (ejected) return { ...verdict, reason: `${verdict.reason}; it was parked at the merge gate at ${gate}, but ${ejected.replace(/; push a change.*$/, '')}, so the command center may hand it on` };
  return { ...verdict, state: 'held', reason: `parked at the merge gate at ${gate} (its 🚦 card is for this head); only the owner reopens it` };
}

// ── The living record (Tension 3) ──────────────────────────────────────────────────────

const FOOTER = '---\n_Generated by [Claude Code](https://claude.ai/code)_';

/** What `next:` says: the card's own first step, else its ask. */
function nextStep(card) {
  if (card.first) return card.first;
  if (Array.isArray(card.priorities) && card.priorities[0]) return `P1: ${card.priorities[0].title}`;
  return card.ask || 'see the card';
}

/**
 * The whole living comment, pure. `extra` is the YAML's optional `relay:` block: `decisions`,
 * `answers`, `traps`, `unverified`, `caveats` and `claims` lists, for the facts a 🎯 card has no field
 * for (#3410's second section; the brief's sections 2-5, engineering/workflow/relay.md §Session rotation).
 */
function buildLivingBody({ cardText, card, extra = {}, holder, since, checkpoint, head, signatureLine, baton = 'held', gate = null, lines = null }) {
  const c = card?.context;
  const goals = c?.goal ? { goal: c.goal, waits_on: c.waits_on || 'none', unblocks: c.unblocks || 'none' } : null;
  let header = livingHeader({ baton, holder, since, checkpoint, head, next: nextStep(card), goals });
  if (gate) header = setLivingLine(header, 'gate', `parked at ${gate}`);
  // The living record's lines, generated from HANDOFF.md (tools/handoff.js recordLines): title, role,
  // desk, state, tags, the file's link and blob hash. restore and the desk guard read them.
  for (const [k, v] of Object.entries(lines || {})) header = setLivingLine(header, k, String(v).replace(/\n/g, ' '));
  const parts = [header, '', cardText];
  const list = (title, items) => {
    if (Array.isArray(items) && items.length) parts.push('', `**${title}**`, ...items.map((t) => `- ${t}`));
  };
  list('OPEN QUESTIONS', extra.questions);
  list('DECISIONS', extra.decisions);
  list('OWNER ANSWERS', extra.answers);
  list('TRAPS', extra.traps);
  list('UNVERIFIED', extra.unverified);
  list('CAVEATS', extra.caveats);
  list('CLAIMS', extra.claims);
  parts.push('', ...(signatureLine ? [signatureLine, ''] : []), FOOTER);
  return parts.join('\n');
}

/** The living comment's lists, in the order `buildLivingBody` writes them. */
const LIVING_LISTS = ['OPEN QUESTIONS', 'OWNER ANSWERS', 'DECISIONS', 'TRAPS', 'UNVERIFIED', 'CAVEATS', 'CLAIMS'];

/** `{title: [items]}` for each list a living comment carries, by its bold heading (the reader of `buildLivingBody`). Pure. */
function livingLists(body) {
  const out = {};
  const lines = String(body || '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^\*\*([A-Z ]+)\*\*$/.exec(lines[i].trim());
    if (!m || !LIVING_LISTS.includes(m[1])) continue;
    const items = [];
    for (let j = i + 1; j < lines.length && /^- /.test(lines[j]); j++) items.push(lines[j].slice(2).trim());
    out[m[1]] = items;
  }
  return out;
}

/**
 * Create or edit the PR's living comment for `npm run card -- --living <PR>`. Only the baton holder
 * writes it: the session in the newest trailer-carrying commit (so push first; the push takes the
 * baton). Every outside dependency is injected (HARD RULE #32).
 * @returns {{url: string, created: boolean}}
 */
function postLiving({ pr, card, extra, cardText, signatureLine, holderName, env, api = ghApi, git = readHead, now = Date.now(), lines = null }) {
  const session = sessionId(env);
  if (!session) throw new RelayError('--living needs your session id: set FEYBON_SESSION=session_<id>', 64);
  const pull = api('GET', `repos/${REPO}/pulls/${pr}`);
  if (pull.state !== 'open') throw new RelayError(`PR #${pr} is ${pull.state}; a living comment belongs on an open PR`, 1);
  const branch = pull.head.ref;
  const { head, comment, parsed, verdict: v } = readBaton({ branch, pr, me: session, api, git });
  // A refresh at a head parked at the merge gate keeps it parked: the comment changes, the card's head does not.
  const keepGate = parsed?.gate && head?.sha.startsWith(parsed.gate) && parsed.session === session ? parsed.gate : null;
  if (v.state === 'held') throw new RelayError(`the baton on ${branch} is ${v.reason}; only the holder writes its handoff`, 1);
  if (head && head.session !== session) {
    throw new RelayError(`the baton on ${branch} is free (${v.reason}) but not yours yet: push a commit first, the push takes it`, 1);
  }
  const at = new Date(now).toISOString();
  const body = buildLivingBody({
    cardText,
    card,
    extra,
    holder: `${holderName || 'unsigned (FEYBON_ACTOR not set)'} · ${session}`,
    since: parsed && parsed.session === session && parsed.since ? parsed.since : at,
    checkpoint: at,
    head: (head ? head.sha : pull.head.sha).slice(0, 7),
    signatureLine,
    baton: keepGate ? 'released' : 'held',
    gate: keepGate,
    lines,
  });
  if (comment) {
    api('PATCH', `repos/${REPO}/issues/comments/${comment.id}`, { body: { body } });
    return { url: comment.url, created: false };
  }
  const made = api('POST', `repos/${REPO}/issues/${pr}/comments`, { body: { body } });
  return { url: made.html_url, created: true };
}

module.exports = {
  LIVING_LISTS, livingLists,
  ROSTER_PATH, loadRoster, resolveActor, sessionId, signature, HOW_TO_SET,
  MARKER, REPO, RelayError, parseTrailers, parseLiving, batonVerdict, setLivingLine, livingHeader, ago, rescueRef, parseRescueRefs, trustedLiving,
  ghApi, authLogin, prForBranch, livingComment, holderOf, readHead, readHeadApi, headReader, readBaton, applyGate, ejectedAt, tipHolder, isParked,
  FOOTER, nextStep, buildLivingBody, postLiving,
};


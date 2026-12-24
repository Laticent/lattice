#!/usr/bin/env node
/**
 * The handoff folder: `handoffs.d/<slug>/HANDOFF.md` plus `artifacts/` on a work branch, the one source a
 * new session reads to continue a line of work, removed before the merge ask. Design:
 * engineering/decisions/2026-11-23-handoff-folder.md; contract: handoffs.d/README.md; rules:
 * engineering/workflow/relay.md §Relay. The amendment to slice H on #4058 (owner, 2026-12-12) adds the
 * two verbs every session uses:
 *   checkpoint = save and keep working: rewrite HANDOFF.md, commit, push, post the living record; the
 *                baton stays held and the record says `state: working`.
 *   handoff    = checkpoint, then stop: the baton is released with one reason
 *                (usage | gate | rotate | done | person) and the record says `state: handed off`.
 *
 * Usage:
 *   npm run handoff -- init [--title "<exact session title>"] [--role worker|desk|command-center]
 *                           [--desk <lane>|none] [--tags a,b] [--line <slug>]
 *   npm run checkpoint [-- 25|50|75|90|97] [--local]   rewrite, commit, push, post the record
 *                                                      (--local: rewrite and commit only, no push)
 *   npm run handoff -- <usage|gate|rotate|done|person> [--taker "<who>"]
 *                                                      checkpoint, then `baton release` (usage adds
 *                                                      --pause, gate adds --gate)
 *   npm run handoff -- record [PR] [--note "<text>"]   post the living record from HANDOFF.md only; --note
 *                                                      fills `since last push:` for a comment-only checkpoint
 *   npm run handoff -- check                           shape, size, secrets, freshness (the gate's report)
 *   npm run handoff -- close                           list what to keep, then git rm the folder
 *   npm run handoff -- restore --sessions <dir> [--all] [--json]
 *                                                      plan a colleague's restore: one create_session per
 *                                                      `handed off: person` handoff on an open PR
 *
 * Exit codes: 0 done · 1 refused or problems found · 3 git or GitHub failed · 64 bad arguments.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const YAML = require('yaml');
const { isArchived, judgePages } = require('./session-pages');

const ROOT = path.join(__dirname, '..');
const DIR = 'handoffs.d';
const REASONS = ['usage', 'gate', 'rotate', 'done', 'person'];
const STATES = ['working', 'handed off', 'closing'];
const ROLES = ['worker', 'desk', 'command-center'];
const SUBFOLDERS = ['decks', 'css', 'recipes', 'prototypes', 'tools', 'measurements'];
const REQUIRED = ['title', 'owner', 'branch', 'pr', 'role', 'desk', 'state', 'updated', 'budget', 'goal', 'waits_on'];
const KEY_ORDER = [
  'title', 'owner', 'branch', 'pr', 'role', 'desk', 'tags', 'line', 'state', 'reason', 'taker', 'checkpoint',
  'updated', 'budget', 'goal', 'waits_on', 'unblocks', 'shipped', 'read_first', 'claims',
];
const SECTIONS = ['Where it stands', 'Open questions', 'Next steps, in order', 'Gotchas met', 'Do not'];
const MB = 1024 * 1024;
const FILE_CAP = MB;
const FOLDER_CAP = 5 * MB;
const ARCHIVE = /\.(zip|tar|tgz|gz|bz2|xz|7z|rar)$/i;

class HandoffError extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

/** `claude/presets-wave-1` → `presets-wave-1`; every other `/` becomes `-`. */
function slugFor(branch) {
  return String(branch).replace(/^claude\//, '').replace(/\//g, '-');
}

// ── HANDOFF.md: front matter tools read, sections people read ──────────────────────────────────────

/** @returns {{meta: object, body: string, sections: Record<string, string>, error: string|null}} */
function parseHandoff(text) {
  // `.gitattributes` pins `eol=lf`, so a committed HANDOFF.md is LF already. A CR or a BOM is reported by
  // name (shapeProblems), so the gate shows the bytes; the parse strips both first, for the other callers
  // (the tools/changesets.js shape).
  const raw = String(text);
  const eolError = /\r|^\uFEFF/.test(raw) ? 'HANDOFF.md has a CR or a BOM; save it as UTF-8 with LF line endings' : null;
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
  if (!m) return { meta: {}, body: String(text), sections: {}, error: 'HANDOFF.md has no front matter (--- … ---)' };
  let meta;
  try {
    meta = YAML.parse(m[1]) || {};
  } catch (e) {
    return { meta: {}, body: m[2], sections: {}, error: `HANDOFF.md front matter does not parse: ${e.message.split('\n')[0]}` };
  }
  const sections = {};
  let current = null;
  for (const line of m[2].split('\n')) {
    const h = /^## (.+?)\s*$/.exec(line);
    if (h) {
      current = h[1];
      sections[current] = '';
    } else if (current) sections[current] += `${line}\n`;
  }
  for (const k of Object.keys(sections)) sections[k] = sections[k].trim();
  return { meta, body: m[2], sections, error: eolError };
}

/** Front matter in a fixed key order, so a rewrite in place diffs only the lines that changed. */
function renderFrontMatter(meta) {
  const ordered = {};
  for (const k of KEY_ORDER) if (meta[k] !== undefined) ordered[k] = meta[k];
  for (const k of Object.keys(meta)) if (!(k in ordered)) ordered[k] = meta[k];
  return `---\n${YAML.stringify(ordered, { lineWidth: 0 }).trimEnd()}\n---\n`;
}

/** Rewrite the front matter in place, keeping the body byte for byte. */
function setMeta(text, updates) {
  const { meta, body, error } = parseHandoff(text);
  if (error) throw new HandoffError(error);
  const next = { ...meta };
  for (const [k, v] of Object.entries(updates)) {
    if (v === undefined || v === null) delete next[k];
    else next[k] = v;
  }
  return renderFrontMatter(next) + body.replace(/^\n?/, '\n');
}

/** The skeleton `init` writes. */
function skeleton(meta) {
  return `${renderFrontMatter(meta)}
## Where it stands
Nothing committed yet on this line of work.

## Open questions
None.

## Next steps, in order
1. **P1 · <title>**
   - why: <why it matters>
   - where: <files or branch>
   - done when: <the test that it is done>
   - evidence: <what proves it>
   - verify: <how to check>

## Gotchas met
None.

## Do not
- Push to a branch another session holds (HARD RULE #31).
`;
}

/**
 * Next steps as 🎯 card priorities. Each step is `1. **P1 · title**` followed by `- why:`, `- where:`,
 * `- done when:`, `- evidence:`, `- verify:` lines.
 */
function parseSteps(text) {
  const steps = [];
  let cur = null;
  for (const line of String(text || '').split('\n')) {
    const head = /^\d+\.\s+(?:\*\*)?(?:P\d+\s*·\s*)?(.+?)(?:\*\*)?\s*$/.exec(line);
    if (head) {
      cur = { title: head[1].trim() };
      steps.push(cur);
      continue;
    }
    const f = /^\s+-\s+(why|where|done when|evidence|verify):\s*(.+)$/.exec(line);
    if (f && cur) cur[f[1].replace(' ', '_')] = f[2].trim();
  }
  return steps;
}

/** Shape problems in a parsed HANDOFF.md. Pure. */
function shapeProblems({ meta, sections, error }, where = 'HANDOFF.md') {
  if (error) return [`${where}: ${error}`];
  const out = [];
  for (const k of REQUIRED) if (meta[k] === undefined || meta[k] === null || meta[k] === '') out.push(`${where}: front matter has no ${k}:`);
  if (meta.state !== undefined && !STATES.includes(meta.state)) out.push(`${where}: state: is "${meta.state}"; one of ${STATES.join(' | ')}`);
  if (meta.state === 'handed off' && !REASONS.includes(meta.reason)) out.push(`${where}: state: handed off needs reason: one of ${REASONS.join(' | ')}`);
  if (meta.state !== 'handed off' && meta.reason) out.push(`${where}: reason: is set but state: is "${meta.state}"; a reason goes with handed off only`);
  if (meta.role !== undefined && !ROLES.includes(meta.role)) out.push(`${where}: role: is "${meta.role}"; one of ${ROLES.join(' | ')}`);
  if (meta.role === 'desk' && (!meta.desk || meta.desk === 'none')) out.push(`${where}: role: desk needs desk: <lane>`);
  if (meta.desk && meta.desk !== 'none' && meta.role !== 'desk') out.push(`${where}: desk: ${meta.desk} needs role: desk`);
  if (meta.desk && meta.desk !== 'none' && meta.branch && meta.branch !== `desk/${meta.desk}`) {
    out.push(`${where}: desk: ${meta.desk} lives on branch desk/${meta.desk}, not ${meta.branch} (one open handoff per desk)`);
  }
  for (const k of ['title', 'goal']) if (/<[^>]+>/.test(String(meta[k] ?? ''))) out.push(`${where}: ${k}: is still the placeholder; write the real one`);
  if (meta.desk && meta.desk !== 'none' && !(meta.tags || []).includes(`desk:${meta.desk}`)) {
    out.push(`${where}: desk: ${meta.desk} needs desk:${meta.desk} in tags:, so a restored desk carries its tag`);
  }
  if (meta.checkpoint !== undefined && !/^(25|50|75|90|97)% \(\w+\)$/.test(String(meta.checkpoint))) out.push(`${where}: checkpoint: is "${meta.checkpoint}"; write e.g. 50% (kirk)`);
  if (meta.tags !== undefined && !(Array.isArray(meta.tags) && meta.tags.every((t) => typeof t === 'string'))) out.push(`${where}: tags: is a list of strings`);
  for (const s of SECTIONS) if (!(s in sections)) out.push(`${where}: no "## ${s}" section`);
  return out;
}

// ── Secrets: a public branch must never carry one (design §Contents, H4) ────────────────────────────

/** Token patterns: provider key prefixes, Authorization headers, private-key blocks. */
const SECRET_PATTERNS = [
  ['an Anthropic or OpenRouter key', /\bsk-(?:ant|or)-[A-Za-z0-9_-]{16,}/],
  ['an OpenAI-style key', /\bsk-(?:proj-)?[A-Za-z0-9]{32,}/],
  ['a GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/],
  ['an AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['a Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['a Google API key', /\bAIza[0-9A-Za-z_-]{35}/],
  ['a private-key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['an Authorization header', /\bAuthorization:\s*(?:Bearer|Basic|token)\s+[A-Za-z0-9._~+/=-]{12,}/i],
  ['an npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['a GitLab token', /\bglpat-[A-Za-z0-9_-]{20,}/],
  ['a JSON web token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
];
// A long run right after these is a data URI or a subresource-integrity hash, not a secret.
const NOT_A_SECRET_BEFORE = /(?:base64,|sha(?:256|384|512)-)$/;

function entropy(s) {
  const n = new Map();
  for (const c of s) n.set(c, (n.get(c) || 0) + 1);
  let h = 0;
  for (const k of n.values()) h -= (k / s.length) * Math.log2(k / s.length);
  return h;
}

/** Names of the secret patterns `text` matches. A long mixed-case, digit-bearing, high-entropy run counts too. Pure. */
function scanSecrets(text) {
  const hits = SECRET_PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);
  for (const m of String(text).matchAll(/[A-Za-z0-9+/_-]{40,}/g)) {
    const run = m[0];
    if (NOT_A_SECRET_BEFORE.test(String(text).slice(Math.max(0, m.index - 8), m.index)) || /^sha(?:256|384|512)-/.test(run)) continue;
    if (/[a-z]/.test(run) && /[A-Z]/.test(run) && /\d/.test(run) && entropy(run) >= 4.5) {
      hits.push('a long high-entropy string');
      break;
    }
  }
  return hits;
}

// ── The gate: what `checkHandoffs` and `npm run handoff -- check` report ───────────────────────────

/**
 * Problems in the committed handoff files. Pure: `files` is [{path, size, binary, symlink, text}],
 * paths relative to the repo root under handoffs.d/.
 * @returns {{errors: string[], warnings: string[], folders: string[]}}
 */
function folderProblems(files) {
  const errors = [];
  const warnings = [];
  const folders = [...new Set(files.map((f) => f.path.split('/')[1]).filter(Boolean))];
  const fix = '; delete it, or put a link in artifacts/LINKS.md';
  for (const f of files) {
    if (f.symlink) errors.push(`${f.path}: a symbolic link; a handoff holds plain files only${fix}`);
    else if (/\.pdf$/i.test(f.path)) errors.push(`${f.path}: a PDF is linked, never committed${fix}`);
    else if (ARCHIVE.test(f.path)) errors.push(`${f.path}: an archive; commit the files it holds, or link it${fix}`);
    else if (f.binary && f.size > FILE_CAP) errors.push(`${f.path}: a binary file of ${(f.size / MB).toFixed(1)} MB; the cap is 1 MB${fix}`);
    if (!f.binary && typeof f.text === 'string') {
      for (const hit of scanSecrets(f.text)) errors.push(`${f.path}: looks like ${hit}; a handoff branch is public, so remove it now (and rotate it if it is real)`);
    }
  }
  for (const folder of folders) {
    const size = files.filter((f) => f.path.split('/')[1] === folder).reduce((a, f) => a + f.size, 0);
    if (size > FOLDER_CAP) errors.push(`${DIR}/${folder}/ holds ${(size / MB).toFixed(1)} MB; the cap is 5 MB: link the large files in artifacts/LINKS.md`);
  }
  if (folders.length > 1) warnings.push(`${DIR}/ holds ${folders.length} folders (${folders.join(', ')}); one line of work keeps one`);
  for (const folder of folders) {
    const mine = files.filter((f) => f.path.split('/')[1] === folder);
    const handoff = mine.find((f) => f.path === `${DIR}/${folder}/HANDOFF.md`);
    if (!handoff) warnings.push(`${DIR}/${folder}/ has no HANDOFF.md`);
    else warnings.push(...shapeProblems(parseHandoff(handoff.text || ''), handoff.path));
    for (const f of mine) {
      const rest = f.path.slice(`${DIR}/${folder}/`.length);
      const ok =
        rest === 'HANDOFF.md' ||
        rest === 'artifacts/LINKS.md' ||
        /^since-session_[A-Za-z0-9]+\.md$/.test(rest) ||
        SUBFOLDERS.some((s) => rest.startsWith(`artifacts/${s}/`));
      if (!ok) warnings.push(`${f.path}: not in a known place (HANDOFF.md, artifacts/{${SUBFOLDERS.join(',')}}/, artifacts/LINKS.md, since-<session>.md)`);
      if (/^since-/.test(rest)) warnings.push(`${f.path}: fold pending; the holder folds it into HANDOFF.md and deletes it`);
      if (!f.binary && f.size > FILE_CAP && handoff && !String(handoff.text).includes(path.basename(f.path))) {
        warnings.push(`${f.path}: a text file over 1 MB needs a reason line under Gotchas met`);
      }
    }
  }
  return { errors, warnings, folders };
}

function git(args, { cwd = ROOT, allowFail = false } = {}) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * MB });
  if (r.status !== 0 && !allowFail) throw new HandoffError(`git ${args.join(' ')} failed: ${(r.stderr || '').trim().split('\n')[0]}`, 3);
  return r.status === 0 ? r.stdout : null;
}

/**
 * The committed files under handoffs.d/<slug>/, read from the INDEX (path, mode and blob), never the working
 * copy: what the pre-push hook checks is what the push carries. An untracked scratch folder never counts, and
 * neither does handoffs.d/README.md, the contract that lives on main.
 */
function committedFiles(cwd = ROOT) {
  const listed = git(['ls-files', '-s', '-z', '--', DIR], { cwd, allowFail: true });
  if (!listed) return [];
  return listed
    .split('\0')
    .filter(Boolean)
    .map((entry) => /^(\d+) ([0-9a-f]+) \d+\t([\s\S]+)$/.exec(entry))
    .filter((m) => m && m[3] !== `${DIR}/README.md`)
    .map(([, mode, sha, rel]) => {
      if (mode === '120000') return { path: rel, size: 0, binary: false, symlink: true };
      const r = spawnSync('git', ['cat-file', 'blob', sha], { cwd, maxBuffer: 64 * MB });
      if (r.status !== 0) throw new HandoffError(`git cat-file blob ${sha} (${rel}) failed`, 3);
      const buf = r.stdout;
      const binary = buf.subarray(0, 8192).includes(0);
      return { path: rel, size: buf.length, binary, symlink: false, text: binary ? undefined : buf.toString('utf8') };
    });
}

/**
 * Freshness (H8): every non-merge work commit since the merge base must be an ancestor of (or be) a
 * handoff commit. Ancestry, never a clock. Returns the stale work commits, newest first.
 * @returns {{verdict: 'fresh'|'stale'|'unknown', stale: {sha: string, subject: string}[], why: string}}
 */
function freshness({ cwd = ROOT, base = 'origin/main' } = {}) {
  // Judged by reach, not by the shallow flag: a cloud sandbox is a shallow clone that still holds the merge
  // base, while CI's fetch-depth: 2 does not. No merge base, no verdict.
  const mb = git(['merge-base', 'HEAD', base], { cwd, allowFail: true })?.trim();
  if (!mb) return { verdict: 'unknown', stale: [], why: `this clone cannot reach the merge base with ${base} (shallow, or ${base} not fetched)` };
  const log = git(['log', '--no-merges', '--format=%x00%H%x09%s', '--name-only', `${mb}..HEAD`], { cwd });
  const work = [];
  const handoffs = [];
  for (const chunk of log.split('\0').filter((c) => c.trim())) {
    const [first, ...names] = chunk.trim().split('\n');
    const [sha, subject] = first.split('\t');
    const files = names.filter(Boolean);
    if (files.some((f) => /^handoffs\.d\/[^/]+\/(HANDOFF\.md|since-[^/]+\.md)$/.test(f))) handoffs.push(sha);
    if (files.some((f) => !f.startsWith(`${DIR}/`))) work.push({ sha, subject });
  }
  if (!handoffs.length) return { verdict: 'fresh', stale: [], why: 'no handoff commit on this branch' };
  const covered = new Set(git(['rev-list', ...handoffs, `^${mb}`], { cwd }).split('\n').filter(Boolean));
  const stale = work.filter((w) => !covered.has(w.sha));
  return stale.length ? { verdict: 'stale', stale, why: '' } : { verdict: 'fresh', stale: [], why: '' };
}

/**
 * The gate's verdict, in the mode it runs in. Four kinds (design §The build:check rule):
 *   secrets and size: always an error · layout: a warning, an error in the merge queue ·
 *   freshness: an error under --check with full history, else a notice · presence: an error in the merge queue only.
 * @returns {{errors: string[], notices: string[]}}
 */
function handoffProblems({ cwd = ROOT, env = process.env, check = false, files = committedFiles(cwd), fresh = null, base = 'origin/main' } = {}) {
  const errors = [];
  const notices = [];
  if (!files.length) return { errors, notices };
  const queue = env.GITHUB_EVENT_NAME === 'merge_group';
  const f = folderProblems(files);
  errors.push(...f.errors);
  (queue ? errors : notices).push(...f.warnings);
  const where = f.folders.map((d) => `${DIR}/${d}/`).join(', ');
  if (queue) {
    errors.push(
      `${where} is in a merge-queue tree, so it would land on main. A handoff folder lives on its work branch and the session removes it in the last commit before the merge ask (engineering/decisions/2026-11-23-handoff-folder.md §Lifecycle). Move what is worth keeping to followups.d/, a decision note or an issue, then run \`npm run handoff -- close\`.`,
    );
  } else notices.push(`${where} present (fine on a work branch). Close it before the merge ask: \`npm run handoff -- close\`.`);
  const fr = fresh || freshness({ cwd, base });
  if (fr.verdict === 'stale') {
    const w = fr.stale[0];
    const msg = `${where}HANDOFF.md has not been updated since work commit ${w.sha.slice(0, 7)} "${w.subject}". Update it and commit: npm run checkpoint -- --local`;
    (check ? errors : notices).push(check ? msg : `${msg} (a notice under a plain build; build:check fails on it)`);
  } else if (fr.verdict === 'unknown') notices.push(`handoff freshness not checked: ${fr.why}; the pre-push hook checks it on full history`);
  return { errors, notices };
}

// ── The living record (H5): a short summary generated from HANDOFF.md ──────────────────────────────

/** The 🎯 continuation card built from HANDOFF.md. Pure. */
function recordCard({ meta, sections }) {
  const steps = parseSteps(sections['Next steps, in order']);
  const fill = (s) => ({
    title: s.title,
    why: s.why || 'see HANDOFF.md',
    where: s.where || meta.branch,
    done_when: s.done_when || 'see HANDOFF.md',
    evidence: s.evidence || 'see HANDOFF.md',
    verify: s.verify || 'see HANDOFF.md',
  });
  // The card wraps a field to two lines at most: the first sentence of Where it stands, when it fits.
  const first = (sections['Where it stands'] || '').replace(/\s+/g, ' ').trim().split(/(?<=[.:;])\s/)[0].replace(/[.:;]$/, '');
  return {
    card: 'continuation',
    swimlane: meta.line || slugFor(meta.branch),
    ...(steps[0] ? { first: `P1: ${steps[0].title}` } : {}),
    context: {
      shipped: meta.shipped || 'none yet',
      read_first: meta.read_first || `${DIR}/${slugFor(meta.branch)}/HANDOFF.md`,
      state: first && first.length <= 70 ? first : 'see HANDOFF.md, Where it stands',
      goal: meta.goal,
      waits_on: meta.waits_on,
      unblocks: meta.unblocks || 'none',
    },
    priorities: (steps.length ? steps : [{ title: 'read HANDOFF.md' }]).map(fill),
  };
}

/** The BATON lines the record adds, read by restore and the desk guard. Pure. */
function recordLines(meta, { url, blob, note = null }) {
  const lines = {
    title: meta.title,
    role: meta.role,
    desk: meta.desk || 'none',
    state: meta.state === 'handed off' ? `handed off: ${meta.reason}` : meta.state,
    tags: (meta.tags || []).join(', ') || 'none',
    handoff: url,
    blob,
  };
  if (meta.taker) lines.taker = meta.taker;
  if (meta.checkpoint) lines['usage checkpoint'] = meta.checkpoint;
  // A comment-only checkpoint (the work is red, or the hooks would outlast the window): what changed and is not pushed yet.
  lines['since last push'] = note ? String(note) : 'none';
  return lines;
}

/** Optional sections whose `- ` bullets become the record's lists, beside Gotchas met (traps). */
const LIST_SECTIONS = { 'Owner answers': 'answers', Decisions: 'decisions', Unverified: 'unverified', Caveats: 'caveats' };

/**
 * The record's lists from HANDOFF.md, so the BATON block's neighbors survive the switch to one source:
 * OPEN QUESTIONS (### titles), TRAPS (Gotchas met), OWNER ANSWERS, DECISIONS, UNVERIFIED, CAVEATS (optional
 * sections) and CLAIMS (front matter `claims:`, read by `npm run relay`). Pure.
 */
function recordExtra({ meta, sections }) {
  const bullets = (t) => String(t || '').split('\n').filter((l) => /^- /.test(l)).map((l) => l.slice(2).trim()).filter((l) => l && l !== 'None.');
  const extra = { questions: openQuestions(sections), traps: bullets(sections['Gotchas met']) };
  for (const [title, key] of Object.entries(LIST_SECTIONS)) extra[key] = bullets(sections[title]);
  extra.claims = Array.isArray(meta.claims) ? meta.claims.map(String) : [];
  return extra;
}

/** Open question titles (`### …`) for the record. */
function openQuestions(sections) {
  return (sections['Open questions'] || '').split('\n').filter((l) => /^### /.test(l)).map((l) => l.slice(4).trim());
}

/** Read the record's extra BATON lines from a living comment body. Pure. */
function parseRecord(body) {
  const block = /```\n([\s\S]*?)\n```/.exec(String(body || ''));
  if (!block) return null;
  const out = {};
  for (const line of block[1].split('\n')) {
    const m = /^([a-z ]+): (.*)$/.exec(line);
    if (m) out[m[1]] = m[2].trim();
  }
  if (!out.state) return null;
  const st = /^handed off: (\w+)$/.exec(out.state);
  return { ...out, handedOff: Boolean(st), reason: st ? st[1] : null, tags: out.tags && out.tags !== 'none' ? out.tags.split(/,\s*/) : [] };
}

// ── Desks are derived, never stored: one open handoff per desk, one live session per desk ──────────

/**
 * May a new session take desk `lane`? `records` are the open PRs' parsed records, each with `pr` and `branch`.
 * A desk's handoff lives on `desk/<lane>`, so git keeps it to one open handoff; a record that is still
 * `working` means a live session holds the desk. `liveSessions` (optional) are session rows with tags.
 * @returns {{ok: boolean, reason: string}}
 */
function deskConflict({ lane, records = [], liveSessions = [], self = null }) {
  const held = records.filter((r) => r.desk === lane || r.branch === `desk/${lane}`);
  const working = held.find((r) => r.state === 'working');
  if (working) return { ok: false, reason: `desk:${lane} is held: #${working.pr} (${working.branch}) says state: working. Message that desk, or restore it once it hands off` };
  const live = liveSessions.filter((s) => s.id !== self && (s.tags || []).includes(`desk:${lane}`));
  if (live.length) return { ok: false, reason: `desk:${lane} already has a live session (${live.map((s) => s.id).join(', ')}); at most one desk per lane` };
  return { ok: true, reason: held.length ? `desk:${lane} was handed off on #${held[0].pr}; restore picks it up` : `no open handoff or live session holds desk:${lane}` };
}

// ── Restore: a colleague recreates every handed-off session by name ─────────────────────────────────

/**
 * The handoffs restore would act on: handed off, not the command center, and `person` unless `all`.
 * Returns `{candidates, skip}`. Pure.
 */
function restoreCandidates(handoffs, all = false) {
  const candidates = [];
  const skip = [];
  for (const h of handoffs) {
    const r = h.record;
    const name = r.title || h.branch;
    if (r.role === 'command-center') skip.push(`#${h.pr} ${name}: the command center restores itself from its role card, never from here`);
    else if (!r.handedOff) skip.push(`#${h.pr} ${name}: state: ${r.state}, so a live session holds it`);
    else if (!all && r.reason !== 'person') skip.push(`#${h.pr} ${name}: handed off: ${r.reason}, not person (pass --all to restore it too)`);
    else candidates.push(h);
  }
  return { candidates, skip };
}

/**
 * The sessions restore must judge with `get_session` when no page shows them. A `person` handoff comes from
 * the OTHER account by definition, whose sessions `list_sessions` and `get_session` cannot see
 * (2026-11-22-two-person-relay.md, E2), so only the holders of other reasons (`--all`, this account) are asked for.
 */
function restoreReads(candidates) {
  return candidates.filter((h) => h.record.reason !== 'person').map((h) => h.record.holder).filter(Boolean);
}

/**
 * Plan the restore. Pure: `brief(h)` returns the handoff's HANDOFF.md text, or throws when it cannot be read.
 * @param {object} o
 * @param {{pr: number, branch: string, url: string, record: object, brief?: string}[]} o.handoffs open PRs' handoffs
 * @param {{complete: boolean, need: string[], sessions: Map<string, object>}} o.pages tools/session-pages.js judgePages()
 * @param {boolean} [o.all] restore every handed-off session, not only `person` handoffs
 * @returns {{create: object[], skip: string[], need: string[]}}
 */
function restorePlan({ handoffs, pages, all = false, brief = (h) => h.brief, repoUrl = 'https://github.com/Laticent/lattice' }) {
  const create = [];
  if (!pages.complete) return { create, skip: [], need: pages.need };
  const { candidates, skip } = restoreCandidates(handoffs, all);
  const live = [...pages.sessions.values()].filter((x) => !isArchived(x));
  const liveTitles = new Map(live.filter((x) => x.title).map((x) => [x.title, x.id]));
  for (const h of candidates) {
    const r = h.record;
    const name = r.title || h.branch;
    // A handoff counts only while its release stands: the baton released at the record's head, still the tip.
    if (r.baton !== 'released' || (h.tip && r.head && !h.tip.startsWith(r.head))) {
      skip.push(`#${h.pr} ${name}: the baton was taken again after the handoff (released at ${r.head || '?'}, tip ${String(h.tip || '?').slice(0, 7)})`);
      continue;
    }
    const holder = /\b(session_[A-Za-z0-9]+)\b/.exec(r.holder || '')?.[1];
    const held = holder && pages.sessions.get(holder);
    if (held && !isArchived(held)) {
      if (!/IDLE|COMPLETED/i.test(String(held.session_status || held.status_bucket || ''))) {
        skip.push(`#${h.pr} ${name}: its session ${holder} is still running elsewhere`);
        continue;
      }
      if (r.reason !== 'person') {
        skip.push(`#${h.pr} ${name}: its session ${holder} still exists (idle) in this account: message it, or archive it and run again`);
        continue;
      }
    }
    if (liveTitles.has(name) && liveTitles.get(name) !== holder) {
      skip.push(`#${h.pr} ${name}: a live session ${liveTitles.get(name)} already has this title`);
      continue;
    }
    if (r.desk && r.desk !== 'none') {
      const d = deskConflict({ lane: r.desk, liveSessions: live.filter((x) => x.id !== holder) });
      if (!d.ok) {
        skip.push(`#${h.pr} ${name}: ${d.reason}`);
        continue;
      }
    }
    let text;
    try {
      text = brief(h);
    } catch (e) {
      skip.push(`#${h.pr} ${name}: its HANDOFF.md could not be read (${String(e.message).split('\n')[0]}); closed already?`);
      continue;
    }
    create.push({
      pr: h.pr,
      title: name,
      tags: r.tags,
      source_url: repoUrl,
      source_revision: h.branch,
      prompt: [
        `You are restored from a handoff: [#${h.pr}](${h.url}), branch ${h.branch}. Read CLAUDE.md, then engineering/workflow/relay.md §Relay.`,
        `Take the baton (npm run baton -- take ${h.branch}), then run npm run checkpoint at once, so the record says state: working and no second session takes this line. Your brief, ${DIR}/${slugFor(h.branch)}/HANDOFF.md:`,
        '',
        String(text).trim(),
        '',
        'First turn: read back. Before acting, reply to this message with your read of the open items and caveats (relay.md §Session rotation, step 3).',
      ].join('\n'),
    });
  }
  return { create, skip, need: [] };
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────────

function currentBranch(cwd) {
  return git(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd }).trim();
}

function handoffPath(cwd, branch = currentBranch(cwd)) {
  return path.join(cwd, DIR, slugFor(branch), 'HANDOFF.md');
}

function readOwn(cwd, { pr = null } = {}) {
  const file = handoffPath(cwd);
  if (!fs.existsSync(file)) {
    const rel = path.relative(cwd, file);
    // After `close` the folder is gone on purpose and the head is the one the 🚦 card names: init, then a checkpoint,
    // would push and void the card. So `init` is the hint only for a branch that never had the folder.
    const closed = git(['log', '--diff-filter=D', '--format=%h', '-1', '--', path.dirname(rel)], { cwd }).trim();
    if (closed) throw new HandoffError(`no ${rel}: it was closed at ${closed}. Write the record from a card file instead (no push, so the 🚦 card holds): npm run card -- --living ${pr || '<PR>'} <card.yml>; release with npm run handoff -- gate or done`);
    // A branch that never had the folder may already carry a 🚦 card (#4507): init would push and void it too.
    throw new HandoffError(`no ${rel} on this branch: run npm run handoff -- init; or, if the PR already has its 🚦 card, write the record from a card file instead (no push): npm run card -- --living ${pr || '<PR>'} <card.yml>`);
  }
  return { file, text: fs.readFileSync(file, 'utf8') };
}

function opt(args, name) {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  if (!v || v.startsWith('--')) throw new HandoffError(`${name} needs a value`, 64);
  return v;
}

function actorLine(env) {
  const relay = require('./relay-core');
  const a = relay.resolveActor(env, relay.loadRoster());
  return `${a.status === 'ok' ? a.name : 'unsigned (LATTICE_ACTOR not set)'} · ${relay.sessionId(env) || 'session_unknown'}`;
}

function prFor(branch, api) {
  const relay = require('./relay-core');
  const pr = relay.prForBranch(api, branch);
  return pr ? pr.number : null;
}

/** Rewrite HANDOFF.md for a checkpoint or a handoff, commit it, and (unless local) push and post the record. */
function save({ cwd, env, api, out, pct, local, state, reason, taker }) {
  const { file, text } = readOwn(cwd);
  const branch = currentBranch(cwd);
  const updates = { owner: actorLine(env), updated: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), state, reason: reason || null, taker: taker || null };
  if (pct) updates.checkpoint = `${pct}% (${env.LATTICE_ACTOR || 'unknown'})`;
  if (!local) {
    const pr = prFor(branch, api);
    if (pr) updates.pr = pr;
  }
  const next = setMeta(text, updates);
  const problems = shapeProblems(parseHandoff(next));
  if (problems.length) throw new HandoffError(`HANDOFF.md is not ready to save:\n  - ${problems.join('\n  - ')}`);
  fs.writeFileSync(file, next);
  const rel = path.relative(cwd, file);
  git(['add', '--', path.dirname(rel)], { cwd });
  const relayMod = require('./relay-core');
  const actor = relayMod.resolveActor(env, relayMod.loadRoster());
  const trailers = [actor.status === 'ok' ? `Relay-Actor: ${actor.name}` : null, relayMod.sessionId(env) ? `Claude-Session: https://claude.ai/code/${relayMod.sessionId(env)}` : null].filter(Boolean);
  const subject = state === 'handed off' ? `handoff: ${reason}` : `handoff: checkpoint${pct ? ` ${pct}%` : ''}`;
  const folder = path.dirname(rel);
  const staged = git(['diff', '--cached', '--name-only', '--', folder], { cwd }).trim();
  if (staged) {
    // Only the folder: other staged work never rides in a handoff commit.
    const r = spawnSync('git', ['commit', '-q', '-m', `chore(handoff): ${subject.replace(/^handoff: /, '')}\n\n${trailers.join('\n')}`, '--', folder], { cwd, stdio: 'inherit' });
    if (r.status !== 0) throw new HandoffError('the handoff commit failed; read the hook output above, fix its cause, and run again (never --no-verify, HARD RULE #14)', 3);
    out(`handoff: committed ${rel} (${subject})`);
  }
  if (local) return 0;
  const push = spawnSync('git', ['push', '-u', 'origin', branch], { cwd, stdio: 'inherit' });
  if (push.status !== 0) throw new HandoffError('the push was rejected: run npm run baton -- status; a rejected push means someone else may hold the baton (relay.md §Relay rule 4)', 3);
  return record({ cwd, env, api, out });
}

/** Post the living record for the current branch's PR from HANDOFF.md. */
function record({ cwd, env, api, out, pr: given = null, note = null }) {
  const relay = require('./relay-core');
  const { renderCard } = require('./agent-card');
  const { loadDesks, loadProject } = require('./fleet-meta');
  const { file, text } = readOwn(cwd, { pr: given });
  const parsed = parseHandoff(text);
  const branch = currentBranch(cwd);
  const pr = given || prFor(branch, api);
  if (!pr) throw new HandoffError(`no open PR for ${branch}: open it as a draft first (relay.md §Relay rule 6)`);
  const card = recordCard(parsed);
  const result = renderCard(card, { desks: loadDesks(), ...loadProject() });
  if (!result.ok) throw new HandoffError(`the 🎯 card from HANDOFF.md is not valid:\n  - ${result.errors.join('\n  - ')}`);
  const rel = path.relative(cwd, file);
  const head = git(['rev-parse', 'HEAD'], { cwd }).trim();
  const blob = git(['rev-parse', `${head}:${rel}`], { cwd, allowFail: true })?.trim() || 'not committed';
  const url = `https://github.com/${relay.REPO}/blob/${head}/${rel}`;
  const actor = relay.resolveActor(env, relay.loadRoster());
  const sign = actor.status === 'ok' ? relay.signature(actor.name, relay.sessionId(env)) : null;
  const { url: at, created } = relay.postLiving({
    pr,
    card,
    extra: recordExtra(parsed),
    cardText: result.text,
    signatureLine: sign,
    holderName: actor.status === 'ok' ? actor.name : null,
    env,
    api,
    lines: recordLines(parsed.meta, { url, blob, note }),
  });
  out(`handoff: living record ${created ? 'created' : 'updated'}: ${at}`);
  return 0;
}

/**
 * The saved session reads in `dir`: `sessions-N.json` pages and `session_<id>.json` reads. Nothing else is
 * read, so a plan written into the same folder (`--json > dir/plan.json`, which the shell creates empty
 * first) cannot break the next run.
 */
function readSessionsDir(dir) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => /^sessions-\d+\.json$/.test(f) || /^session_[A-Za-z0-9]+\.json$/.test(f))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const pages = [];
  const reads = {};
  for (const f of files) {
    const json = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const inner = json?.ccr || json;
    if (/^sessions-\d+\.json$/.test(f)) pages.push(json);
    else if (inner?.id) reads[inner.id] = json;
  }
  return { pages, reads };
}

function run(argv, { cwd = ROOT, env = process.env, api = require('./relay-core').ghApi, out = console.log, err = console.error } = {}) {
  const [verb, ...args] = argv;
  try {
    if (verb === 'init') {
      const branch = currentBranch(cwd);
      const file = handoffPath(cwd, branch);
      if (fs.existsSync(file)) throw new HandoffError(`${path.relative(cwd, file)} exists; a line of work keeps one handoff, rewritten in place`);
      const existing = committedFiles(cwd).map((f) => f.path.split('/')[1]);
      if (existing.length) throw new HandoffError(`${DIR}/${existing[0]}/ is already on this branch; one folder per branch`);
      const desk = opt(args, '--desk') || 'none';
      const role = opt(args, '--role') || (desk !== 'none' ? 'desk' : 'worker');
      const meta = {
        title: opt(args, '--title') || '<the session title, exact, with its emoji>',
        owner: actorLine(env),
        branch,
        pr: 'none yet',
        role,
        desk,
        tags: [...new Set([...(opt(args, '--tags') || '').split(',').map((t) => t.trim()).filter(Boolean), ...(desk !== 'none' ? [`desk:${desk}`] : [])])],
        line: opt(args, '--line') || slugFor(branch),
        state: 'working',
        updated: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
        budget: '0 agent runs (Opus)',
        goal: '<one line>',
        waits_on: 'none',
        unblocks: 'none',
      };
      // The skeleton's placeholders are allowed here; checkpoint refuses them until they are filled in.
      const problems = shapeProblems(parseHandoff(skeleton(meta))).filter((p) => !p.includes('still the placeholder'));
      if (problems.length) throw new HandoffError(problems.join('\n'));
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, skeleton(meta));
      out(`handoff: wrote ${path.relative(cwd, file)}; fill in title, goal and Next steps, then npm run checkpoint`);
      return 0;
    }
    if (verb === 'checkpoint') {
      const pct = args.find((a) => /^(25|50|75|90|97)$/.test(a));
      return save({ cwd, env, api, out, pct, local: args.includes('--local'), state: 'working' });
    }
    if (REASONS.includes(verb)) {
      const flags = verb === 'usage' ? ['--pause'] : verb === 'gate' ? ['--gate'] : [];
      const release = () => spawnSync(process.execPath, [path.join(__dirname, 'baton.js'), 'release', ...flags], { cwd, env, stdio: 'inherit' }).status ?? 3;
      // After `close` the folder is gone and the head is the one the 🚦 card names: a push would void it. So
      // `gate` and `done` then only release; the record keeps the last generated summary (relay.md rule 7).
      if (!fs.existsSync(handoffPath(cwd)) && (verb === 'gate' || verb === 'done')) {
        out(`handoff: ${DIR}/ is closed on this branch, so ${verb} releases the baton only (no push, no new head)`);
        return release();
      }
      const code = save({ cwd, env, api, out, local: false, state: 'handed off', reason: verb, taker: opt(args, '--taker') || (verb === 'person' ? 'a colleague, by npm run handoff -- restore' : null) });
      if (code !== 0) return code;
      return release();
    }
    if (verb === 'record') return record({ cwd, env, api, out, pr: Number(args.find((a) => /^\d+$/.test(a))) || null, note: opt(args, '--note') || null });
    if (verb === 'check') {
      const { errors, notices } = handoffProblems({ cwd, env, check: true });
      for (const n of notices) out(`notice: ${n}`);
      for (const e of errors) err(`✗ ${e}`);
      if (!errors.length) out('handoff: check OK');
      return errors.length ? 1 : 0;
    }
    if (verb === 'close') {
      const { file, text } = readOwn(cwd);
      const parsed = parseHandoff(text);
      const folder = path.dirname(path.relative(cwd, file));
      const since = committedFiles(cwd).filter((f) => /\/since-[^/]+\.md$/.test(f.path));
      if (since.length) throw new HandoffError(`fold ${since.map((f) => f.path).join(', ')} into HANDOFF.md and delete it first`);
      const head = git(['rev-parse', 'HEAD'], { cwd }).trim();
      out(`handoff: closing ${folder}/ at ${head.slice(0, 7)}. Before the merge ask, keep what matters:`);
      for (const q of openQuestions(parsed.sections)) out(`  open question → followups.d/, an issue or a decision note: ${q}`);
      for (const s of parseSteps(parsed.sections['Next steps, in order'])) out(`  next step not done here → followups.d/: ${s.title}`);
      for (const g of (parsed.sections['Gotchas met'] || '').split('\n').filter((l) => /^- /.test(l))) {
        const ref = /engineering\/gotchas\/[\w.-]+\.md/.exec(g)?.[0];
        if (ref && !fs.existsSync(path.join(cwd, ref))) out(`  gotcha pointer does not resolve: ${ref}`);
        else if (!ref) out(`  branch-only trap; make it an engineering/gotchas/ entry if it outlives this branch: ${g.slice(2)}`);
      }
      out(`  permalink to the folder: https://github.com/${require('./relay-core').REPO}/tree/${head}/${folder}`);
      git(['rm', '-r', '-q', '--', folder], { cwd });
      out(`handoff: removed ${folder}/ from the index; commit it as the last commit before the merge ask.`);
      return 0;
    }
    if (verb === 'restore') {
      const dir = opt(args, '--sessions');
      if (!dir) throw new HandoffError('restore needs --sessions <dir>: your own list_sessions pages saved as sessions-1.json, sessions-2.json …, plus a <session id>.json get_session read for each session the plan asks for', 64);
      const relay = require('./relay-core');
      const login = relay.authLogin(api);
      const pulls = api('GET', `repos/${relay.REPO}/pulls?state=open&per_page=100`, { paginate: true });
      const handoffs = [];
      for (const p of pulls) {
        const c = relay.livingComment(api, p.number, login);
        const rec = c && parseRecord(c.body);
        if (!rec) continue;
        rec.holder = relay.parseLiving(c.body)?.session || '';
        handoffs.push({ pr: p.number, branch: p.head.ref, url: p.html_url, record: rec, tip: p.head.sha });
      }
      const all = args.includes('--all');
      const { pages, reads } = readSessionsDir(dir);
      const judged = judgePages(pages, restoreReads(restoreCandidates(handoffs, all).candidates), reads);
      // A brief is fetched only for a handoff the plan creates; a closed folder's 404 becomes a skip line.
      const brief = (h) => {
        const file = api('GET', `repos/${relay.REPO}/contents/${DIR}/${slugFor(h.branch)}/HANDOFF.md?ref=${encodeURIComponent(h.branch)}`);
        return Buffer.from(file.content || '', 'base64').toString('utf8');
      };
      const plan = restorePlan({ handoffs, pages: judged, all, brief });
      if (args.includes('--json')) {
        out(JSON.stringify(plan, null, 2));
        return plan.need.length ? 1 : 0;
      }
      if (plan.need.length) {
        out('handoff: restore needs these reads first (save each into the --sessions folder, then run again):');
        for (const n of plan.need) out(`  - ${n}`);
        return 1;
      }
      for (const s of plan.skip) out(`skip: ${s}`);
      for (const c of plan.create) out(`create: #${c.pr} "${c.title}" on ${c.source_revision} (tags: ${c.tags.join(', ') || 'none'})`);
      out(`handoff: ${plan.create.length} to create. Run again with --json and pass each entry to create_session (title, tags, source_url, source_revision, prompt).`);
      return 0;
    }
    throw new HandoffError(`give a verb: init, checkpoint, ${REASONS.join(', ')}, record, check, close or restore`, 64);
  } catch (e) {
    err(`handoff: ${e.message}`);
    return e instanceof HandoffError ? e.code : e.code === 64 ? 64 : 3;
  }
}

module.exports = {
  DIR, REASONS, STATES, ROLES, SUBFOLDERS, REQUIRED, SECTIONS, FILE_CAP, FOLDER_CAP,
  HandoffError, slugFor, parseHandoff, renderFrontMatter, setMeta, skeleton, parseSteps, shapeProblems,
  scanSecrets, folderProblems, committedFiles, freshness, handoffProblems, recordCard, recordLines,
  handoffPath, openQuestions, parseRecord, deskConflict, restoreCandidates, restoreReads, restorePlan, recordExtra, readSessionsDir, run,
};

if (require.main === module) {
  const argv = process.argv.slice(2);
  // `npm run checkpoint` runs this file with the verb already in place.
  process.exit(run(argv));
}

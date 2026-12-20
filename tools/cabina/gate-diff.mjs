#!/usr/bin/env node
/**
 * Differential fuzz of the owner merge gate (cabina-core K2, issue #4058): run the gate as it is on a git
 * ref (default origin/main) and a candidate gate (default the working tree's generated one) on the same
 * seeded random inputs, and fail on the first answer that differs. "Differs" is strict: every exported
 * decision must give the same value, messages included, with one exception: where the base lets a change
 * to tools/cabina/ or the generator through afk, the candidate may refuse it (K2 put them on AFK_NEVER), never
 * the reverse; and, since the owner's "merge context + reader" rule (2026-12-18), a refusal the candidate
 * names as held for the AI reader where the base refuses too (`readerOnly`). Use it on any change to tools/cabina/ that claims to keep behavior; it reads the committed
 * gate, so run `npm run build` first (build:check fails on a stale one anyway).
 *
 * What it feeds both: random owner messages built from the gate's own vocabulary (verbs, PR numbers,
 * stops, hedges, conditions, group words, afk/back, quotes, questions) to namedPrs, groupApprovals,
 * revocations and answerStop; random session records (typed, queued, relayed and subagent rows, merge
 * questions with picks, refusals and errors, pre-filled answers, equal and missing times) to
 * mergeQuestions, ownerTexts, approvals, approvedAt, wordsFor, afkEvent and afkSince; and random hook calls,
 * event ids, push times (or a GitHub failure) and 🚦 cards to decide and armDecision.
 *
 * Usage:
 *   node tools/cabina/gate-diff.mjs [--base origin/main] [--candidate <file>] [--seed N] [--cases N]
 * Exit codes: 0 every answer the same · 1 an answer differs (the case is printed) · 2 cannot load a gate.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GATE = '.claude/hooks/owner-merge-gate.mjs';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};

/** A seeded PRNG (mulberry32), so a failing case can be replayed with its seed. */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PRS = [4101, 4102, 4103];
/** Changed paths for the card's file list: one per AFK_NEVER entry, and ordinary ones. */
const AFK_PATHS = ['tools/x.js', 'README.md', 'engineering/notes.md', 'lib/export/pdf.js', 'lib/cli/run.js', 'lib/fonts/a.js', '.github/workflows/ci.yml', '.claude/settings.json', 'lefthook.yml', 'tools/arm-batch-core.mjs', 'tools/merge-order.mjs', 'tools/revert.mjs', 'tools/card.js', 'tools/baton.js', 'engineering/workflow/merging.md', 'engineering/hard-rules.md', 'engineering/roles/x.md', 'CLAUDE.md', 'lib/core/sanitize-html.js', 'lib/components/a/a.js', 'palettes/a/a.css', 'img/a.png', 'docs/package.json', 'package-lock.json', 'tools/cabina/core/words.mjs', 'tools/build-merge-gate.mjs'];
/** Paths K2 added to afk's never-list: the only answers allowed to differ, and only toward a refusal. */
const NEW_NEVER = /tools\/(cabina\/|build-merge-gate\.mjs)/;
/** The reader's hold in a refusal, and the two refusals it may stand in for (not approved; stopped since). */
const READER_HOLD = /^held: borderline stop word, ask the owner: "[^"]*"/;
const PLAIN_REFUSAL = /^(?:the owner's word \S+(?:, \S+)* does not approve #(?:\d+|NaN), or a later stop took it back|the owner has not said "merge #(?:\d+|NaN)" in this session, or stopped it since)/;
/**
 * Whether the only difference is the reader hold. In a refusal (`armDecision merge`, `decide`): the base
 * gives the plain "not approved, or stopped since" refusal, the candidate the reader's hold in its place,
 * and whatever follows (the hint naming live events, afk's note) is the same. In `ownerTexts`: the
 * candidate's typed texts carry a stop that holds every merge, names sentences for the reader and names
 * no PR, group or kept PR, and nothing else differs.
 */
function readerOnly(label, a, b) {
  if (/^(?:armDecision merge|decide)$/.test(label)) {
    if (!a.startsWith('"') || !b.startsWith('"')) return false;
    const [x, y] = [JSON.parse(a), JSON.parse(b)];
    return PLAIN_REFUSAL.test(x) && READER_HOLD.test(y) && x.replace(PLAIN_REFUSAL, '') === y.replace(READER_HOLD, '');
  }
  if (label !== 'ownerTexts') return false;
  const [x, y] = [JSON.parse(a), JSON.parse(b)];
  if (!Array.isArray(x) || !Array.isArray(y) || x.length !== y.length) return false;
  return y.every((o, i) => {
    if (JSON.stringify(o) === JSON.stringify(x[i])) return true;
    const { stop, ...rest } = o;
    const none = (v) => Array.isArray(v?.set) && !v.set.length;
    return o.typed && !x[i].stop && stop?.all === true && stop.group === false && none(stop.prs) && none(stop.keep) && stop.borderline?.length > 0 && JSON.stringify(rest) === JSON.stringify(x[i]);
  });
}
const LEADS = ['', '', 'ok ', 'yes, ', 'go ahead and ', 'please ', 'maybe ', 'actually ', 'no wait, ', 'I said ', 'why did you ', 'should we ', 'the bot said '];
const VERBS = ['merge', 'merge', 'merger', 'ship', 'land', 'revert', "don't merge", 'hold', 'stop', 'cancel', 'skip', 'not'];
const OBJECTS = ['#4101', '4102', '#4103', '#4101, #4102', '#4101 and 4103', '#4101 # #4102', 'PR #4102', ': #4103', 'all', 'them', 'it', 'everything', 'all very high', 'the high ones', 'only high', 'all except #4102', 'all but high', '2026-12-05', 'everything except #4101'];
const TAILS = ['', '', '', '.', '!', '?', ' later', ' once CI is green', ' now', ' please', ', it fixes the export', ' jk', ' - thanks', ', hold #4103', ', not #4102', ' tomorrow', ' asap'];
const WHOLE = ['afk', 'going afk', "i'm afk now", 'back', "ok I'm back", 'stop', 'not yet', 'hold everything', 'stop all merges except #4101', 'hang on', 'nvm', 'all', 'very high', 'high', 'yes all', 'all of them', 'None yet', "don't merge them", 'looks good. wait.', '#4102 is not ready', 'merge #4101\nmerge #4102', 'reply `merge #4101`', '"merge #4102"', '> merge #4103', '```\nmerge #4101\n```', 'afk?', 'afk. back', 'merge #4101. afk'];

const pick = (r, xs) => xs[Math.floor(r() * xs.length)];

function message(r) {
  if (r() < 0.35) return pick(r, WHOLE);
  const n = 1 + Math.floor(r() * 2);
  const parts = [];
  for (let i = 0; i < n; i++) parts.push(`${pick(r, LEADS)}${pick(r, VERBS)} ${pick(r, OBJECTS)}${pick(r, TAILS)}`);
  return parts.join(r() < 0.5 ? ' ' : '\n');
}

function question(r) {
  const prs = PRS.filter(() => r() < 0.7);
  const levels = ['VERY HIGH', 'HIGH', 'MEDIUM', 'LOW'];
  const options = prs.map((pr) => ({ label: `merge #${pr} ${pick(r, ['phone layout', 'fix the hold gate', 'later builds', 'export'])}`, description: `card ${pick(r, levels)}` }));
  if (r() < 0.4) options.push({ label: 'None yet', description: '' });
  if (r() < 0.2) options.push({ label: `revert #${pick(r, PRS)}`, description: '' });
  const text = pick(r, ['Which PRs should merge?', 'Which PRs should merge? (round 2)', `Merge #${pick(r, PRS)}?`, 'Good to go?', 'Dropping it after the merge breaks saving.', `#${pick(r, PRS)} needs a check. Merge it?`]);
  return { question: text, header: pick(r, ['Merge', 'Hold', '']), options, multiSelect: true };
}

function answerFor(r, q) {
  const labels = q.options.map((o) => o.label);
  const chosen = labels.filter(() => r() < 0.4);
  if (r() < 0.35) chosen.push(message(r));
  if (r() < 0.15) chosen.push(pick(r, ['Hold for iPhone check', 'Not now', 'I want to check first, so not yet', 'No', "i don't understand", 'hold, but merge #4101']));
  return chosen.join(', ') || pick(r, labels.concat(['None yet']));
}

/** One random session record, oldest first. */
function record(r) {
  const rows = [];
  let t = Date.parse('2026-12-13T00:00:00Z');
  let id = 0;
  const uuid = () => `e${++id}`;
  const time = () => {
    if (r() < 0.05) return undefined;
    if (r() > 0.1) t += Math.floor(r() * 120_000);
    return new Date(t).toISOString();
  };
  const n = 1 + Math.floor(r() * 9);
  // About a third of records end in a plain typed word for one PR, so the allow side is sampled too.
  const tail = r() < 0.35 ? `${pick(r, ['merge', 'ship', 'land', 'revert'])} #${pick(r, PRS)}` : null;
  for (let i = 0; i < n; i++) {
    const x = r();
    const sidechain = r() < 0.15;
    if (x < 0.35) rows.push({ type: 'user', origin: { kind: r() < 0.85 ? 'human' : pick(r, ['peer', 'channel']) }, timestamp: time(), uuid: uuid(), isSidechain: sidechain, message: { content: r() < 0.5 ? message(r) : [{ type: 'text', text: message(r) }] } });
    else if (x < 0.45) rows.push({ type: 'attachment', timestamp: time(), uuid: uuid(), attachment: { type: 'queued_command', prompt: message(r), origin: r() < 0.8 ? undefined : { kind: pick(r, ['human', 'peer']) }, commandMode: r() < 0.1 ? 'task-notification' : 'prompt' } });
    else if (x < 0.55) rows.push({ type: 'user', timestamp: time(), uuid: uuid(), message: { content: message(r) } });
    else if (x < 0.62) rows.push({ type: 'assistant', timestamp: time(), uuid: uuid(), isSidechain: sidechain, message: { content: [{ type: 'text', text: pick(r, ['Done.', 'Merge it?', 'Shall I go on?', 'Card posted.']) }] } });
    else {
      const qid = `toolu_${i}`;
      const q = question(r);
      const prefilled = r() < 0.1;
      rows.push({ type: 'assistant', timestamp: time(), uuid: uuid(), isSidechain: sidechain, message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', id: qid, input: { questions: [q], ...(prefilled ? { answers: { [q.question]: 'merge #4101' } } : {}) } }] } });
      if (r() < 0.85) {
        const denied = r() < 0.08;
        rows.push({
          type: 'user',
          timestamp: time(),
          uuid: uuid(),
          isSidechain: r() < 0.05,
          ...(denied ? { permissionDecision: { decision: 'deny' } } : {}),
          toolUseResult: { answers: { [q.question]: answerFor(r, q) }, questions: r() < 0.5 ? [q] : [] },
          message: { content: [{ type: 'tool_result', tool_use_id: qid, is_error: r() < 0.05 }] },
        });
      }
    }
  }
  if (tail) rows.push({ type: 'user', origin: { kind: 'human' }, timestamp: time(), uuid: uuid(), message: { content: tail } });
  return { rows, end: t };
}

function card(r, pr, head) {
  if (r() < 0.15) return { bot: false, head, author: 'saden1', comments: [], files: [] };
  const body = [`🚦 Pre-merge — #${pr} thing`, 'BOTTOM LINE', '  pick', `    ${pick(r, ['MERGE: ok', 'HOLD'])}`, '  confidence', `    ${pick(r, ['VERY HIGH', 'HIGH · limited by x'])}`, '  graded by', `    ${pick(r, ['checker agent', 'self'])}`, r() < 0.8 ? `head ${head.slice(0, 7)}` : 'head 0000000'].join('\n');
  const at = '2026-12-13T00:00:00Z';
  return {
    bot: r() < 0.05,
    head,
    author: r() < 0.9 ? 'saden1' : 'someone',
    comments: [{ body, author: r() < 0.9 ? 'saden1' : 'bot', createdAt: at, updatedAt: r() < 0.9 ? at : '2026-12-13T01:00:00Z' }],
    files: [
      r() < 0.2
        ? { filename: 'tools/x.js', previous_filename: pick(r, AFK_PATHS) }
        : { filename: pick(r, AFK_PATHS) },
    ],
    filesIncomplete: r() < 0.05,
  };
}

/** A value both gates can be compared on: Sets sorted, NaN and errors spelled out. */
function canon(v) {
  return JSON.stringify(v, (_k, x) => {
    if (x instanceof Set) return { set: [...x].sort() };
    if (typeof x === 'number' && Number.isNaN(x)) return 'NaN';
    if (x === Number.POSITIVE_INFINITY || x === Number.NEGATIVE_INFINITY) return String(x);
    if (x === undefined) return 'undefined';
    return x;
  });
}

const run = (fn) => {
  try {
    return canon(fn());
  } catch (err) {
    return `THROWS ${err.message}`;
  }
};

async function load(file) {
  return import(`${pathToFileURL(file).href}?${Date.now()}`);
}

async function main() {
  const base = arg('--base', 'origin/main');
  const seed = Number(arg('--seed', '20261213'));
  const cases = Number(arg('--cases', '20000'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-diff-'));
  const baseFile = path.join(dir, 'base.mjs');
  const shown = spawnSync('git', ['-C', ROOT, 'show', `${base}:${GATE}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (shown.status !== 0 || !shown.stdout) {
    console.error(`gate-diff: cannot read ${GATE} at ${base}: ${shown.stderr.trim()}`);
    process.exit(2);
  }
  fs.writeFileSync(baseFile, shown.stdout);
  const candFile = path.join(dir, 'candidate.mjs');
  fs.copyFileSync(path.resolve(arg('--candidate', path.join(ROOT, GATE))), candFile);
  const [A, B] = [await load(baseFile), await load(candFile)];
  fs.rmSync(dir, { recursive: true, force: true });

  const r = rng(seed);
  const tally = { stricter: 0, reader: 0, checks: 0, approvals: 0, arms: 0, refusals: 0, afk: 0 };
  const same = (label, f, input) => {
    tally.checks++;
    const [a, b] = [run(() => f(A)), run(() => f(B))];
    // The one intended change: afk never merges the core, its adapters or the generator (K2 adds them to
    // AFK_NEVER). Where the base lets such a change through, the candidate may refuse it, never the reverse.
    if (a !== b && (a === '""' || a === '"null"' || a === 'null') && NEW_NEVER.test(b)) {
      tally.stricter++;
      return b;
    }
    // The second intended change (owner, 2026-12-18, event a062120f: "A: merge context + reader"): a typed
    // stop that names no PR, outside a merge context, still holds but goes to the AI reader. So where the
    // base refuses, the candidate may refuse with the reader's "held: borderline …", and a typed text may
    // carry that hold as its `stop`; every approval, afk answer and arm stays the same.
    if (a !== b && readerOnly(label, a, b)) {
      tally.reader++;
      return a;
    }
    if (a !== b) {
      console.error(`gate-diff: ${label} differs (seed ${seed})\n  input: ${canon(input)}\n  base:      ${a}\n  candidate: ${b}`);
      process.exit(1);
    }
    return a;
  };
  for (let i = 0; i < cases; i++) {
    const text = message(r);
    same('namedPrs', (g) => g.namedPrs(text), text);
    same('namedPrs revert', (g) => g.namedPrs(text, g.REVERT_WORD), text);
    same('groupApprovals', (g) => g.groupApprovals(text), text);
    same('revocations', (g) => g.revocations(text), text);
    const q = question(r);
    const a = answerFor(r, q);
    const qArg = r() < 0.8 ? q : q.question;
    same('answerStop', (g) => g.answerStop(qArg, a), { q: qArg, a });

    const { rows, end } = record(r);
    const now = end + Math.floor(r() * 20 * 3_600_000);
    same('mergeQuestions', (g) => g.mergeQuestions(rows), rows);
    same('ownerTexts', (g) => g.ownerTexts(rows), rows);
    same('afkEvent', (g) => g.afkEvent(rows, now), rows);
    if (same('afkSince', (g) => g.afkSince(rows, now), rows) !== 'null') tally.afk++;
    const pr = pick(r, PRS);
    const head = `${pick(r, ['abcdef1', '1234567'])}${'0'.repeat(33)}`;
    const edge = r();
    const pushed = edge < 0.05 ? Number.NaN : edge < 0.25 ? end + pick(r, [-1, 0, 1]) : end - 60_000 + Math.floor(r() * 120_000);
    const fails = r() < 0.05;
    const pushedAt = () => {
      if (fails) throw new Error('HTTP 502');
      return pushed;
    };
    const facts = card(r, pr, head);
    const newestCard = () => facts;
    for (const kind of ['merge', 'revert']) {
      if (same(`approvals ${kind}`, (g) => g.approvals(rows, pr, kind), { rows, pr }) !== '[]') tally.approvals++;
      same(`approvedAt ${kind}`, (g) => g.approvedAt(rows, pr, kind), { rows, pr });
      const ids = rows.map((x) => x.uuid).filter((u) => u && r() < 0.4);
      const words = r() < 0.1 ? [] : r() < 0.1 ? ['bogus'] : ids;
      const call = { rows: r() < 0.03 ? null : rows, pr, words, kind, pushedAt, newestCard, now, repo: r() < 0.03 ? 'x/y' : undefined };
      const verdict = same(`armDecision ${kind}`, (g) => g.armDecision(call), { ...call, pushed, fails, facts });
      if (verdict === '""') tally.arms++;
      else tally.refusals++;
    }
    same('wordsFor', (g) => g.wordsFor(rows, pr, now), { rows, pr });
    const tool = pick(r, ['mcp__github__merge_pull_request', 'mcp__github__enable_pr_auto_merge', 'mcp__x-github__merge_pull_request', 'Bash', 'Read']);
    const input = {
      tool_name: tool,
      tool_input:
        tool === 'Bash'
          ? { command: pick(r, ['node tools/arm-batch.mjs --arm --word e1 4101', 'cd x && node tools/revert.mjs 4101 --arm', 'git commit -m "node tools/arm-batch.mjs --arm"', 'timeout 60 node --no-warnings tools/arm-batch.mjs --arm', 'sudo node tools/arm-batch.mjs --arm', 'FOO=1 nohup nice -n 5 node tools/revert.mjs 4101 --arm --word e2', '(node ./tools/arm-batch.mjs 4101 --arm)', 'echo hi | node tools/arm-batch.mjs --arm', 'node tools/arm-batch.mjs 4101']) }
          : r() < 0.05
            ? undefined
            : { ...(r() < 0.85 ? { owner: r() < 0.9 ? 'Laticent' : 'other', repo: 'lattice' } : {}), [pick(r, ['pullNumber', 'pullNumber', 'pull_number', 'number'])]: r() < 0.1 ? String(pr) : pr },
      ...(r() < 0.06 ? { agent_id: 'a1' } : r() < 0.06 ? { agent_type: 'general-purpose' } : {}),
    };
    const decideRows = r() < 0.03 ? null : rows;
    same('decide', (g) => g.decide(input, decideRows, pushedAt, newestCard, now), { input, rows: decideRows, pushed, fails, facts, now });
    same('afkPathReason', (g) => g.afkPathReason(facts.files), facts.files);
    same('afkCardReason', (g) => g.afkCardReason(facts, pr), facts);
    same('staleArm', (g) => g.staleArm(input.tool_input?.command), input);
  }
  console.log(`gate-diff: ${cases} cases, ${tally.checks} checks, base ${base} and candidate agree (seed ${seed}); ${tally.approvals} live approvals, ${tally.arms} arms allowed, ${tally.refusals} refused, ${tally.afk} with afk on; ${tally.stricter} stricter answers, each a refusal of a tools/cabina change; ${tally.reader} refusals or stops held for the reader`);
}

main();

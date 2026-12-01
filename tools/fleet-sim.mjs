#!/usr/bin/env node
/**
 * fleet-sim — replay fleet scenarios offline and count what each one costs the owner and the
 * fleet: messages sent, sessions woken, wakes nobody acts on, owner questions and owner
 * keystrokes (the owner's goal, 2026-11-29: "find jank so the fleet scales efficiently").
 *
 * It drives the REAL code: the merge gate's `decide` (.claude/hooks/owner-merge-gate.mjs), the
 * merge-question builder (tools/merge-question.mjs), the eligibility rules (`reasons` in
 * tools/night-eligible.mjs), the card renderer (tools/agent-card.js) and the tag and archive
 * checks (tools/fleet-meta.js). Only GitHub and the session API are stubbed: a PR is an object,
 * a session is a transcript in the shape the harness writes, and a message is an event on a
 * clock. No network, no live sessions and no randomness: every scenario is fixed (HARD RULE #32).
 *
 * The sessions follow the rules as engineering/workflow.md writes them (§Merging, §Desks):
 * a worker posts its 🚦 card and sends `card ready #N <sha>`; the command center merges what
 * auto mode covers, asks about the rest in one question, re-reads each head before it arms,
 * tells the worker `#N merged at <sha>`, and archives it on `done`.
 *
 * What it counts, per scenario:
 *   messages        every send_message
 *   wakes           turns started by anything but the owner typing in that session
 *                   (a message, a webhook, a scheduled check-in)
 *   idleWakes       wakes whose session then had nothing to do
 *   ownerQuestions  AskUserQuestion calls the owner answers, plus each time a session asks
 *                   the owner something again in its own chat
 *   ownerKeystrokes characters the owner types, plus Enter; a question costs one tap per
 *                   option chosen plus one to submit
 * and two kinds of finding: `defect` (the gate refused an approval the owner gave, or allowed
 * one the owner never gave; must stay zero) and `known` (a documented limit the scenario
 * measured, with its cost; each kind has a followups.d/ file, `fleet-sim` in its evidence line).
 *
 * Usage: node tools/fleet-sim.mjs [--json] [--check] [--bless] [--sweep]
 *   (none)  print the table and the findings
 *   --check compare with test/fixtures/fleet-sim-baseline.json: exit 1 when a pace-stable count
 *           moved either way, a pace-sensitive one left its swept range, or a defect appeared;
 *           a pace-sensitive count that moved inside its range prints as informational drift
 *           (test/unit/tools/fleet-sim.test.js runs the same check)
 *   --sweep rerun every scenario with all timings at 0.5x and 1.5x and print what moves: the
 *           numbers are a model, and this shows which ones depend on its assumed timings
 *   --bless rewrite the baseline from runs at every pace; the diff is the record, so explain it
 * Contract: engineering/workflow/fleet.md §🛰️ Fleet board, "Fleet simulator".
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { answerApproves, decide, headMoved, MERGE_NONE } from '../.claude/hooks/owner-merge-gate.mjs';
import { mergeQuestion } from './merge-question.mjs';
import { OWNER_LOGINS, reasons } from './night-eligible.mjs';

const require = createRequire(import.meta.url);
const { renderCard } = require('./agent-card.js');
const { archiveVerdict, checkFleet, loadPlainWords } = require('./fleet-meta.js');
// The plain-words list npm run card holds every 🚦 card to (tools/plain-words.js), so a simulated card passes the same check.
const PLAIN_WORDS = loadPlainWords();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BASELINE = path.join(ROOT, 'test', 'fixtures', 'fleet-sim-baseline.json');
const METRICS = ['messages', 'wakes', 'idleWakes', 'ownerQuestions', 'ownerKeystrokes'];
const REPO = 'Laticent/lattice';
const OWNER = OWNER_LOGINS[0];
const T0 = Date.parse('2026-11-29T20:00:00Z');
const MIN = 60_000;
/** How long one turn of each role takes, in minutes; the owner answers a question in OWNER_REPLY. */
const TURN = { cc: 6, desk: 20, worker: 8, night: 30, merge: 6, flaky: 10 };
const OWNER_REPLY = 4;
/** The command center's scheduled check-in (`/fleet`), and how long the queue takes to land a PR. */
const CHECKIN = 60;
const QUEUE = 12;
const NON_VISUAL = ['tools/fleet-sim-target.mjs', 'test/unit/tools/fleet-sim-target.test.js', '.changeset/fleet-sim-target.md'];
const VISUAL = ['lib/components/statement/hero/hero.css', '.changeset/hero.md'];

const human = (text, at) => ({ type: 'user', origin: { kind: 'human' }, message: { content: text }, timestamp: at });
/**
 * What a send_message looks like in the receiving transcript, as read in a real session on
 * 2026-11-29: an idle session wakes on a `user` row marked `fromAnotherSession` with no `origin`;
 * a busy one gets a queued notice (`origin.kind: task-notification`) that points at
 * ReadNotifications and never carries the message text.
 */
const crossWake = (text, at) => ({ type: 'user', isMeta: true, promptSource: 'system', fromAnotherSession: true, message: { content: `<cross-session-message from-session="sim">\n${text}\n</cross-session-message>` }, timestamp: at });
const NOTICE = '<task-notification>\n<task-type>queued-remote-notifications</task-type>\n<status>pending</status>\n<summary>1 unread notification (message from another Claude session: 1)</summary>\n</task-notification>';
const crossQueued = (_text, at) => ({ type: 'attachment', attachment: { type: 'queued_command', commandMode: 'task-notification', origin: { kind: 'task-notification', producer: 'session-task' }, prompt: NOTICE }, timestamp: at });
const ownerQueued = (text, at) => ({ type: 'attachment', attachment: { type: 'queued_command', prompt: text, origin: { kind: 'human' } }, timestamp: at });
const command = (name) => `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>`;

/** One simulated fleet: sessions, PRs, a clock and the counters. */
class Fleet {
  constructor(name, { auto = false, gate = decide, pace = 1 } = {}) {
    this.name = name;
    this.gate = gate;
    /** Every turn, check-in, queue and owner-reply length times this (the sensitivity sweep). */
    this.pace = pace;
    this.now = T0;
    this.events = [];
    this.seq = 0;
    this.sessions = new Map();
    this.prs = new Map();
    this.m = Object.fromEntries(METRICS.map((k) => [k, 0]));
    this.findings = [];
    this.shas = 0;
    this.asks = 0;
    this.cc = this.add({ id: 'session_cc', title: '🛰️ Command Center · 2026-11-29', tags: ['command-center', 'ui:pinned', 'area:fleet'], role: 'cc' });
    this.cc.state = { auto: false, night: false, asked: new Map(), told: new Set(), morning: [] };
    this.type(this.cc, command('fleet'));
    if (auto) this.type(this.cc, 'auto on');
    this.at(T0 + CHECKIN * this.pace * MIN, () => this.checkin());
  }

  iso(t = this.now) {
    return new Date(t).toISOString();
  }
  sha() {
    this.shas += 1;
    return createHash('sha1').update(`${this.name}:${this.shas}`).digest('hex');
  }
  at(time, fn) {
    this.events.push({ time, seq: this.seq++, fn });
  }
  run(until = T0 + 48 * 60 * MIN) {
    while (this.events.length) {
      this.events.sort((a, b) => a.time - b.time || a.seq - b.seq);
      const e = this.events.shift();
      if (e.time > until) break;
      this.now = Math.max(this.now, e.time);
      e.fn();
    }
    return this;
  }
  finding(severity, kind, detail) {
    this.findings.push({ severity, kind, detail });
  }

  // ── sessions ────────────────────────────────────────────────────────────────
  add({ id, title, tags, role, prompt = true }) {
    const s = { id, title, tags: new Set(tags), role, rows: [], busyUntil: 0, queue: [], archived: false, started: prompt, state: {} };
    this.sessions.set(id, s);
    return s;
  }
  busy(s) {
    return s.busyUntil > this.now;
  }
  /** The owner types in a session: a turn of its own, or a queued message while one runs. */
  type(s, text) {
    const slash = /<command-name>(\/[\w-]+)<\/command-name>/.exec(text);
    this.m.ownerKeystrokes += [...(slash ? slash[1] : text)].length + 1;
    const queued = this.busy(s);
    s.rows.push(queued ? ownerQueued(text, this.iso()) : human(text, this.iso()));
    // The command center sees the owner's "auto on" either way; the gate arms auto mode only on
    // one typed as its own turn (§Merging, "Auto mode"), so a queued one is tracked apart.
    if (s === this.cc && /^auto on$/i.test(text)) Object.assign(s.state, { auto: true, autoQueued: queued });
    if (s === this.cc && /^auto off$/i.test(text)) Object.assign(s.state, { auto: false, autoQueued: false });
  }
  /** A send_message: counted, then delivered on the clock. */
  send(from, to, text, data = {}, when = this.now) {
    this.m.messages += 1;
    const msg = { from: from.id, text, ...data };
    this.at(when, () => this.deliver(to, msg));
  }
  /** A send_message as the turn's last step, after the session's other work. */
  sendLast(from, to, text, data = {}) {
    this.send(from, to, text, data, Math.max(this.now, from.busyUntil));
  }
  /** Deliver a message or event: queued into a running turn, or a new turn (a wake). */
  deliver(s, msg, { webhook = false, scheduled = false } = {}) {
    if (s.archived) return this.finding('known', 'message-to-archived', `${msg.text} reached archived ${s.id}`);
    if (!s.started && !webhook) {
      s.started = true;
      s.rows.push(crossWake(msg.text, this.iso()));
      this.m.wakes += 1;
      return this.turn(s, [msg], true);
    }
    if (this.busy(s)) {
      if (!webhook && !scheduled) s.rows.push(crossQueued(msg.text, this.iso()));
      s.queue.push(msg);
      return;
    }
    this.m.wakes += 1;
    if (!webhook && !scheduled) s.rows.push(crossWake(msg.text, this.iso()));
    this.turn(s, [msg], true);
  }
  /** Run one turn: handle each message; a woken turn that does nothing is an idle wake. */
  turn(s, msgs, woke) {
    const start = this.now;
    s.busyUntil = start + TURN[s.role] * this.pace * MIN;
    let acted = false;
    for (const msg of msgs) acted = ROLES[s.role](this, s, msg) || acted;
    if (woke && !acted) {
      this.m.idleWakes += 1;
      this.finding('known', 'idle-wake', `${s.id} woke for "${msgs.map((x) => x.text).join(' / ')}" and had nothing to do`);
    }
    // Messages queued during the turn are handled at its end, inside it (no wake). A turn that
    // grew (a question held it open) drains at its new end.
    const drain = () => {
      if (s.busyUntil > this.now) return this.at(s.busyUntil, drain);
      const more = s.queue.splice(0);
      if (!more.length) return;
      s.busyUntil = this.now + 1;
      for (const msg of more) ROLES[s.role](this, s, msg);
      this.at(s.busyUntil, drain);
    };
    this.at(s.busyUntil, drain);
  }
  /** A GitHub event the session subscribed to (a CI beacon): a wake, never a message. */
  webhook(s, text, data = {}) {
    this.at(this.now, () => this.deliver(s, { text, ...data }, { webhook: true }));
  }
  /** The command center's scheduled check-in; it stops once every worker is archived. */
  checkin() {
    this.deliver(this.cc, { text: 'scheduled check-in', kind: 'checkin' }, { scheduled: true });
    const live = [...this.sessions.values()].some((s) => s.role === 'worker' && !s.archived);
    if (live) this.at(this.now + CHECKIN * this.pace * MIN, () => this.checkin());
  }

  // ── the owner's questions ───────────────────────────────────────────────────
  /**
   * Ask the owner one AskUserQuestion call. `choose(question)` returns the labels the owner
   * picks, or a free-text answer. The answer lands in the transcript as the harness records it.
   */
  ask(s, questions, choose) {
    this.m.ownerQuestions += 1;
    const id = `toolu_${++this.asks}`;
    s.rows.push({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions } }] }, timestamp: this.iso() });
    this.now += OWNER_REPLY * this.pace * MIN;
    s.busyUntil = Math.max(s.busyUntil, this.now + MIN);
    const answers = {};
    for (const q of questions) {
      const picked = choose(q);
      if (Array.isArray(picked)) {
        answers[q.question] = picked.join(', ');
        this.m.ownerKeystrokes += picked.length;
      } else {
        answers[q.question] = picked;
        this.m.ownerKeystrokes += 1 + [...picked].length;
      }
    }
    this.m.ownerKeystrokes += 1;
    const result = { questions, answers };
    s.rows.push({
      type: 'user',
      permissionDecision: { source: 'user_temporary' },
      message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'answered' }] },
      toolUseResult: result,
      timestamp: this.iso(),
    });
    return result;
  }

  // ── GitHub ──────────────────────────────────────────────────────────────────
  /** Open a PR owned by a worker session. */
  pr(number, worker, { title = 'fleet sim target', visual = false, level = 'very high', eject = 0 } = {}) {
    const p = {
      number,
      worker,
      title,
      level,
      eject,
      state: 'open',
      draft: false,
      mergeableState: 'clean',
      headSha: this.sha(),
      files: (visual ? VISUAL : NON_VISUAL).map((f) => ({ filename: f.replace('target', String(number)) })),
      visual,
      labels: [],
      comments: [],
      ci: 'success',
      commits: [`feat(sim): ${title}\n\nClaude-Session: https://claude.ai/code/${worker.id}`],
      armed: null,
    };
    this.prs.set(number, p);
    worker.tags.add(`pr:${number}`);
    worker.state.pr = number;
    return p;
  }
  /** Every fact tools/night-eligible.mjs reads from GitHub, for one PR, from the stub. */
  facts(p, session) {
    return {
      pr: p.number,
      session: session.id,
      state: p.state,
      draft: p.draft,
      mergeableState: p.mergeableState,
      author: OWNER,
      headRepo: REPO,
      headRef: `feat/sim-${p.number}`,
      headSha: p.headSha,
      title: p.title,
      labels: p.labels,
      changedFiles: p.files.length,
      files: p.files,
      breakingFragments: [],
      commitMessages: p.commits,
      checks: [{ name: 'ci', app: 'github-actions', status: 'completed', conclusion: p.ci, startedAt: this.iso() }],
      redOnMain: [],
      comments: p.comments,
    };
  }
  /** The real eligibility rules on the stub's facts: { eligible, reasons }. */
  eligible(p, session) {
    const why = reasons(this.facts(p, session));
    return { eligible: why.length === 0, reasons: why };
  }
  /** The worker's 🚦 card, rendered by the real renderer and posted as the owner's account. */
  postCard(p) {
    const short = p.headSha.slice(0, 7);
    const out = renderCard({
      card: 'pre-merge',
      pr: p.number,
      title: 'sim',
      pick: { verdict: 'merge', why: 'green; nothing left to raise' },
      confidence: { level: p.level, limited_by: p.level === 'very high' ? 'nothing open' : 'a step only the owner can run', graded_by: 'checker agent, against the artifacts' },
      raise_it: p.level === 'very high' ? 'a second live use' : 'run the raise step the checker named',
      raised: p.level === 'very high' ? 'none' : '1 round; stopped at a step for the owner',
      change: { what: p.title, why: 'the scenario needs a PR', how: 'one commit' },
      proof: { ran: `build, lint, npm test; CI green on ${short}`, read_by: 'checker agent', not_run: p.level === 'very high' ? 'a second live use' : 'the raise step', gaps: 'none' },
      risk: { if_wrong: 'one squash to revert', revert: 'git revert', left_behind: 'none' },
    }, { plainWords: PLAIN_WORDS });
    if (!out.ok) throw new Error(`${this.name}: the card renderer refused #${p.number}: ${out.errors.join('; ')}`);
    const t = this.iso();
    p.comments.push({ body: out.text, author: OWNER, createdAt: t, updatedAt: t });
    p.card = { sha: p.headSha, level: p.level };
    p.worker.tags.add(`card:${p.level.replace(' ', '-')}@${short}`);
  }
  /** A new head: CI runs again, the card no longer names it, GitHub's auto-merge turns off. */
  push(p) {
    p.headSha = this.sha();
    p.armed = null;
    p.card = null;
    p.commits.push(`fix(sim): address the ejection\n\nClaude-Session: https://claude.ai/code/${p.worker.id}`);
    for (const t of [...p.worker.tags]) if (t.startsWith('card:')) p.worker.tags.delete(t);
  }
  /**
   * A merge tool call: the REAL gate decides on the session's transcript, with the real
   * eligibility rules as its check. `owner` says whether the owner really approved this PR at
   * this head; a gate answer that disagrees is a defect.
   */
  mergeCall(s, p, owner) {
    const verdict = this.gate(s.rows, p.number, () => this.eligible(p, s), this.now);
    if (owner !== undefined && verdict.allow !== owner) {
      this.finding('defect', verdict.allow ? 'approval-never-given' : 'valid-approval-refused', `#${p.number} in ${s.id}: ${verdict.reason}`);
    }
    if (!verdict.allow) return false;
    p.armed = { sha: p.headSha, by: s.id };
    this.at(this.now + QUEUE * this.pace * MIN, () => this.land(p));
    return true;
  }
  land(p) {
    if (!p.armed || p.armed.sha !== p.headSha || p.state !== 'open') return;
    if (p.eject > 0) {
      p.eject -= 1;
      p.armed = null;
      p.ejected = true;
      return;
    }
    p.state = 'merged';
    p.mergedSha = this.sha();
    for (const t of [...p.worker.tags]) if (t.startsWith('card:')) p.worker.tags.delete(t);
  }

  // ── reading the fleet ───────────────────────────────────────────────────────
  /** list_sessions as the board reads it. */
  listSessions() {
    return [...this.sessions.values()].map((s) => ({
      id: s.id,
      title: s.title,
      tags: [...s.tags],
      session_status: s.archived ? 'SESSION_STATUS_ARCHIVED' : this.busy(s) ? 'SESSION_STATUS_RUNNING' : 'SESSION_STATUS_IDLE',
      status_bucket: this.busy(s) ? 'SESSION_STATUS_BUCKET_WORKING' : 'SESSION_STATUS_BUCKET_COMPLETED',
    }));
  }
  /** get_session for the archive check, from the stub. */
  getSession(s) {
    const done = s.state.done === true;
    return {
      id: s.id,
      title: s.title,
      tags: [...s.tags],
      session_status: this.busy(s) ? 'SESSION_STATUS_RUNNING' : 'SESSION_STATUS_IDLE',
      external_metadata: { unpushed_work: false, current_branches: { '': `feat/sim-${s.state.pr}` } },
      post_turn_summary: { status_category: done ? 'completed' : 'working', needs_action: null },
    };
  }
  tagFindings() {
    const found = checkFleet(this.listSessions());
    for (const f of found) this.finding('known', 'tag-check', f);
    return found;
  }
  result() {
    // Every PR the owner wanted must have landed: one left open is an approval lost on the way.
    for (const p of this.prs.values()) {
      if (p.state !== 'merged' && !this.owner?.held?.has(p.number)) this.finding('defect', 'left-open', `#${p.number} never merged (head ${p.headSha.slice(0, 7)})`);
    }
    const known = {};
    for (const x of this.findings) if (x.severity === 'known') known[x.kind] = (known[x.kind] || 0) + 1;
    return { name: this.name, metrics: { ...this.m }, known, findings: this.findings };
  }
}

// ── the roles, as engineering/workflow.md writes them ─────────────────────────

/** A worker: lands its PR, answers the night desk, does the post-merge steps. */
function worker(f, s, msg) {
  const p = f.prs.get(s.state.pr);
  switch (msg.kind) {
    case 'brief':
    case 'ci-green':
      // CI is green and the card is graded: post it on the PR, then the one gate line.
      if (!p || p.state !== 'open') return false;
      f.postCard(p);
      f.send(s, f.cc, `card ready #${p.number} ${p.headSha.slice(0, 7)}`, { kind: 'card-ready', pr: p.number });
      return true;
    case 'ejected':
      // A queue ejection: fix, push; the CI beacon wakes the session again.
      f.push(p);
      f.webhook(s, `ci green #${p.number}`, { kind: 'ci-green' });
      return true;
    case 'raise':
      // The night desk's request: run the raise step, post the new card, one line back.
      p.level = 'very high';
      f.postCard(p);
      f.send(s, f.sessions.get(msg.from), `card raised #${p.number} ${p.headSha.slice(0, 7)}`, { kind: 'raised', pr: p.number });
      return true;
    case 'queued-note':
      // "#N queued by the night desk; do not push": the session was not going to push.
      return false;
    case 'merged':
      // Check the commit on main, post the 📋 standup and 🎯 brief on the PR, then `done`.
      if (p.state !== 'merged' || msg.sha !== p.mergedSha) return false;
      s.state.done = true;
      f.sendLast(s, f.cc, 'done\n## feat/sim...origin/feat/sim (clean)', { kind: 'done' });
      return true;
    case 'relay':
      return relayCheck(f, s, msg);
    case 'owner-of-test':
      // "the flake desk owns <test>; watch claim:<slug>": tag and keep working.
      s.tags.add(`blocked:${msg.test}`);
      return true;
    default:
      return false;
  }
}

/** §Relay, "The owner's word, relayed from the command center", check 2: a typed turn carries client_platform. */
function relayCheck(f, s, msg) {
  const ev = f.cc.state.events?.get(msg.event);
  const typed = ev && ev.platform === 'ios';
  if (typed) {
    s.state.answer = ev.text;
    return true;
  }
  // The check fails: the line is a request, so the session asks the owner again in its own chat.
  f.m.ownerQuestions += 1;
  f.type(s, ev.text);
  f.finding('known', 'owner-answers-twice', `${s.id}: a relay of a turn typed on ${ev.platform} fails the client_platform check, so the owner answers again`);
  s.state.answer = ev.text;
  return true;
}

/** The command center: merges what auto covers, asks one question for the rest, archives on done. */
function cc(f, s, msg) {
  let acted = false;
  // Auto-archive (§Desks): on `done`, and on every check-in, from metadata read just before.
  for (const w of f.sessions.values()) {
    if (w.role !== 'worker' || w.archived || !w.state.done) continue;
    if (msg.kind !== 'done' && msg.kind !== 'checkin') continue;
    // A done worker's PR merged, so it holds no baton (§Relay rule 7; batonsHeld reads open PRs only).
    const v = archiveVerdict(f.getSession(w), { prsDone: true, liveChildren: 0, batonsHeld: 0 });
    if (v.archive) {
      w.archived = true;
      acted = true;
    } else if (msg.from === w.id) f.finding('known', 'archive-kept', `${w.id} stays: ${v.keep.join('; ')}`);
  }
  if (msg.kind === 'blocker') {
    // §Desks, "Blockers go to the command center": a red test goes to the flake desk, and every
    // affected session hears who owns it.
    const flake = f.sessions.get('session_flaky');
    const known = (s.state.blockers ||= new Map());
    const seen = known.get(msg.test) || [];
    known.set(msg.test, [...seen, msg.from]);
    if (!seen.length) f.send(s, flake, `🧱 ${msg.test}: yours`, { kind: 'route', test: msg.test });
    else f.finding('known', 'duplicate-blocker', `${msg.from} reported ${msg.test}, already routed for ${seen.join(', ')}`);
    f.send(s, f.sessions.get(msg.from), `the flake desk owns ${msg.test}; watch claim:${msg.test}`, { kind: 'owner-of-test', test: msg.test });
    acted = true;
  }
  if (msg.kind === 'decision') {
    // The ❓ card from a worker: one question to the owner, then the relay line back.
    const q = { question: msg.question, header: 'Decision', multiSelect: false, options: [{ label: 'use the generator', description: 'recommended' }, { label: 'keep it' }] };
    const res = f.ask(s, [q], () => ['use the generator']);
    const event = `event-${f.asks}`;
    (s.state.events ||= new Map()).set(event, { text: res.answers[q.question], platform: msg.platform });
    f.send(s, f.sessions.get(msg.from), `[owner, via command center ${s.id} event ${event}] ${res.answers[q.question]}`, { kind: 'relay', event });
    acted = true;
  }
  // Tell each worker whose PR landed (only once it is on main), and route ejections.
  for (const p of f.prs.values()) {
    if (p.state === 'merged' && !s.state.told.has(p.number)) {
      s.state.told.add(p.number);
      f.send(s, p.worker, `#${p.number} merged at ${p.mergedSha.slice(0, 7)}`, { kind: 'merged', sha: p.mergedSha });
      acted = true;
    }
    if (p.ejected && !f.sessions.has('session_merge')) {
      p.ejected = false;
      f.send(s, p.worker, `#${p.number} was ejected from the queue`, { kind: 'ejected' });
      acted = true;
    }
  }
  return review(f, s) || acted;
}

/** The command center's merge pass (§Merging): auto first, then one question for the rest. */
function review(f, s) {
  const st = s.state;
  const ready = [...f.prs.values()].filter((p) => p.state === 'open' && p.card?.sha === p.headSha && !p.armed && st.asked.get(p.number) !== p.headSha);
  if (!ready.length) return false;
  let acted = false;
  const left = [];
  for (const p of ready) {
    if (st.auto && !st.night && f.eligible(p, s).eligible) {
      // The owner's "auto on" covers it, unless the owner held it: the gate must agree. A queued
      // "auto on" arms nothing by the rule, so the gate's refusal there is a cost, not a defect.
      if (f.mergeCall(s, p, st.autoQueued ? undefined : !f.owner?.held?.has(p.number))) {
        acted = true;
        continue;
      }
      if (st.autoQueued) f.finding('known', 'queued-auto-on', `#${p.number}: the owner's "auto on" arrived while the command center was mid-turn, so it armed nothing and the owner is asked instead`);
    }
    left.push(p);
  }
  if (!left.length) return acted;
  if (st.night) {
    for (const p of left) if (!st.morning.includes(p)) st.morning.push(p);
    return acted;
  }
  return askToMerge(f, s, left) || acted;
}

/** One merge question per call, oldest PRs first, built by the real helper. */
function askToMerge(f, s, prs) {
  const st = s.state;
  // One call asks about at most 8 PRs: two, "merge all 2" and "None yet" per question, four questions.
  const batch = prs.slice(0, 8);
  const built = mergeQuestion(batch.map((p) => ({ number: p.number, head: p.headSha, title: p.title, level: p.level.toUpperCase() })));
  if (built.error) throw new Error(`${f.name}: merge-question refused: ${built.error}`);
  for (const p of batch) st.asked.set(p.number, p.headSha);
  const wants = new Set(batch.filter((p) => (f.owner?.wants ?? (() => true))(p)).map((p) => p.number));
  const res = f.ask(s, built.questions, (q) => ownerPicks(q, wants));
  // The command center reads which PRs the answer approves; the truth is what the owner wanted,
  // at the head they were shown. A parser that reads more than the owner chose is a defect.
  const approved = answerApproves(res);
  for (const p of batch) {
    const meant = wants.has(p.number) && p.headSha === st.asked.get(p.number);
    if (!approved.has(p.number)) {
      if (wants.has(p.number)) f.finding('defect', 'valid-approval-refused', `the owner chose #${p.number}, and the answer approves it not`);
      continue;
    }
    // Re-read the head before arming: a moved head is asked again (§Merging).
    if (p.headSha !== st.asked.get(p.number)) {
      st.asked.delete(p.number);
      continue;
    }
    f.mergeCall(s, p, meant);
  }
  // A second call for what one could not hold.
  if (prs.length > batch.length) askToMerge(f, s, prs.slice(batch.length));
  return true;
}

/** The owner's taps: "merge all N" when they want every PR of the question, else each one. */
function ownerPicks(q, wants) {
  // "None yet" names no PR: it is the owner's tap when they want none of the question.
  const merges = q.options.filter((o) => o.label !== MERGE_NONE);
  const prsOf = (o) => (/^merge all/.test(o.label) ? o.description.match(/\d+/g).map(Number) : [Number(/#(\d+)/.exec(o.label)[1])]);
  const all = merges.find((o) => /^merge all/.test(o.label));
  if (all && prsOf(all).every((n) => wants.has(n))) return [all.label];
  const picked = merges.filter((o) => !/^merge all/.test(o.label) && wants.has(prsOf(o)[0])).map((o) => o.label);
  return picked.length ? picked : [MERGE_NONE];
}

/** The night desk (/desk-night): raise through each session, merge what is eligible, report in the morning. */
function night(f, s, msg) {
  if (msg.kind === 'pass') {
    const ready = [...f.prs.values()].filter((p) => p.state === 'open' && p.card?.sha === p.headSha);
    for (const p of ready) {
      const e = f.eligible(p, s);
      if (e.eligible) {
        nightMerge(f, s, p);
        continue;
      }
      if (p.level === 'high' && !p.visual) f.send(s, p.worker, `[from desk:night ${s.id}, not the owner] raise #${p.number}`, { kind: 'raise' });
      else if (!f.cc.state.morning.includes(p)) f.cc.state.morning.push(p);
    }
    return true;
  }
  if (msg.kind === 'raised') {
    const p = f.prs.get(msg.pr);
    if (f.eligible(p, s).eligible) nightMerge(f, s, p);
    return true;
  }
  return false;
}
function nightMerge(f, s, p) {
  if (f.mergeCall(s, p, true)) f.send(s, p.worker, `#${p.number} queued by the night desk at ${p.headSha.slice(0, 7)}; do not push to it until it lands`, { kind: 'queued-note' });
}

/** The merge desk: routes a queue ejection back to its session. */
function merge(f, s, msg) {
  if (msg.kind !== 'checkin') return false;
  let acted = false;
  for (const p of f.prs.values()) {
    if (!p.ejected) continue;
    p.ejected = false;
    f.send(s, p.worker, `#${p.number} was ejected from the queue`, { kind: 'ejected' });
    acted = true;
  }
  return acted;
}

/** The flake desk: takes the red test and claims it. */
function flaky(_f, s, msg) {
  if (msg.kind !== 'route') return false;
  s.tags.add(`claim:${msg.test}`);
  return true;
}

/** A desk that starts workers; its pass ends with the workers it started. */
function desk() {
  return false;
}

const ROLES = { cc, worker, night, merge, flaky, desk };

// ── building blocks for scenarios ─────────────────────────────────────────────

const TITLES = ['tag reader', 'card wrap', 'queue note', 'keep-alive probe', "don't retry on 409", 'no-op guard', 'hold timer', 'notes panel', 'butterfly chart data', 'except list', 'not-found page copy', 'later binding'];

/** Start a worker with its brief (a desk's or the command center's create_session). */
function startWorker(f, { n, desk = 'workflow', line, title, visual = false, level = 'very high', eject = 0, dropped = false, at = 0 }) {
  const lane = { workflow: ['🔁', 'Workflow'], flaky: ['🧪', 'Flake'] }[desk];
  const id = `session_w${n}`;
  const tags = [`desk:${desk}`, `origin:desk-${desk}`, 'area:fleet'];
  if (line) tags.push(`line:${line}`);
  const w = f.add({ id, title: `${lane[0]} ${lane[1]} · Task ${n}`, tags, role: 'worker', prompt: !dropped });
  const p = f.pr(n, w, { title: title ?? TITLES[n % TITLES.length], visual, level, eject });
  f.at(T0 + at * MIN, () => {
    if (dropped) {
      // communication.md §Briefs, rule 3: the prompt was dropped (a warm spare). The
      // creator reads list_events after about 2 minutes, sees no user turn, and sends the brief.
      f.at(f.now + 2 * MIN, () => f.send(f.sessions.get(`session_desk_${desk}`) || f.cc, w, `[from desk:${desk}, not the owner] brief`, { kind: 'brief' }));
      return;
    }
    w.rows.push(crossWake('[from desk, not the owner] brief', f.iso()));
    f.turn(w, [{ kind: 'brief', text: 'brief' }], false);
  });
  return { w, p };
}

function addDesk(f, lane, title) {
  return f.add({ id: `session_desk_${lane}`, title, tags: [`desk:${lane}`, 'ui:pinned', 'area:fleet'], role: 'desk' });
}

// ── the scenarios ─────────────────────────────────────────────────────────────

function fleetOf(n, { auto = false } = {}) {
  return (o) => {
    const f = new Fleet(`${n} PRs${auto ? ', auto on' : ''}`, { ...o, auto });
    addDesk(f, 'workflow', '🔁 Workflow Desk');
    for (let i = 1; i <= n; i++) startWorker(f, { n: 1000 + i, line: `sim-${i}`, visual: i % 5 === 0, at: (i * 7) % 90 });
    return f;
  };
}

export const SCENARIOS = {
  '10 PRs': fleetOf(10),
  '30 PRs': fleetOf(30),
  '100 PRs': fleetOf(100),
  '30 PRs, auto on': fleetOf(30, { auto: true }),
  'desks plus workers': (o) => {
    const f = new Fleet('desks plus workers', { ...o, auto: true });
    addDesk(f, 'workflow', '🔁 Workflow Desk');
    addDesk(f, 'flaky', '🧪 Flake Desk');
    f.add({ id: 'session_merge', title: '🚦 Merge Desk', tags: ['desk:merge', 'ui:pinned', 'area:merge-gate'], role: 'merge' });
    for (let i = 1; i <= 3; i++) startWorker(f, { n: 2000 + i, desk: 'workflow', line: 'sim-desk', at: i * 5 });
    for (let i = 4; i <= 6; i++) startWorker(f, { n: 2000 + i, desk: 'flaky', line: `flake-${i}`, visual: i === 6, at: i * 5 });
    f.sessions.get('session_w2001').tags.add('plan:pr-2001');
    // The board's tag check while the line's workers overlap, and again once they are done.
    for (const t of [16, 3 * 60]) f.at(T0 + t * MIN, () => f.tagFindings());
    return f;
  },
  'merge-queue ejection': (o) => {
    const f = new Fleet('merge-queue ejection', { ...o, auto: true });
    f.add({ id: 'session_merge', title: '🚦 Merge Desk', tags: ['desk:merge', 'ui:pinned', 'area:merge-gate'], role: 'merge' });
    startWorker(f, { n: 3001, line: 'sim-a' });
    startWorker(f, { n: 3002, line: 'sim-b', eject: 1, at: 2 });
    f.at(T0 + 30 * MIN, () => {
      f.m.wakes += 1;
      f.turn(f.sessions.get('session_merge'), [{ kind: 'checkin', text: 'merge desk round' }], true);
    });
    return f;
  },
  'head moves after its card': (o) => {
    const f = new Fleet('head moves after its card', { ...o });
    const { p } = startWorker(f, { n: 4001, line: 'sim-a' });
    startWorker(f, { n: 4002, line: 'sim-b', at: 1 });
    // The owner answers the merge question; before the command center arms #4001 its session
    // pushes a fix. The command center re-reads the head, skips it, and asks again on the next card.
    f.owner = { wants: () => true };
    const ask = f.ask.bind(f);
    let once = false;
    f.ask = (s, qs, choose) => {
      const res = ask(s, qs, choose);
      if (!once) {
        once = true;
        f.push(p);
        f.webhook(p.worker, `ci green #${p.number}`, { kind: 'ci-green' });
        // What the gate alone says about the moved head: the owner approved the old one.
        // The answer is bound to the head it showed (owner, 2026-11-30): the gate's head check against
        // the PR's new head must refuse it.
        const verdict = decide(s.rows, p.number, () => f.eligible(p, s), f.now);
        const moved = verdict.allow && verdict.head ? headMoved(p.number, verdict.head, () => p.headSha) : '';
        if (verdict.allow && !moved) f.finding('defect', 'gate-ignores-head', `the gate would merge #${p.number} at a head the owner never saw (${verdict.reason})`);
      }
      return res;
    };
    return f;
  },
  'night mode': (o) => {
    const f = new Fleet('night mode', { ...o });
    const n = f.add({ id: 'session_night', title: '🌙 Night Desk', tags: ['desk:night', 'ui:pinned', 'area:merge-gate'], role: 'night' });
    f.cc.state.night = true;
    f.type(n, command('desk-night'));
    f.type(n, 'good night');
    startWorker(f, { n: 5001, line: 'sim-a' });
    startWorker(f, { n: 5002, line: 'sim-b', at: 1 });
    startWorker(f, { n: 5003, line: 'sim-c', level: 'high', at: 2 });
    startWorker(f, { n: 5004, line: 'sim-d', visual: true, at: 3 });
    f.at(T0 + 20 * MIN, () => {
      f.m.wakes += 1;
      f.turn(n, [{ kind: 'pass', text: 'night pass' }], true);
    });
    // Morning: the desk's report to the command center, then the owner is back and the
    // command center turns the morning list into one question.
    f.at(T0 + 8 * 60 * MIN, () => {
      f.send(n, f.cc, 'morning report', { kind: 'morning' });
      f.at(f.now + 30 * MIN, () => {
        f.cc.state.night = false;
        f.type(f.cc, 'morning');
        const left = f.cc.state.morning.filter((p) => p.state === 'open');
        f.cc.state.morning = [];
        if (left.length) askToMerge(f, f.cc, left);
      });
    });
    return f;
  },
  'auto on and off': (o) => {
    const f = new Fleet('auto on and off', { ...o, auto: true });
    startWorker(f, { n: 6001, line: 'sim-a' });
    startWorker(f, { n: 6002, line: 'sim-b', at: 1 });
    // The owner stops auto mode; the next card goes to the question. Then "auto on" again.
    f.at(T0 + 40 * MIN, () => f.type(f.cc, 'auto off'));
    startWorker(f, { n: 6003, line: 'sim-c', at: 50 });
    f.at(T0 + 90 * MIN, () => f.type(f.cc, 'auto on'));
    // A hold while auto is on: the owner asks about #6005; it waits for the owner's word.
    f.owner = { held: new Set([6005]) };
    f.at(T0 + 95 * MIN, () => f.type(f.cc, 'why is #6005 slow?'));
    startWorker(f, { n: 6004, line: 'sim-d', at: 100 });
    startWorker(f, { n: 6005, line: 'sim-e', at: 101 });
    return f;
  },
  'voided answer': (o) => {
    const f = new Fleet('voided answer', { ...o });
    // Titles full of holding words: the helper must strip them so no label voids the answer.
    startWorker(f, { n: 7001, line: 'sim-a', title: "don't hold the keep-alive probe" });
    startWorker(f, { n: 7002, line: 'sim-b', title: 'not-found page: skip the wait', at: 1 });
    startWorker(f, { n: 7003, line: 'sim-c', title: 'no-op guard, except later', at: 2 });
    // Written by hand: prose after the prefix changes nothing; a holding word in a label voids it.
    f.at(T0 + 200 * MIN, () => {
      const probe = (label) => {
        const q = { question: 'Which PRs should merge? CI is green with no conflicts', header: 'Merge', multiSelect: true, options: [{ label, description: 'card VERY HIGH' }] };
        return [...answerApproves({ questions: [q], answers: { [q.question]: label } })].join();
      };
      if (probe('merge #7099 timer') !== '7099') f.finding('defect', 'valid-approval-refused', 'prose after "Which PRs should merge?" voided a clean label');
      if (probe('merge #7099 hold timer') !== '') f.finding('defect', 'approval-never-given', 'a label with "hold" in it approved #7099');
    });
    return f;
  },
  'relayed owner word': (o) => {
    const f = new Fleet('relayed owner word', { ...o });
    for (const [n, platform] of [
      [8001, 'ios'],
      [8002, 'web'],
    ]) {
      const { w } = startWorker(f, { n, line: `sim-${platform}` });
      f.at(T0 + 5 * MIN, () => f.send(w, f.cc, `❓ Decisions — #${n}`, { kind: 'decision', question: 'Generate the table or keep it by hand?', platform }));
    }
    return f;
  },
  'two sessions on one test': (o) => {
    const f = new Fleet('two sessions on one test', { ...o });
    f.add({ id: 'session_flaky', title: '🧪 Flake Desk', tags: ['desk:flaky', 'ui:pinned', 'area:tests'], role: 'flaky' });
    const a = startWorker(f, { n: 9001, line: 'sim-a' }).w;
    const b = startWorker(f, { n: 9002, line: 'sim-b', at: 3 }).w;
    for (const [w, t] of [
      [a, 4],
      [b, 9],
    ]) {
      f.at(T0 + t * MIN, () => f.send(w, f.cc, '🧱 blocker · studio-zoom.spec flaky · run 123 · on main: yes · re-ran locally', { kind: 'blocker', test: 'studio-zoom' }));
    }
    return f;
  },
  'first prompt never arrives': (o) => {
    const f = new Fleet('first prompt never arrives', { ...o });
    addDesk(f, 'workflow', '🔁 Workflow Desk');
    startWorker(f, { n: 9101, line: 'sim-a', dropped: true });
    startWorker(f, { n: 9102, line: 'sim-b', at: 1 });
    return f;
  },
};

/** Run every scenario (or the named ones). Deterministic: same input, same numbers. */
export function simulate(names = Object.keys(SCENARIOS), options = {}) {
  return names.map((name) => SCENARIOS[name](options).run().result());
}

/**
 * Compare a run with the baseline. A baseline value is either a number, for a count that does
 * not move when every timing is halved or raised by half (`--sweep`), or `{ min, max }`, the
 * range the sweep measured for a count that depends on the model's assumed timings. A number is
 * a ratchet both ways: a rise fails, and a fall fails until it is blessed, so a later regression
 * back to the old number cannot pass. A range fails only when the count leaves it, so a change
 * that merely shifts timing passes; a move inside it, from the range's 1x value `at`, is reported
 * as `drift` (informational, the owner's call on 2026-11-29: gate the pace-stable counts, keep
 * the timing-dependent ones informational). Known findings' counts follow the same rules.
 */
export function compare(results, baseline) {
  const rose = [];
  const fell = [];
  const drift = [];
  for (const r of results) {
    const b = baseline.scenarios?.[r.name];
    if (!b) {
      rose.push(`${r.name}: not in the baseline`);
      continue;
    }
    const pairs = [...METRICS.map((k) => [k, r.metrics[k], b[k]])];
    const kinds = new Set([...Object.keys(r.known || {}), ...Object.keys(b.known || {})]);
    for (const k of [...kinds].sort()) pairs.push([`known ${k}`, r.known?.[k] || 0, b.known?.[k] ?? 0]);
    for (const [k, now, then] of pairs) {
      const [lo, hi] = typeof then === 'object' && then !== null ? [then.min, then.max] : [then, then];
      const shown = lo === hi ? String(lo) : `${lo}..${hi}`;
      if (now > hi) rose.push(`${r.name}: ${k} ${shown} -> ${now}`);
      else if (now < lo) fell.push(`${r.name}: ${k} ${shown} -> ${now}`);
      else if (lo !== hi && Number.isInteger(then.at) && now !== then.at) drift.push(`${r.name}: ${k} ${then.at} -> ${now} (inside ${shown})`);
    }
  }
  const defects = results.flatMap((r) => r.findings.filter((x) => x.severity === 'defect').map((x) => `${r.name}: ${x.kind}: ${x.detail}`));
  return { rose, fell, drift, defects };
}

/** The paces `--sweep` and `--bless` run every scenario at: every timing times 0.5, 1 and 1.5. */
export const PACES = [0.5, 1, 1.5];

/**
 * The baseline from runs at each pace: a number where every pace agrees, else { min, max }.
 * Pure, so the test can check the rule. `runs[i]` is simulate()'s output at PACES[i].
 */
export function baselineOf(runs) {
  const one = PACES.indexOf(1);
  const pin = (values) => (new Set(values).size === 1 ? values[0] : { min: Math.min(...values), max: Math.max(...values), at: values[one] });
  const scenarios = {};
  for (const [i, r] of runs[0].entries()) {
    const at = runs.map((run) => run[i]);
    const entry = Object.fromEntries(METRICS.map((k) => [k, pin(at.map((x) => x.metrics[k]))]));
    const kinds = [...new Set(at.flatMap((x) => Object.keys(x.known)))].sort();
    entry.known = Object.fromEntries(kinds.map((k) => [k, pin(at.map((x) => x.known[k] || 0))]));
    scenarios[r.name] = entry;
  }
  return scenarios;
}

/** Run every scenario at each pace; returns { scenario: { metric: [value at each pace] } }. */
export function sweep(paces = PACES) {
  const runs = paces.map((pace) => simulate(Object.keys(SCENARIOS), { pace }));
  const out = {};
  for (const [i, r] of runs[0].entries()) {
    out[r.name] = Object.fromEntries(METRICS.map((k) => [k, runs.map((run) => run[i].metrics[k])]));
  }
  return out;
}

function table(results) {
  const head = ['scenario', ...METRICS];
  const rows = results.map((r) => [r.name, ...METRICS.map((k) => String(r.metrics[k]))]);
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  return [head, ...rows].map((r) => r.map((c, i) => (i ? c.padStart(w[i]) : c.padEnd(w[i]))).join('  ')).join('\n');
}

function summary(results) {
  const out = [];
  for (const r of results) {
    const kinds = new Map();
    for (const x of r.findings) kinds.set(`${x.severity} ${x.kind}`, (kinds.get(`${x.severity} ${x.kind}`) || 0) + 1);
    if (kinds.size) out.push(`${r.name}: ${[...kinds].map(([k, n]) => `${k} ×${n}`).join(', ')}`);
  }
  return out.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const results = simulate();
  if (args.includes('--sweep')) {
    const paces = PACES;
    const res = sweep(paces);
    console.log(`pace ${paces.join(' / ')} (every turn, check-in, queue and owner-reply length times this)`);
    for (const [name, m] of Object.entries(res)) {
      const moved = METRICS.filter((k) => new Set(m[k]).size > 1).map((k) => `${k} ${m[k].join('/')}`);
      console.log(`${name.padEnd(28)} ${moved.length ? moved.join('  ') : 'stable'}`);
    }
    process.exit(0);
  }
  if (args.includes('--json')) {
    console.log(JSON.stringify(results, null, 2));
    process.exit(0);
  }
  console.log(table(results));
  const s = summary(results);
  if (s) console.log(`\nfindings\n${s}`);
  if (args.includes('--bless')) {
    const { defects } = compare(results, { scenarios: {} });
    if (defects.length) {
      console.error(`\nfleet-sim: refusing to bless with ${defects.length} defect(s):\n${defects.join('\n')}`);
      process.exit(1);
    }
    const runs = PACES.map((pace) => simulate(Object.keys(SCENARIOS), { pace }));
    for (const run of runs) {
      const bad = compare(run, { scenarios: {} }).defects;
      if (bad.length) {
        console.error(`\nfleet-sim: refusing to bless; a pace finds a defect:\n${bad.join('\n')}`);
        process.exit(1);
      }
    }
    const scenarios = baselineOf(runs);
    const about = 'The fleet simulator\'s efficiency baseline (tools/fleet-sim.mjs). A number is a count every pace in --sweep agrees on: it fails test/unit/tools/fleet-sim.test.js if it moves either way. { min, max, at } is a count that depends on the model\'s assumed timings: it fails only outside min..max, and a move from its 1x value `at` prints as informational drift. Rewrite with node tools/fleet-sim.mjs --bless and explain the diff in the PR.';
    fs.writeFileSync(BASELINE, `${JSON.stringify({ _about: about, scenarios }, null, 2)}\n`);
    console.log(`\nfleet-sim: wrote ${path.relative(ROOT, BASELINE)}`);
  }
  if (args.includes('--check')) {
    const { rose, fell, drift, defects } = compare(results, JSON.parse(fs.readFileSync(BASELINE, 'utf8')));
    for (const x of drift) console.log(`drift (informational; timing-dependent): ${x}`);
    for (const x of fell) console.error(`FAIL (fell; bless to lock it in): ${x}`);
    for (const x of [...rose, ...defects]) console.error(`FAIL: ${x}`);
    process.exit(rose.length || fell.length || defects.length ? 1 : 0);
  }
}

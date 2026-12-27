#!/usr/bin/env node
/**
 * A worker's own end-of-work check: archive yourself, rotate to a fresh session, or stay
 * (engineering/workflow/fleet.md §Desks, "Pinned desks, self-archiving workers"; engineering/workflow/relay.md
 * §Session rotation). The owner, 2026-12-18: "sessions [should] self-archive once their job is done. I
 * shouldn't have to keep asking. They should also self-rotate once they are at a good stopping point."
 *
 * It reads the session's own `get_session` record (the MCP tool's output, saved to a file or piped in),
 * the state of each PR its `pr:<N>` tags name (GitHub), and `npm run done-check` (git). It reuses the
 * command center's own rules: the guard that keeps a desk, the command center or a pinned session
 * (`protectedReason`) and the break-even of a restart (`breakEven`, tools/cc-query-core.mjs).
 *
 *   npm run self-check -- session.json [--calls-left N] [--done] [--no-fetch]
 *
 * Prints ARCHIVE, ROTATE or STAY with the reasons. Exit 0 ARCHIVE · 10 ROTATE · 1 STAY · 2 usage.
 * It fails closed: anything it cannot read is a reason to STAY.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { breakEven, protectedReason, ROTATION } from './cc-query-core.mjs';

const { resolveRepo } = createRequire(import.meta.url)('./lib/repo-slug.js');

const require = createRequire(import.meta.url);
const { parseTags, sessionRows } = require('./fleet-meta.js');
const { describeExit } = require('./lib/spawn-exit.js');

/**
 * The verdict, PURE. `session` is get_session's record; `facts` carries what was read elsewhere:
 * `prStates` ({ [n]: 'open' | 'merged' | 'closed' | { error } }), `local` (done-check's { items, errors },
 * the baton included), `callsLeft` (the calls the session expects to make; default
 * ROTATION.defaultCallsLeft) and `done` (a session with no PR says its task is finished and its leftovers
 * are logged; without it, a session with no PR stays). A `handed:<N>` tag is a PR a rotated worker handed
 * to its successor: it counts as done, and it can never start a second rotation.
 * Returns { verdict: 'archive' | 'rotate' | 'stay', reasons: [] }.
 */
/** What blocks both ways out: unread or unpushed work, an owner question, an unread PR state. */
function blockers(session, t, facts) {
  const reasons = [];
  const local = facts.local;
  if (!local) reasons.push('done-check was not read');
  for (const e of local?.errors || []) reasons.push(`done-check could not check: ${e}`);
  // A working session holds its own baton: the rotation releases it after this verdict (handoff rotate),
  // so the baton blocks ARCHIVE only (archivePath below), never ROTATE.
  for (const i of local?.items || []) if (!i.startsWith('baton:')) reasons.push(`not pushed: ${i.split('\n')[0]}`);
  // The owner question is the needs:owner tag. The record's needs_action is not read: it is this session's
  // own last turn's summary, stale by the time the session acts (seen live on #4356: "awaiting S2's go",
  // read in the turn that acted on the go). The command center's idle backstop still reads it.
  if (t.needsOwner) reasons.push('it waits on the owner (needs:owner)');
  for (const n of t.prs) {
    const s = facts.prStates?.[n];
    if (typeof s !== 'string') reasons.push(`PR #${n}: state not read${s?.error ? ` (${s.error})` : ''}`);
  }
  return reasons;
}

/** No PR of its own is open: archive, unless the baton is held, the flag lags, or a PR-less task is unclaimed. */
function archivePath(session, t, facts) {
  const meta = session.external_metadata;
  const handed = session.tags.filter((x) => /^handed:\d+$/.test(x)).map((x) => `#${x.slice(7)}`);
  if (!t.prs.length && !handed.length && !facts.done) {
    return { verdict: 'stay', reasons: ['it holds no PR: archive only when the task is finished and every leftover is logged, then run with --done'] };
  }
  const baton = (facts.local?.items || []).filter((i) => i.startsWith('baton:'));
  if (baton.length) return { verdict: 'stay', reasons: baton.map((i) => `not released: ${i.split('\n')[0]}`) };
  if (meta?.unpushed_work !== false) {
    const flag = meta && 'unpushed_work' in meta ? meta.unpushed_work : 'missing';
    return { verdict: 'stay', reasons: [`its own unpushed_work reads ${flag}: send done and end the turn; the command center archives once the flag catches up`] };
  }
  const why = [t.prs.length && `every PR it holds is merged or closed (${t.prs.map((n) => `#${n}`).join(' ')})`, handed.length && `it handed ${handed.join(' ')} to its successor`].filter(Boolean);
  return { verdict: 'archive', reasons: why.length ? why : ['it holds no PR and says its task is finished'] };
}

/** A PR is still open: rotate when a fresh session pays for itself in the calls left, else finish here. */
function rotatePath(session, open, facts) {
  const tokens = session.external_metadata?.context_usage?.used_tokens;
  const where = `PR ${open.map((n) => `#${n}`).join(' ')} still open`;
  if (!Number.isFinite(tokens)) return { verdict: 'stay', reasons: [`${where}; context not read, so no rotation`] };
  const be = breakEven(tokens);
  const left = facts.callsLeft ?? ROTATION.defaultCallsLeft;
  const k = Math.round(tokens / 1000);
  if (be !== null && left >= be) return { verdict: 'rotate', reasons: [`${where}; context ${k}k: a fresh session pays for itself after ${be} calls, and ~${left} are left`] };
  return { verdict: 'stay', reasons: [`${where}; context ${k}k: a restart pays after ${be ?? '—'} calls, ~${left} left, so finish here`] };
}

export function selfVerdict(session, facts = {}) {
  if (!Array.isArray(session?.tags)) return { verdict: 'stay', reasons: ['the record has no tags to read'] };
  const guard = protectedReason(session);
  if (guard) return { verdict: 'stay', reasons: [`it is ${guard}: it never archives or rotates itself`] };
  const t = parseTags(session.tags);
  const reasons = blockers(session, t, facts);
  if (reasons.length) return { verdict: 'stay', reasons };
  const open = t.prs.filter((n) => facts.prStates[n] === 'open');
  return open.length ? rotatePath(session, open, facts) : archivePath(session, t, facts);
}

const ghState = (n) => {
  const r = spawnSync('gh', ['api', `repos/${resolveRepo()}/pulls/${n}`, '--jq', '[.state, (.merged_at != null)] | @tsv'], { encoding: 'utf8', timeout: 20_000 });
  if (r.status !== 0 || !r.stdout) return { error: String(r.stderr || '').trim().split('\n')[0] || `gh ${describeExit(r)}` };
  const [state, merged] = r.stdout.trim().split('\t');
  return merged === 'true' ? 'merged' : state;
};

/** The CLI. `deps` lets tests replace GitHub and git. */
export function run(argv, { out = console.log, readFile = (f) => fs.readFileSync(f === '-' ? 0 : f, 'utf8'), prState = ghState, done = null } = {}) {
  const file = argv.find((a, i) => (a === '-' || !a.startsWith('--')) && argv[i - 1] !== '--calls-left');
  if (!file) {
    out('usage: npm run self-check -- <get_session output as a file, or - for stdin> [--calls-left N] [--done] [--no-fetch]');
    return 2;
  }
  let session;
  try {
    session = sessionRows(readFile(file))[0];
  } catch (err) {
    out(`self-check: STAY\n  - the get_session record could not be read: ${err.message}`);
    return 1;
  }
  const at = argv.indexOf('--calls-left');
  const callsLeft = at >= 0 ? Number(argv[at + 1]) : undefined;
  const prStates = Object.fromEntries(parseTags(session?.tags || []).prs.map((n) => [n, prState(n)]));
  const local = (done || (() => {
    const dc = require('./done-check.js');
    return dc.check({ fetch: !argv.includes('--no-fetch'), baton: () => dc.batonHeld() });
  }))();
  const { verdict, reasons } = selfVerdict(session, { prStates, local, callsLeft: Number.isFinite(callsLeft) ? callsLeft : undefined, done: argv.includes('--done') });
  out(`self-check: ${verdict.toUpperCase()}`);
  for (const r of reasons) out(`  - ${r}`);
  const next = {
    archive: 'next: send the command center one line (done, with npm run done-check output), then archive_session on your own id',
    rotate: 'next: write the brief in the living comment, npm run handoff -- rotate, start your successor, then swap your pr: tag for handed: (relay.md §Session rotation)',
    stay: null,
  }[verdict];
  if (next) out(next);
  return { archive: 0, rotate: 10, stay: 1 }[verdict];
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(run(process.argv.slice(2)));

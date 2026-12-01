#!/usr/bin/env node
/**
 * The merge brake: one switch on GitHub that holds every merge (the owner's decision, 2026-12-01, D1 A,
 * event 7f7ac51f). It is the label `merge:stop` (BRAKE_LABEL in .claude/hooks/owner-merge-gate.mjs) on
 * one open issue titled "Merge brake". While any issue, open or closed, carries the label, the merge gate refuses
 * every merge, the owner's own word included; a reading that fails refuses too.
 *
 * A label, not a file on main, so it cannot deadlock (a file would need a merge to lift it) and it
 * survives a command-center rotation (nothing lives in one session's chat).
 *
 *   node tools/merge-brake.mjs status   ON or OFF                    exit 0 off · 1 on · 3 unreadable
 *   node tools/merge-brake.mjs stop     put the label on (anyone may) exit 0 on · 3 failed
 *   node tools/merge-brake.mjs go       take it off                   exit 0 off · 3 failed
 *
 * Who may run `go`: only the merge gate, with BRAKE_GATE_ENV set, after the owner's latest whole-message
 * brake word in that session is a `go` at most 15 minutes old (`brakeGo`); it refuses any other spelling
 * and any write that names the label (`brakeBash`).
 * The command center runs `stop` on the owner's whole-message stop, halt or pause, and `go` on their
 * `go`. Contract: engineering/workflow/merging.md §Merging, "The merge brake".
 *
 * Limit, stated plainly: until agents act on GitHub under their own identity, a session could still
 * remove the label from GitHub's web page or another tool; the gate catches only the shell.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO = 'Laticent/lattice';
export const BRAKE_LABEL = 'merge:stop';
export const BRAKE_TITLE = 'Merge brake';
const LABEL_PATH = encodeURIComponent(BRAKE_LABEL);
/** Set only by the merge gate when it runs `go` on the owner's word (owner-merge-gate.mjs BRAKE_GATE_ENV). */
export const BRAKE_GATE_ENV = 'LATTICE_BRAKE_FROM_GATE';

/** The real `gh api` call: parsed JSON, or a thrown error naming the call. */
function ghApi(method, apiPath, fields = []) {
  const args = ['api', '-X', method, apiPath, ...fields.flatMap((f) => ['-f', f])];
  const r = spawnSync('gh', args, { encoding: 'utf8', timeout: 15_000 });
  if (r.error || r.status !== 0) throw new Error(`gh api ${method} ${apiPath} failed: ${(r.stderr || r.error?.message || '').trim().split('\n')[0] || `exit ${r.status}`}`);
  return r.stdout.trim() ? JSON.parse(r.stdout) : {};
}

/** Issues carrying the label, open or closed (closing one must not lift the brake), never pull requests. */
export function braked(api) {
  const list = api('GET', `repos/${REPO}/issues?labels=${LABEL_PATH}&state=all&per_page=100`);
  if (!Array.isArray(list)) throw new Error('the issue list was not a list');
  return list.filter((i) => !i.pull_request);
}

/** The open issue titled BRAKE_TITLE, made if missing, and the label, made if missing. */
function brakeIssue(api) {
  try {
    api('POST', `repos/${REPO}/labels`, [`name=${BRAKE_LABEL}`, 'color=b60205', 'description=Every merge waits while an open issue has this label (tools/merge-brake.mjs)']);
  } catch (e) {
    // 422: the label already exists, which is the usual case.
    if (!/422|already_exists/i.test(e.message)) throw e;
  }
  const open = api('GET', `repos/${REPO}/issues?state=open&per_page=100&sort=created&direction=asc`);
  const found = (Array.isArray(open) ? open : []).find((i) => !i.pull_request && i.title === BRAKE_TITLE);
  if (found) return found.number;
  const made = api('POST', `repos/${REPO}/issues`, [
    `title=${BRAKE_TITLE}`,
    `body=While this issue has the \`${BRAKE_LABEL}\` label, the merge gate refuses every merge. The owner lifts it by typing "go" in the command center (tools/merge-brake.mjs).`,
  ]);
  return made.number;
}

/**
 * Run one verb. `api(method, path, fields)` is injected so the test needs no network.
 * @returns {number} exit code
 */
export function run(verb, { api = ghApi, out = console.log, err = console.error, env = process.env } = {}) {
  try {
    if (verb === 'status') {
      const on = braked(api);
      out(on.length ? `merge brake: ON (${on.map((i) => `#${i.number}`).join(', ')}); every merge waits for "go"` : 'merge brake: OFF');
      return on.length ? 1 : 0;
    }
    if (verb === 'stop') {
      const on = braked(api);
      if (on.length) {
        out(`merge brake: already ON (#${on[0].number})`);
        return 0;
      }
      const n = brakeIssue(api);
      api('POST', `repos/${REPO}/issues/${n}/labels`, [`labels[]=${BRAKE_LABEL}`]);
      out(`merge brake: ON (#${n}); every merge waits until the owner types "go"`);
      return 0;
    }
    if (verb === 'go') {
      if (env[BRAKE_GATE_ENV] !== '1') {
        err('merge-brake: only the merge gate runs go, on the owner\'s own whole-message "go"; run `node tools/merge-brake.mjs go` exactly and the gate does it');
        return 2;
      }
      for (const i of braked(api)) api('DELETE', `repos/${REPO}/issues/${i.number}/labels/${LABEL_PATH}`);
      const left = braked(api);
      if (left.length) throw new Error(`the label is still on ${left.map((i) => `#${i.number}`).join(', ')}`);
      out('merge brake: OFF; merges may run again');
      return 0;
    }
    err('usage: node tools/merge-brake.mjs status|stop|go');
    return 2;
  } catch (e) {
    err(`merge-brake: ${e.message}`);
    return 3;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(run(process.argv[2]));

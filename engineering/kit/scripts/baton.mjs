#!/usr/bin/env node
// baton: who may push this branch? One holder; taking it is an empty commit pushed without force.
//
//   node baton.mjs status  [--branch <name>] [--base origin/main]
//   node baton.mjs take    --session <id>          (or AGENTIC_SESSION)
//   node baton.mjs release --session <id> --reason "paused | at gate | handed over"
//   node baton.mjs rescue  --session <id>          (after a rejected push: save your commits)
//
// The holder is the newest commit on the branch's first-parent line, beyond the base, that carries a
// `Session:` trailer. A tip commit "relay: release" frees it. No clock ever frees a baton.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { git, parseArgs, readProject, repoRoot } from './lib.mjs';

const TRAILER = 'Session';

/**
 * Pure: the baton's state from first-parent commits newest first, each { subject, session }.
 * FREE with no claimed commits; RELEASED when the newest claimed commit is a release; else HELD.
 */
export function batonState(commits) {
  const claimed = commits.find((c) => c.session);
  if (!claimed) return { state: 'FREE', holder: null };
  if (/^relay: release\b/.test(claimed.subject)) return { state: 'RELEASED', holder: claimed.session, reason: claimed.subject.replace(/^relay: release\s*/, '') };
  return { state: 'HELD', holder: claimed.session };
}

function commitsBeyondBase(root, ref, base) {
  const raw = git(['log', '--first-parent', `--format=%s%x1f%(trailers:key=${TRAILER},valueonly,separator=%x2c)%x1e`, `${base}..${ref}`], root, { allowFail: true });
  if (raw === null) return null;
  return raw
    .split('\x1e')
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => {
      const [subject, session] = r.split('\x1f');
      return { subject, session: (session || '').trim() || null };
    });
}

function push(root, branch) {
  execFileSync('git', ['push', 'origin', `HEAD:refs/heads/${branch}`], { cwd: root, stdio: 'inherit' });
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const verb = args._[0] || 'status';
  const root = repoRoot();
  const project = readProject(root);
  const base = args.base || `origin/${project?.baseBranch || 'main'}`;
  const branch = args.branch || git(['rev-parse', '--abbrev-ref', 'HEAD'], root);
  const session = args.session || process.env.AGENTIC_SESSION;
  git(['fetch', '--quiet', 'origin'], root, { allowFail: true });
  const remote = `origin/${branch}`;
  const commits = commitsBeyondBase(root, remote, base) ?? [];
  const s = batonState(commits);

  if (verb === 'status') {
    console.log(`baton for ${branch}: ${s.state}${s.holder ? ` (holder: ${s.holder}${s.reason ? `, ${s.reason}` : ''})` : ''}`);
    return;
  }
  if (!session) throw new Error('pass --session <id> or set AGENTIC_SESSION');
  const trailer = ['-m', `${TRAILER}: ${session}`];
  if (verb === 'take') {
    if (s.state === 'HELD' && s.holder !== session) {
      console.error(`HELD by ${s.holder}. Do not push. Ask the coordinator or the human.`);
      process.exit(1);
    }
    if (s.state === 'HELD') {
      console.log(`you already hold ${branch}`);
      return;
    }
    git(['commit', '--allow-empty', '-m', 'relay: take', ...trailer], root);
    try {
      push(root, branch);
    } catch {
      console.error('push rejected: another session took the baton first. You have done no work on it; stop and read.');
      process.exit(1);
    }
    console.log(`took ${branch}`);
    return;
  }
  if (verb === 'release') {
    if (s.holder !== session) throw new Error(`you do not hold ${branch} (holder: ${s.holder ?? 'none'})`);
    git(['commit', '--allow-empty', '-m', `relay: release ${args.reason || ''}`.trim(), ...trailer], root);
    push(root, branch);
    console.log(`released ${branch}. Note it in the PR's handoff comment too.`);
    return;
  }
  if (verb === 'rescue') {
    const ref = `relay-rescue/${branch}/${session}`;
    execFileSync('git', ['push', 'origin', `HEAD:refs/heads/${ref}`], { cwd: root, stdio: 'inherit' });
    console.log(`saved your commits to ${ref}. Post a note on the PR; the holder or the human decides what to bring in.`);
    return;
  }
  throw new Error(`unknown verb "${verb}": status, take, release or rescue`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (err) {
    console.error(`baton: ${err.message}`);
    process.exit(2);
  }
}

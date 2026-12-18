#!/usr/bin/env node
// baton: who may push this branch? One holder; taking it is an empty commit pushed without force.
//
//   node baton.mjs status  [--branch <name>] [--base origin/main]
//   node baton.mjs take    --session <id> [--human "<words + link>"]   (or AGENTIC_SESSION)
//   node baton.mjs release --session <id> --reason "paused | at gate | handed over"
//   node baton.mjs rescue  --session <id>          (after a rejected push: save your commits)
//
// The holder is the newest commit on the branch's first-parent line, beyond the base, that carries a
// `Session:` trailer. A tip commit "relay: release" frees it. No clock ever frees a baton.
import { execFileSync, spawnSync } from 'node:child_process';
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

/**
 * An empty claim commit built on the REMOTE tip (its own tree, the tip as parent), never on the local
 * HEAD: a clone that is behind, or a different branch checked out, still claims exactly what it saw.
 * Pushed without force, so it lands only if the tip has not moved: git's fast-forward rule is the lock.
 */
function claim(root, branch, remoteTip, message) {
  const sha = git(['commit-tree', `${remoteTip}^{tree}`, '-p', remoteTip, ...message], root);
  const r = spawnSync('git', ['push', '--quiet', 'origin', `${sha}:refs/heads/${branch}`], { cwd: root, encoding: 'utf8' });
  return { sha, ok: r.status === 0, stderr: r.stderr };
}

/** Bring the local branch up to the claim when that is a fast-forward; otherwise say what to do. */
function follow(root, branch, sha) {
  const current = git(['rev-parse', '--abbrev-ref', 'HEAD'], root);
  if (current !== branch) return `(${branch} is not checked out here; fetch it when you switch)`;
  const ff = spawnSync('git', ['merge', '--ff-only', '--quiet', sha], { cwd: root, encoding: 'utf8' });
  return ff.status === 0 ? '' : '(your local branch has commits the remote does not: merge the remote in before you push them)';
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
  const remoteTip = git(['rev-parse', '--verify', '--quiet', remote], root, { allowFail: true });
  if (verb === 'take') {
    if (s.state === 'HELD' && s.holder !== session) {
      console.error(`HELD by ${s.holder}. Do not push. Ask the coordinator or the human.`);
      process.exit(1);
    }
    if (s.state === 'HELD') {
      console.log(`you already hold ${branch}`);
      return;
    }
    // Parked at the merge gate: a push would void the card under review. The session that parked it
    // may take it back (the human answered "hold, fix X"); anyone else needs the human's word, quoted.
    const human = typeof args.human === 'string' ? args.human.trim() : '';
    if (s.state === 'RELEASED' && /^at gate\b/i.test(s.reason || '') && s.holder !== session && !human) {
      console.error(`${branch} is parked at the merge gate by ${s.holder}: a push would void the card under review. Ask the human, then pass --human "<their words + link>".`);
      process.exit(1);
    }
    const message = ['-m', 'relay: take', ...trailer, ...(human ? ['-m', `Human-Word: ${human}`] : [])];
    // A branch with no remote yet: the first push is the take, built on the local HEAD.
    const c = claim(root, branch, remoteTip || 'HEAD', message);
    if (!c.ok) {
      console.error('push rejected: the branch moved since you fetched (another session took it, or pushed). Nothing of yours was lost; fetch and read the baton again.');
      process.exit(1);
    }
    const note = follow(root, branch, c.sha);
    console.log(`took ${branch}${note ? ` ${note}` : ''}`);
    return;
  }
  if (verb === 'release') {
    if (s.state !== 'HELD' || s.holder !== session) throw new Error(`you do not hold ${branch} (${s.state}${s.holder ? `, holder: ${s.holder}` : ''})`);
    const ahead = git(['rev-list', '--count', `${remote}..HEAD`], root, { allowFail: true });
    if (git(['rev-parse', '--abbrev-ref', 'HEAD'], root) === branch && ahead && ahead !== '0') {
      throw new Error(`push your ${ahead} local commit(s) before releasing: a release must cover your work`);
    }
    const c = claim(root, branch, remoteTip, ['-m', `relay: release ${args.reason || ''}`.trim(), ...trailer]);
    if (!c.ok) throw new Error(`release rejected: the branch moved since you fetched (${c.stderr.trim()})`);
    const note = follow(root, branch, c.sha);
    console.log(`released ${branch}${note ? ` ${note}` : ''}. Note it in the PR's handoff comment too.`);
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

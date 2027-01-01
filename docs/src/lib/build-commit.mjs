// The commit this site is being built from, for the page's build tag (running-build.mjs). Node-only.

import { execFileSync } from 'node:child_process';

/**
 * The checked-out commit and its date in UTC. Both '' without git (a source archive), so the page says it
 * has no build number instead of guessing one. The date is the commit's, not the clock's: two builds of one
 * commit are the same copy. `changed` when tracked files differ from that commit, so a build of half-done work does not pass
 * for it. A new file git does not track yet is not seen: a build machine leaves such files too, and a clean build
 * must not say it has local changes. The desktop release writes its version into desktop/package.json before it builds, which is not such a change.
 * @param {string} repoRoot
 */
export function buildCommit(repoRoot) {
	const git = (/** @type {string[]} */ ...args) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
	try {
		const [hash, seconds] = git('show', '-s', '--format=%H %ct', 'HEAD').split(' ');
		const changed = git('status', '--porcelain', '--untracked-files=no', '--', '.', ':!desktop/package.json') !== '';
		return { commit: hash.slice(0, 7), date: new Date(Number(seconds) * 1000).toISOString().slice(0, 10), changed };
	} catch {
		return { commit: '', date: '', changed: false };
	}
}

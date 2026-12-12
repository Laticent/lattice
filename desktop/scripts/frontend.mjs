#!/usr/bin/env node
// Build the Studio the app ships: the engine bundles (`npm run build` at the repo root,
// which the docs site copies into its playground), then the docs site (`docs/dist`).
//
// Tauri runs this as `beforeBuildCommand`, so every `tauri build`, local or in CI, ships
// the Studio from the checkout it is built from. A stale `docs/dist` can never ship.
// Why this matters: plan #4024, slice D1.
//
// `--fast` builds the docs site with `build:e2e` for a quicker local loop. It skips the
// site's checks and points its policy at the dev server, so a release never uses it.

import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const fast = process.argv.includes('--fast');

function run(args, cwd) {
	console.log(`\n[desktop] ${cwd === repo ? '.' : 'docs'}$ npm ${args.join(' ')}`);
	// One command string through the shell: npm is `npm.cmd` on Windows, which Node spawns only
	// through a shell (CVE-2024-27980). The arguments are this script's own, never user input.
	const r = spawnSync(`npm ${args.join(' ')}`, { cwd, stdio: 'inherit', shell: true });
	if (r.status !== 0) {
		const why = r.error ? r.error.message : `exit ${r.status ?? r.signal}`;
		console.error(`[desktop] npm ${args.join(' ')} failed (${why}); the app was not built.`);
		process.exit(r.status || 1);
	}
}

const started = Date.now();
run(['run', 'build'], repo);
run(['run', fast ? 'build:e2e' : 'build'], resolve(repo, 'docs'));

// The window opens studio/ (tauri.conf.json). Fail here, not in a blank window.
const entry = resolve(repo, 'docs/dist/studio/index.html');
let built;
try {
	built = statSync(entry).mtimeMs;
} catch {
	console.error(`[desktop] ${entry} is missing after the docs build.`);
	process.exit(1);
}
if (built < started) {
	console.error(`[desktop] ${entry} is older than this build: the docs build did not write it.`);
	process.exit(1);
}
console.log(`[desktop] Studio built in ${Math.round((Date.now() - started) / 1000)} s.`);

// Playwright globalSetup: every browser the selected projects need is installed before a test
// runs. A missing browser is never a reason a test did not run.
//
// Only Chromium is baked into the cloud sandbox (/opt/pw-browsers). The `webkit-*` and `gecko`
// projects used to fail with "browserType.launch: Executable doesn't exist", and that error read
// as a fact about the environment: sessions reported 197 tests as "could not run here" when
// `npx playwright install` takes 32 seconds. So this step installs WebKit and Firefox when a
// selected project needs one and it is missing, and fails the run if the install does not take.
//
// Chromium is installed here too, when the build @playwright/test expects is missing. This used to
// say "never: the sandbox pins it", and the sandbox stopped doing so: on 2026-11-06 it shipped
// Chromium build 1243 while @playwright/test 1.56.1 expects 1194, so EVERY project failed in
// globalSetup and the suite never ran (followups.d/3043). Installing the expected build shadows
// nothing: Playwright keys each build by its own revision folder, and the version pin is still
// the browser pin. CI provisions every browser in its own workflow steps, so on CI this step
// only checks.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { chromium, firefox, webkit } from '@playwright/test';

/** @typedef {'chromium' | 'firefox' | 'webkit'} Engine */
const ENGINES = { chromium, firefox, webkit };

/**
 * The `--project` filters on the command line; empty = all. Playwright's flag is variadic
 * (`--project <project-name...>`), so `--project a b` selects both, as does `--project=a`
 * repeated.
 * @param {readonly string[]} argv
 * @returns {string[]}
 */
export function selectedProjects(argv) {
	const out = [];
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a.startsWith('--project=')) out.push(a.slice('--project='.length));
		else if (a === '--project') while (i + 1 < argv.length && !argv[i + 1].startsWith('-')) out.push(argv[++i]);
	}
	return out;
}

/**
 * Playwright's project filter: an exact name or a `*` glob, case-insensitive.
 * @param {string} name
 * @param {readonly string[]} filters
 */
export function matchesFilter(name, filters) {
	if (!filters.length) return true;
	return filters.some((f) => new RegExp(`^${f.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i').test(name));
}

/**
 * The engines the selected projects launch.
 * @param {{ projects: ReadonlyArray<{ name: string, use: { browserName?: Engine, defaultBrowserType?: Engine } }> }} config
 * @param {readonly string[]} filters
 * @returns {Set<Engine>}
 */
export function enginesFor(config, filters) {
	const out = new Set();
	for (const p of config.projects) {
		if (!matchesFilter(p.name, filters)) continue;
		out.add(p.use.browserName ?? p.use.defaultBrowserType ?? 'chromium');
	}
	return out;
}

/**
 * The engines to install: the ones the selected projects launch, plus Chromium every time. A spec on a
 * WebKit or Gecko project still exports through the CLI, which drives Chromium
 * (`PUPPETEER_EXECUTABLE_PATH: chromium.executablePath()`, code-copy-engines and five more specs). A
 * `--project=gecko` run on a fresh sandbox failed six of those cells with "Browser was not found at …
 * chromium-1255" (2026-12-14).
 * @param {Parameters<typeof enginesFor>[0]} config
 * @param {readonly string[]} filters
 * @returns {Set<Engine>}
 */
export function enginesToInstall(config, filters) {
	return new Set([...enginesFor(config, filters), 'chromium']);
}

/** @param {Engine} e */
const installed = (e) => fs.existsSync(ENGINES[e].executablePath());

// The CLI of the Playwright this config runs on, not whatever `npx` resolves from the current
// directory: from the repo root that would fetch another version and install another browser
// revision than the one the check looks for.
const PLAYWRIGHT_CLI = path.join(path.dirname(createRequire(import.meta.url).resolve('playwright/package.json')), 'cli.js');

/** @param {string[]} args */
function run(args) {
	const r = spawnSync(process.execPath, [PLAYWRIGHT_CLI, ...args], { stdio: 'inherit' });
	return r.status ?? 1;
}

/** @param {import('@playwright/test').FullConfig} config */
export default async function ensureBrowsers(config) {
	await ensureEngines([...enginesToInstall(config, selectedProjects(process.argv))]);
}

/**
 * Install each engine this Playwright copy cannot find, off CI, and throw if one is still missing.
 * Also what a node test that drives this copy calls before it launches WebKit or Firefox
 * (test/integration/export-nightly/npm-plugin-export-check.test.js).
 * @param {readonly Engine[]} engines
 * @param {string} [tag] the prefix of every line it prints
 */
export async function ensureEngines(engines, tag = '[e2e]') {
	const missing = engines.filter((e) => !installed(e));
	if (!missing.length) return;
	const installable = missing;
	if (installable.length && !process.env.CI) {
		console.log(`${tag} installing ${installable.join(', ')} (about 30 s, once per machine)…`);
		// The system libraries first: without them the binary installs and then cannot launch.
		// They need root on Linux; elsewhere (a developer's Mac) they are already there.
		if (process.platform === 'linux' && run(['install-deps', ...installable]) !== 0) {
			// A binary without its libraries downloads fine and then cannot launch, which is the
			// same dead end this step exists to remove: stop here and say how to fix it.
			throw new Error(
				`${tag} installing the system libraries for ${installable.join(', ')} failed (it needs root). ` +
					`Run: sudo npx playwright install-deps ${installable.join(' ')}. A missing browser is never a reason a test did not run.`,
			);
		}
		// The CDN drops a transfer now and then ("server closed connection", seen 2026-10-15);
		// a retry is what a person would do, so three attempts before the run fails.
		for (let attempt = 1; attempt <= 3 && installable.some((e) => !installed(e)); attempt++) {
			if (attempt > 1) console.log(`${tag} install attempt ${attempt} of 3…`);
			run(['install', ...installable.filter((e) => !installed(e))]);
		}
	}
	const still = missing.filter((e) => !installed(e));
	if (still.length) {
		throw new Error(
			`${tag} ${still.join(', ')} is not installed and this run needs it. ` +
				`Install it from docs/: npx playwright install-deps ${still.join(' ')} && npx playwright install ${still.join(' ')}.` +
				' A missing browser is never a reason a test did not run.',
		);
	}
}

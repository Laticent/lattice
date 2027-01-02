#!/usr/bin/env node
/**
 * Which release may feybon.studio serve next? (engineering/decisions/2027-01-01-app-updates.md §2)
 *
 * feybon.studio changes only with a release; every push to main goes to the test address instead. This decides, before
 * anything is built, whether `.github/workflows/studio-publish.yml` has a release to publish, and refuses one that would
 * take people back.
 *
 *   node tools/studio-release.js --at <commit>   after Release (publish): the engine tag that run put on its commit, if any
 *   node tools/studio-release.js --tag v1.0.1    by hand: this release
 *
 * It reads the live version from the page itself (`<meta name="feybon-build">`, docs/src/lib/running-build.mjs) and writes
 * `tag=` and `commit=` to $GITHUB_OUTPUT when there is something to publish.
 *
 * WHY IT LOOKS ONLY AT THE RUN'S OWN COMMIT. After a bad release is rolled back at Cloudflare, the newest tag is still the
 * bad one. Release (publish) also runs for pushes that release nothing. Taking "the newest tag" then would put the bad
 * release back. Only re-running that release's own run could still do it: RELEASE.md, "The Studio", says not to.
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const { compareVersions, isVersion } = require('./npm-dist-tag.js');

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

const LIVE_URL = 'https://feybon.studio/';

/** The version and commit a Studio page says it is, or null. PURE. */
function liveBuild(html) {
  const m = /<meta name="feybon-build" content="(\d+\.\d+\.\d+\S*) ([0-9a-f]{7,40}) /.exec(html);
  return m && isVersion(m[1]) ? { version: m[1], commit: m[2] } : null;
}

/** The release version a list of tags names (`v1.0.0-rc.3` → `1.0.0-rc.3`), or null. Only the engine's tag counts. PURE. */
function releaseIn(tags) {
  const versions = tags.map((t) => t.replace(/^v/, '')).filter((v, i) => tags[i].startsWith('v') && isVersion(v));
  return versions.sort(compareVersions).at(-1) ?? null;
}

/**
 * Publish `release` over `live`? `publish` says so; `error` marks a request a person made that must fail out loud, where
 * an automatic run only has nothing to do. PURE.
 * @param {{ version: string, commit: string, onMain: boolean } | null} release
 * @param {{ version: string, commit: string } | null} live what feybon.studio serves; null only when there is no release
 * @param {boolean} byHand
 */
function decide(release, live, byHand) {
  const no = (why) => ({ publish: false, error: byHand, why });
  if (!release) return no('This run released no new engine version.');
  // The job that builds it holds the Cloudflare key, so it runs merged code only.
  if (!release.onMain) return no(`v${release.version} is not a commit of main.`);
  const d = compareVersions(release.version, live.version);
  const candidate = release.version.includes('-');
  if (candidate && !live.version.includes('-')) return no(`${release.version} is a candidate, and feybon.studio already serves a release. Candidates stay on the test address.`);
  if (d < 0) return no(`feybon.studio serves ${live.version}, which is newer than ${release.version}. To go back, use Rollback at Cloudflare (RELEASE.md, "The Studio").`);
  if (d === 0 && !release.commit.startsWith(live.commit)) return no(`feybon.studio serves another build of ${live.version} (${live.commit}), made from main after that release. Publishing the tag would take people back; cut the next release.`);
  if (d === 0 && !byHand) return no(`feybon.studio already serves ${live.version}.`);
  return { publish: true, error: false, why: `feybon.studio goes from ${live.version} (${live.commit}) to ${release.version}.` };
}

async function readLive(get = fetch) {
  const res = await get(`${LIVE_URL}?release=${Date.now()}`, { signal: AbortSignal.timeout(30_000) });
  const live = res.ok ? liveBuild(await res.text()) : null;
  // Without the live version nothing here can tell forward from back, so nothing is published.
  if (!live) throw new Error(`${LIVE_URL} did not say which version it is (status ${res.status}). Nothing was published; run this again when it answers.`);
  return live;
}

/** `--at <commit>` or `--tag v<version>`, checked before git sees it. PURE. */
function parseArgs(argv) {
  const [flag, value = ''] = argv;
  const shape = { '--at': /^[0-9a-f]{40}$/, '--tag': /^v\d/ }[flag];
  if (argv.length !== 2 || !shape) throw new Error('usage: studio-release.js --at <commit> | --tag v<version>');
  if (!shape.test(value) || (flag === '--tag' && !releaseIn([value]))) throw new Error(`"${value}" is not a ${flag === '--at' ? 'commit' : 'release tag like v1.0.1'}`);
  return { byHand: flag === '--tag', value };
}

/** The release these tags name, as git knows it, or null. */
function releaseFromGit(tags) {
  const version = releaseIn(tags);
  if (!version) return null;
  const commit = git('rev-parse', '--verify', `refs/tags/v${version}^{commit}`);
  return { version, commit, onMain: spawnSync('git', ['merge-base', '--is-ancestor', commit, 'refs/remotes/origin/main']).status === 0 };
}

const append = (file, text) => file && fs.appendFileSync(file, text);

async function main() {
  const { byHand, value } = parseArgs(process.argv.slice(2));
  const release = releaseFromGit(byHand ? [value] : git('tag', '--points-at', value).split('\n'));
  const r = decide(release, release && (await readLive()), byHand);
  console.log(r.why);
  if (r.error) throw new Error(r.why);
  append(process.env.GITHUB_STEP_SUMMARY, `${r.why}\n`);
  if (r.publish) append(process.env.GITHUB_OUTPUT, `tag=v${release.version}\ncommit=${release.commit}\n`);
}

module.exports = { liveBuild, parseArgs, releaseIn, decide, readLive };

if (require.main === module) {
  main().catch((e) => {
    console.error(`::error::${e.message}`);
    process.exit(1);
  });
}

#!/usr/bin/env node
/**
 * Point an npm dist-tag at a version that is already published (RELEASE.md, "Moving a dist-tag").
 *
 * Release (publish) puts a release candidate under `next` and never moves `latest`. The owner ruled
 * on 2026-12-27 ("people should be getting rc2", then "Automate it") that moving `latest` to a
 * candidate is an explicit, separate step, run by .github/workflows/npm-dist-tag.yml with the CI
 * npm token. This is that step's logic, kept here so it is unit-testable with a stubbed npm.
 *
 * Order, and nothing writes until every guard passes for every target:
 *
 *   1. the version is a full semver version (`1.0.0-rc.2`, no `v`, no range);
 *   2. the tag is a plain name npm accepts: not a semver range (npm refuses `1`, `v1`, `x`), so
 *      `npm dist-tag add` never fails halfway through the targets;
 *   3. the package is in PUBLISH_SET, or `all-engine-group` (the engine and its lockstep names);
 *   4. `npm view <pkg>@<version> version` returns the version for EVERY target. One missing
 *      target refuses the whole run.
 *   5. no target's tag would move to a LOWER version than it names now (a rollback), unless
 *      `--allow-downgrade` says so. Every line prints the tag's current value, so the log always
 *      holds what to roll back to.
 *
 * Then, per target: a tag already on the version is reported and skipped; otherwise the tag is read
 * again (a release running beside this one may have moved it since the plan, which stops the run),
 * `npm dist-tag add <pkg>@<version> <tag>` (printed, not run, on a dry run), then `npm view <pkg>
 * dist-tags --json` must show the tag on the version, or the run fails with `::error::`.
 *
 * Usage: node tools/npm-dist-tag.js --package <name|all-engine-group> --version <x.y.z> [--tag latest] [--dry-run] [--allow-downgrade]
 * Exit 0: done (or nothing to do). Exit 1: refused or failed. The npm token is never read here;
 * npm takes it from .npmrc. Any output this prints passes through `redact` anyway.
 */
const { spawnSync } = require('node:child_process');
const { ENGINE, LOCKSTEP, PUBLISH_SET } = require('./release-packages.js');

/** The workflow's choice for the engine and the unscoped names that release in lockstep with it. */
const ENGINE_GROUP = 'all-engine-group';
const ENGINE_GROUP_MEMBERS = Object.freeze([ENGINE, ...Object.keys(LOCKSTEP)]);

class Refusal extends Error {}

// semver.org's own pattern for a version, anchored: no leading `v`, no `=`, no range.
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

function isVersion(v) {
  return typeof v === 'string' && v.length <= 256 && SEMVER.test(v);
}

/** One pre-release identifier against another: numeric ones compare as numbers and sort first. */
function compareIdentifier(a, b) {
  const na = /^\d+$/.test(a);
  const nb = /^\d+$/.test(b);
  if (na && nb) return Math.sign(Number(a) - Number(b));
  if (na !== nb) return na ? -1 : 1;
  return a === b ? 0 : a < b ? -1 : 1;
}

/** Two pre-release tags (`rc.2`); an absent one (a release) outranks any pre-release. */
function comparePrerelease(a, b) {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  const xa = a.split('.');
  const xb = b.split('.');
  for (let i = 0; i < Math.max(xa.length, xb.length); i++) {
    if (xa[i] === undefined || xb[i] === undefined) return xa[i] === undefined ? -1 : 1;
    const d = compareIdentifier(xa[i], xb[i]);
    if (d) return d;
  }
  return 0;
}

/** semver precedence: <0, 0 or >0. Both must be versions. Build metadata is ignored, as semver says. */
function compareVersions(a, b) {
  const pa = SEMVER.exec(a);
  const pb = SEMVER.exec(b);
  for (let i = 1; i <= 3; i++) {
    const d = Math.sign(Number(pa[i]) - Number(pb[i]));
    if (d) return d;
  }
  return comparePrerelease(pa[4], pb[4]);
}

/**
 * Why a tag name is refused, or null when it is fine. npm refuses a tag that `semver.validRange`
 * accepts. Rather than ship semver into a job with no `npm ci`, this allows a narrow shape (a
 * letter, then letters, digits, `.`, `_`, `-`) and refuses the shapes in it that are ranges: after
 * any number of leading `v`s (semver skips them all), a digit (`v1`, `vv1.0`) or an x-range (`x`,
 * `vx`, `X.x`). The unit test checks every short string over the risky characters against the real
 * semver: none this accepts is a valid range.
 */
function tagProblem(tag) {
  if (typeof tag !== 'string' || !/^[A-Za-z][A-Za-z0-9._-]{0,63}$/.test(tag)) {
    return `tag "${tag}" must start with a letter and hold only letters, digits, ".", "_" or "-" (at most 64)`;
  }
  const bare = tag.replace(/^v+/i, '');
  if (/^\d/.test(bare) || /^[xX](\.[xX\d*]+)*$/.test(bare)) {
    return `tag "${tag}" is a semver range, which npm refuses as a tag name`;
  }
  return null;
}

/** The packages a `--package` value names. Throws a Refusal for a name outside the publish set. */
function targetsFor(pkg) {
  if (pkg === ENGINE_GROUP) return [...ENGINE_GROUP_MEMBERS];
  if (PUBLISH_SET.includes(pkg)) return [pkg];
  throw new Refusal(`package "${pkg}" is not in PUBLISH_SET (tools/release-packages.js) and is not ${ENGINE_GROUP}`);
}

/** Replace the npm token's value, if any, wherever it appears in a string. */
function redact(text, env = process.env) {
  let out = String(text ?? '');
  for (const key of ['NODE_AUTH_TOKEN', 'NPM_TOKEN']) {
    const secret = env[key];
    if (secret && secret.length >= 8) out = out.split(secret).join('***');
  }
  return out;
}

/** The real npm runner: `npm <args>`, returning { status, stdout, stderr }. */
function spawnNpm(args) {
  const res = spawnSync('npm', args, { encoding: 'utf8' });
  if (res.error) return { status: 1, stdout: '', stderr: String(res.error.message) };
  return { status: res.status ?? 1, stdout: res.stdout || '', stderr: res.stderr || '' };
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** True when `pkg@version` is on the registry, false on a 404; throws when npm could not tell. */
function versionExists(npm, pkg, version) {
  const res = npm(['view', `${pkg}@${version}`, 'version', '--json']);
  if (res.status === 0) return parseJson(res.stdout.trim()) === version;
  if (/E404/.test(`${res.stdout}\n${res.stderr}`)) return false;
  throw new Error(`could not check ${pkg}@${version} on npm (exit ${res.status}): ${firstLine(res)}`);
}

/** The package's dist-tags as an object; throws when npm could not read them. */
function distTags(npm, pkg) {
  const res = npm(['view', pkg, 'dist-tags', '--json']);
  const tags = res.status === 0 ? parseJson(res.stdout.trim()) : undefined;
  if (!tags || typeof tags !== 'object' || Array.isArray(tags)) {
    throw new Error(`could not read the dist-tags of ${pkg} (exit ${res.status}): ${firstLine(res)}`);
  }
  return tags;
}

function firstLine(res) {
  return (res.stderr || res.stdout || '').trim().split('\n')[0] || 'no output';
}

/** The input guards: returns the targets, or throws a Refusal before npm is called. */
function checkInputs(pkg, version, tag) {
  if (!isVersion(version)) throw new Refusal(`version "${version}" is not a semver version (like 1.0.0-rc.2, no "v", no range)`);
  // npm drops build metadata, so `npm view pkg@1.0.0+b` answers for 1.0.0 and the check would misreport.
  if (version.includes('+')) throw new Refusal(`version "${version}" carries build metadata ("+..."), which npm ignores; give the version without it`);
  const problem = tagProblem(tag);
  if (problem) throw new Refusal(problem);
  return targetsFor(pkg);
}

/** Every target's current tag, after checking each has the version and none would roll back unasked. */
function planTargets({ npm, targets, version, tag, allowDowngrade, say }) {
  const missing = targets.filter((t) => !versionExists(npm, t, version));
  if (missing.length) {
    throw new Refusal(`not on npm: ${missing.map((t) => `${t}@${version}`).join(', ')}. Nothing was changed.`);
  }
  say(`every target has ${version} on npm`);
  const plan = targets.map((t) => ({ pkg: t, before: distTags(npm, t)[tag] }));
  const lower = plan.filter(({ before }) => isVersion(before) && compareVersions(version, before) < 0);
  if (lower.length && !allowDowngrade) {
    throw new Refusal(
      `${lower.map(({ pkg: t, before }) => `${t} "${tag}" is ${before}`).join(', ')}, above ${version}. ` +
        'Moving it down is a rollback: re-run with allow_downgrade (--allow-downgrade) if that is the intent. Nothing was changed.',
    );
  }
  for (const { pkg: t, before } of lower) say(`${t}: rollback allowed, "${tag}" goes down from ${before} to ${version}`);
  return plan;
}

/** Move one target's tag (or say what would move). Returns 'already' or 'changed'; throws on any failure. */
function moveOne({ npm, pkg: t, before, version, tag, dryRun, say }) {
  if (before === version) {
    say(`${t}: "${tag}" already points at ${version}; nothing to do`);
    return 'already';
  }
  const cmd = ['dist-tag', 'add', `${t}@${version}`, tag];
  const was = before ?? 'unset';
  if (dryRun) {
    say(`${t}: would run \`npm ${cmd.join(' ')}\` ("${tag}" is ${was} now)`);
    return 'changed';
  }
  // A release may run beside this one (its own concurrency group), so the tag can move after the plan read
  // it. Re-read it right before the add: if it moved, the plan (and its downgrade check) is stale.
  const now = distTags(npm, t)[tag];
  if (now !== before) {
    throw new Error(`${t}: "${tag}" moved from ${was} to ${now ?? 'unset'} since the plan; nothing more was changed. Re-run to plan again`);
  }
  say(`${t}: npm ${cmd.join(' ')} ("${tag}" was ${was})`);
  const res = npm(cmd);
  if (res.status !== 0) throw new Error(`npm dist-tag add failed for ${t}@${version} (exit ${res.status}): ${firstLine(res)}`);
  const after = distTags(npm, t)[tag];
  if (after !== version) throw new Error(`${t}: "${tag}" points at ${after ?? 'nothing'} after the add, not ${version}`);
  say(`${t}: verified, "${tag}" -> ${version}`);
  return 'changed';
}

/**
 * Run the whole step. `npm` is the runner (stubbed in tests); `log` and `error` receive every line.
 * Returns { code, changed, already } where `changed` lists the packages whose tag moved (or would,
 * on a dry run) and `already` those whose tag was in place.
 */
function run({ pkg, version, tag = 'latest', dryRun = false, allowDowngrade = false, npm = spawnNpm, log = console.log, error = console.error, env = process.env }) {
  const say = (line) => log(redact(line, env));
  const changed = [];
  const already = [];
  try {
    const targets = checkInputs(pkg, version, tag);
    say(`${dryRun ? 'DRY RUN: ' : ''}point "${tag}" at ${version} for ${targets.join(', ')}`);
    const plan = planTargets({ npm, targets, version, tag, allowDowngrade, say });
    for (const { pkg: t, before } of plan) {
      const outcome = moveOne({ npm, pkg: t, before, version, tag, dryRun, say });
      (outcome === 'already' ? already : changed).push(t);
    }
    say(
      dryRun
        ? `DRY RUN done: ${changed.length} would move, ${already.length} already in place. Re-run with dry_run off to apply.`
        : `done: ${changed.length} moved, ${already.length} already in place.`,
    );
    return { code: 0, changed, already };
  } catch (err) {
    error(`::error::${redact(err.message, env)}`);
    if (!(err instanceof Refusal) && changed.length) say(`moved before the failure: ${changed.join(', ')}`);
    return { code: 1, changed, already };
  }
}

/** `--package x --version y --tag z --dry-run` into options; unknown flags refuse. */
function parseArgs(argv) {
  const opts = { tag: 'latest', dryRun: false, allowDowngrade: false };
  const valued = { '--package': 'pkg', '--version': 'version', '--tag': 'tag' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--allow-downgrade') opts.allowDowngrade = true;
    else if (valued[a] && i + 1 < argv.length) opts[valued[a]] = argv[++i];
    else throw new Refusal(`unknown or incomplete argument: ${a}`);
  }
  return opts;
}

if (require.main === module) {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`::error::${err.message}`);
    process.exit(1);
  }
  process.exitCode = run(opts).code;
}

module.exports = { ENGINE_GROUP, ENGINE_GROUP_MEMBERS, Refusal, isVersion, compareVersions, tagProblem, targetsFor, redact, parseArgs, run };

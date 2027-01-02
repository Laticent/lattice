#!/usr/bin/env node
/**
 * Release orchestrator: Changesets versions and publishes the engine and its libraries.
 *
 * Run locally or from .github/workflows/release.yml (dispatch) and release-publish.yml (the push
 * the release PR's merge makes). ALL release logic lives here, so the workflows stay thin
 * triggers and every step is reproducible on a laptop.
 *
 * WHAT PUBLISHES. `tools/release-packages.js` PUBLISH_SET: `@laticent/feybon`, nineteen
 * libraries, each on its own version line, and the unscoped `feybon` and `faybon`, which share the
 * engine's version. Decision: engineering/decisions/2026-10-07-first-npm-release.md
 * §11, and issue #3449 for the owner's rulings.
 *
 * TWO PHASES, because `main` takes no direct pushes (the "Main Merge Queue" ruleset, #1439). The
 * release commit goes up as a PR like every other change; the tags are cut afterwards, on the
 * squashed commit the queue merged.
 *
 *   --prepare   cut the release COMMIT on the current branch. No tag, no publish, no push.
 *     1. Check the tree, the publish set (strict), every changeset and every fragment.
 *     2. Ask npm whether the engine's current version is published.
 *        - BOOTSTRAP (the engine is 1.0.0 or a 1.0.0-rc.N, not on npm, and untagged): the first
 *          release. Nothing is bumped: the engine ships at the version it carries and each library
 *          at its own (0.1.0). Pending fragments and changesets are archived into
 *          changelog/pre-release-archive.md, because the curated release-notes/1.0.0.md covers
 *          1.0.0 and its candidates. Each package's CHANGELOG.md gets its first section.
 *        - CANDIDATE (the engine is hand-set to X.Y.Z-rc.<N+1>, where X.Y.Z-rc.N is the newest candidate of
 *          X.Y.Z shipped and is on npm, or to X.Y.Z-rc.1 for a version above every release shipped): a release
 *          candidate. Any milestone can take as many rounds as it needs (RELEASE.md § Release candidates). `changeset version` versions the
 *          libraries as usual, then the engine's `fixed` group is pinned back to the candidate (versions,
 *          internal dependency ranges, the new CHANGELOG heading). A skip (rc.N+2) or a candidate at or
 *          below what shipped is refused.
 *        - A release candidate already on npm (X.Y.Z-rc.N) versions like any other release: a pending engine
 *          changeset promotes it to X.Y.Z (a `patch` always does; a bump that would pass X.Y.Z is refused).
 *        - Otherwise the engine's version must already be on npm; an unpublished one means the
 *          previous release never finished, and the fix is a Release (publish) run, not a bump.
 *     3. Convert every pending changelog.d/ fragment into a changeset for the engine
 *        (tools/changesets.js), then `changeset version`, then refresh package-lock.json.
 *     4. `npm run build`, then commit `release: <name>`.
 *
 *   --publish   on merged main: publish whatever is not on npm yet, then tag it.
 *     1. Check the tree, build:check, the publish set (strict).
 *     2. Plan: every publish-set package whose version is not on npm, or has no
 *        `<name>@<version>` tag. Nothing in the plan is a quiet no-op.
 *     3. If the engine is in the plan: refuse when `v<version>` already tags something (the
 *        August v1.0.0 tag must be retired first, slice D), write the GitHub Release notes and
 *        build the release zip. Both happen BEFORE anything reaches npm, so their failure leaves
 *        nothing half-published.
 *     4. `changeset publish` (`--tag next` when the engine ships a pre-release, so npm's `latest`
 *        is never moved to a candidate by us), in waves (publishInWaves): `feybon` waits until npm
 *        serves the engine version it pins, and `faybon` until npm serves that `feybon`, because
 *        npm's staged publishing releases a new package by itself while it holds the engine for
 *        approval (rc.2: `npx feybon` broke for 7 minutes). Within a wave, Changesets publishes in
 *        dependency rounds (@pnpm/deps.graph-sequencer: ftt and the other leaf libraries before
 *        cadenza, the engine after them) and stops at a failure. Provenance comes from
 *        NPM_CONFIG_PROVENANCE, which release-publish.yml sets.
 *     5. After each wave, ask npm about each package it just published, up to 9 times, 20 s apart
 *        (awaitOnNpm). Tag each package npm now has, plus `v<version>` for the engine; with --push,
 *        push only those tags. A package still missing from npm fails the run after the tags for the
 *        rest are pushed, so a re-run publishes only what is left. After a publish that exited 0, a
 *        missing package is probably held in npm's staged publishing (new or existing): the run ends
 *        with the owner's approval step, and an unscoped name it held back says what it waits for.
 *
 *   --plan      the publish gate: print the plan and write `release=true|false` to $GITHUB_OUTPUT.
 *
 * Flags:
 *   --dry-run      --prepare: print the plan, change nothing (safe on a dirty tree).
 *                  --publish: run everything with npm's dry-run on, tag locally, never push.
 *   --push         --publish: push the new tags to origin.
 *   --skip-checks  skip the build:check gate (CI ran it).
 *
 * Every phase writes `version=<engine version>` (and more) to $GITHUB_OUTPUT when it is set.
 */
const { spawnSync, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const cl = require('./changelog.js');
const cs = require('./changesets.js');
const rp = require('./release-packages.js');

const ROOT = path.resolve(__dirname, '..');
const NOTES_DIR = 'release-notes';
/** The one version the bootstrap release ships as it stands (or one of its release candidates). */
const BOOTSTRAP_VERSION = '1.0.0';
/** A release candidate of the bootstrap version: `1.0.0-rc.1`, `1.0.0-rc.2`, … (issue #3518, owner answer 1). */
const BOOTSTRAP_RC = /^1\.0\.0-rc\.[1-9]\d*$/;
/**
 * The npm dist-tag a pre-release publishes under. We never point `latest` at a candidate ourselves, but the registry
 * sets `latest` on a brand-new package's first publish anyway (verified on rc.1, RELEASE.md).
 */
const PRERELEASE_DIST_TAG = 'next';
const REPO_URL = 'https://github.com/Laticent/feybon';
const CHANGESET_BIN = path.join(ROOT, 'node_modules', '.bin', 'changeset');

// ── small helpers ────────────────────────────────────────────────────────────

/** Is this the first release's version: 1.0.0 itself or one of its release candidates? */
function isBootstrapVersion(version) {
  return version === BOOTSTRAP_VERSION || BOOTSTRAP_RC.test(String(version));
}

/** A semver pre-release carries a `-` before any `+build` suffix: `1.0.0-rc.1`, never `1.0.0`. */
function isPrerelease(version) {
  return String(version).split('+')[0].includes('-');
}

/** The version whose curated notes a release uses: `1.0.0-rc.1` → `1.0.0`. */
function notesVersion(version) {
  return String(version).split('+')[0].split('-')[0];
}

function git(args, opts = {}) {
  return execFileSync('git', args, { cwd: opts.cwd || ROOT, encoding: 'utf8', ...opts }).trim();
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: opts.cwd || ROOT, stdio: 'inherit', env: opts.env || process.env });
  if (r.status !== 0 && !opts.allowFail) {
    throw new Error(`\`${cmd} ${args.join(' ')}\` exited ${r.status}`);
  }
  return r.status;
}

function emit(outputs) {
  if (!process.env.GITHUB_OUTPUT) return;
  fs.appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(outputs).map(([k, v]) => `${k}=${v}\n`).join(''));
}

function tagExists(tag, cwd = ROOT) {
  return Boolean(git(['tag', '--list', tag], { cwd }));
}

/**
 * Is `name@version` on npm? `npm view` prints the version when it is and fails with E404 when it
 * is not; anything else (no network, a registry error) throws, because guessing "not published"
 * would re-run a bootstrap and guessing "published" would skip a publish.
 */
function npmHasVersion(name, version) {
  const r = spawnSync('npm', ['view', `${name}@${version}`, 'version', '--json'], { encoding: 'utf8' });
  if (r.status === 0) return r.stdout.trim().length > 0;
  if (/E404|404 Not Found|is not in this registry/.test(`${r.stdout}${r.stderr}`)) return false;
  throw new Error(`npm view ${name}@${version} failed (exit ${r.status}): ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' ')}`);
}

/** What a package needs on npm first: its `@laticent/` dependencies, and the version an unscoped name pins. */
function needsFirst(p) {
  return [...new Set([...(p.deps || []), ...(rp.LOCKSTEP[p.name] ? [rp.LOCKSTEP[p.name]] : [])])];
}

/**
 * The error a publish run ends with when packages are missing. After a failed `changeset publish`
 * (`status` other than 0), each one is a failure to retry. After one that exited 0, npm took each
 * package it was handed, so one it still does not serve is probably held in staged publishing, a new
 * package or an existing one: the owner approves it, dependencies first (`all`, the run's plan, carries
 * the dependency edges). Approving out of order puts a package live with a dependency npm cannot serve,
 * and installing it fails with `notarget` (`feybon` on 1.0.0-rc.2, 2026-12-27), so a package in `served`
 * whose dependency is held gets the loudest line. A package whose last lookup was a registry error
 * (`errored`) was never seen held: it gets the plain retry. An unscoped name the run held back (`withheld`,
 * publishInWaves) says what it waits for.
 */
function missingMessage(status, missing, { served = new Set(), errored = new Set(), withheld = new Set(), all = missing } = {}) {
  const id = (m) => `${m.name}@${m.version}`;
  if (status !== 0) {
    return `not on npm after \`changeset publish\` (exit ${status}): ${missing.map(id).join(', ')}. Re-run Release (publish) to retry only these.`;
  }
  const byName = new Map(all.map((p) => [p.name, p]));
  const depth = new Map();
  const rank = (name, seen = new Set()) => {
    if (depth.has(name)) return depth.get(name);
    if (seen.has(name)) return 0;
    seen.add(name);
    const deps = needsFirst(byName.get(name) || { name }).filter((d) => byName.has(d));
    const r = deps.length ? 1 + Math.max(...deps.map((d) => rank(d, seen))) : 0;
    depth.set(name, r);
    return r;
  };
  const unchecked = missing.filter((m) => errored.has(m.name));
  const waiting = missing.filter((m) => withheld.has(m.name));
  const held = missing.filter((m) => !errored.has(m.name) && !withheld.has(m.name))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  const lines = [];
  for (const p of all) {
    if (!served.has(p.name)) continue;
    for (const d of needsFirst(p)) {
      const h = held.find((m) => m.name === d);
      if (h) lines.push(`${p.name} is live, but ${id(h)}, which it depends on, is not: installing ${p.name} fails (notarget) until you approve ${id(h)}. Approve it first.`);
    }
  }
  for (const m of held) {
    lines.push(`${id(m)} is probably held in npm's staged publishing: approve it on npmjs.com → ${m.name} → Staged Packages (2FA), then re-run Release (publish).`);
  }
  if (held.length > 1) lines.push(`Approve them in this order: ${held.map((m) => m.name).join(', ')}.`);
  for (const m of waiting) {
    const dep = byName.get(rp.LOCKSTEP[m.name]) || { name: rp.LOCKSTEP[m.name], version: m.version };
    lines.push(served.has(dep.name)
      ? `${id(m)} was not published: a second publish in this run would hand npm the packages above again. The re-run publishes it.`
      : `${id(m)} was not published: it pins ${id(dep)}, which npm does not serve yet, and must not go live before it. The re-run after ${dep.name} is on npm publishes it.`);
  }
  if (unchecked.length) {
    lines.push(`npm could not be asked about ${unchecked.map(id).join(', ')} (a registry error on the last try). Re-run Release (publish) to check and retry only these.`);
  }
  return lines.join('\n');
}

function requireCleanTree(cwd = ROOT) {
  const dirty = git(['status', '--porcelain'], { cwd });
  if (dirty) throw new Error(`the working tree is dirty; commit or stash first:\n${dirty}`);
}

function fail(problems, what) {
  throw new Error(`${what}:\n  - ${problems.join('\n  - ')}`);
}

/** The shared pre-flight: the publish set, every changeset, every fragment. */
function preflight(root, { strict = true } = {}) {
  const problems = [
    ...rp.publishSetProblems({ strict, root }),
    ...cs.changesetProblems(path.join(root, cs.CHANGESET_DIRNAME)),
    ...cl.fragmentProblems(path.join(root, cl.FRAGMENT_DIRNAME)),
  ];
  return problems;
}

// ── changelog sections ───────────────────────────────────────────────────────

/**
 * Add `## <version>` with `body` to a package's CHANGELOG.md, where Changesets would put it: above
 * the newest version section, or at the end when there is none yet (so an intro paragraph under
 * the `# <name>` heading stays on top, and every later `changeset version` stacks below it).
 * Returns false when the section is already there.
 */
function prependChangelogSection(file, name, version, body) {
  const prior = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : `# ${name}\n`;
  // The whole version escaped, not only its dots: a version is data, and a `+` or `(` in a build
  // suffix would otherwise change the pattern.
  const escaped = String(version).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (new RegExp(`^## ${escaped}\\s*$`, 'm').test(prior)) return false;
  const block = `## ${version}\n\n${body.trim()}\n`;
  const at = prior.search(/^#{1,6}\s+\d+\.\d+/m);
  const next = at >= 0
    ? `${prior.slice(0, at)}${block}\n${prior.slice(at)}`
    : `${prior.replace(/\n+$/, '')}\n\n${block}`;
  fs.writeFileSync(file, next);
  return true;
}

function changelogHasVersion(file, version) {
  return fs.existsSync(file) && Boolean(cl.extractVersion(fs.readFileSync(file, 'utf8'), version));
}

/** The top-level bullets of `## <version>` in a package CHANGELOG, first line of each. */
function changelogFirstLines(file, version) {
  if (!fs.existsSync(file)) return [];
  const section = cl.extractVersion(fs.readFileSync(file, 'utf8'), version);
  if (!section) return [];
  return section.body
    .split('\n')
    .filter((l) => /^- \S/.test(l) && !/^- Updated dependencies/.test(l))
    .map((l) => l.slice(2).trim());
}

/**
 * The GitHub Release body for an engine release: the curated release-notes/<version>.md when it
 * exists (a candidate's banner goes under its `# ` title), then the packages published with it, built
 * from the first line of each entry; packages with the same one-line entry at one version share a line.
 */
function releaseNotes(root, version, items) {
  // A candidate's own curated notes win; without them it borrows the notes of the version it leads to.
  const own = path.join(root, NOTES_DIR, `${version}.md`);
  const curated = fs.existsSync(own) ? own : path.join(root, NOTES_DIR, `${notesVersion(version)}.md`);
  const out = [];
  const notes = fs.existsSync(curated) ? fs.readFileSync(curated, 'utf8').trim() : '';
  // A candidate's banner sits under the notes' own `# ` title, so the page opens with the product's name and
  // the banner reads as a note on it, not as a line floating above it.
  const [title, ...rest] = /^# /.test(notes) ? notes.split('\n') : ['', ...notes.split('\n')];
  if (title) out.push(title, '');
  if (isPrerelease(version)) {
    out.push(
      `> **This is a release candidate.** Until ${notesVersion(version)} ships, add \`@${PRERELEASE_DIST_TAG}\` to the package name ` +
      `in each command below, for example \`npx @laticent/feybon@${PRERELEASE_DIST_TAG} deck.md deck.pdf\` or ` +
      `\`npm install -g @laticent/feybon@${PRERELEASE_DIST_TAG}\`. These notes describe the final ${notesVersion(version)}.`,
      '',
    );
  }
  const body = rest.join('\n').trim();
  if (body) out.push(body, '');
  const engineFirst = [...items].sort((a, b) => (b.name === rp.ENGINE) - (a.name === rp.ENGINE) || a.name.localeCompare(b.name));
  out.push('## Packages in this release', '');
  // Packages whose whole entry is the same one line at the same version share one bullet, so a first release
  // of nineteen libraries reads as one line, not the same sentence nineteen times.
  const groups = new Map();
  for (const p of engineFirst) {
    const lines = changelogFirstLines(path.join(p.dir, 'CHANGELOG.md'), p.version);
    const key = lines.length === 1 && p.name !== rp.ENGINE ? `${p.version}\n${lines[0]}` : `\0${p.name}`;
    if (!groups.has(key)) groups.set(key, { version: p.version, lines, names: [] });
    groups.get(key).names.push(p.name);
  }
  for (const g of groups.values()) {
    const names = g.names.map((n) => `\`${n}\``);
    const label = names.length === 1 ? `${names[0]} ${g.version}` : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}, each ${g.version}`;
    if (g.lines.length === 1) out.push(`- ${label}: ${g.lines[0]}`);
    else out.push(`- ${label}`, ...g.lines.map((l) => `  - ${l}`));
  }
  const fitted = cl.fitReleaseBody(`${out.join('\n')}\n`, version);
  return fitted.body;
}

// ── prepare ──────────────────────────────────────────────────────────────────

/** A release candidate of any version: `X.Y.Z-rc.N`, N from 1, no leading zeros. */
const RC = /^(\d+\.\d+\.\d+)-rc\.([1-9]\d*)$/;

/** The N of `X.Y.Z-rc.N`, or NaN for any other version. */
function rcNumber(version) {
  const m = RC.exec(String(version));
  return m ? Number(m[2]) : Number.NaN;
}

/** The version a candidate leads to: `2.0.0-rc.3` → `2.0.0`. Null for anything that is not a candidate. */
function rcTarget(version) {
  const m = RC.exec(String(version));
  return m ? m[1] : null;
}

/** Compare two plain `X.Y.Z` versions numerically. Kept local: the publish gate loads this file before `npm ci`. */
function compareCore(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/**
 * Decide what this release is. Pure apart from `registry` and the tag lookup, both injectable.
 * @returns {{ mode: 'bootstrap'|'candidate'|'version', engine: object }}
 */
function releaseMode(root, {
  registry = npmHasVersion, hasTag = (t) => tagExists(t, root),
  engineTags = () => git(['tag', '--list', `${rp.ENGINE}@*`], { cwd: root }).split('\n').filter(Boolean),
} = {}) {
  const engine = rp.workspacePackages(root).find((p) => p.name === rp.ENGINE);
  if (!engine) throw new Error(`no workspace declares ${rp.ENGINE}`);
  const published = registry(engine.name, engine.version);
  const tagged = hasTag(`${engine.name}@${engine.version}`);
  // The bootstrap is the FIRST release only. Once any engine version is tagged (1.0.0-rc.1, say), a hand-set
  // 1.0.0 must not re-run it: it would archive the pending changesets unbumped and call 1.0.0 a "first
  // release". 1.0.0 comes from `changeset version` instead. A hand-set NEXT candidate is the one exception.
  const shipped = engineTags();
  if (!published && !tagged && isBootstrapVersion(engine.version) && !shipped.length) return { mode: 'bootstrap', engine };
  if (!published && !tagged && shipped.length && RC.test(engine.version)) {
    return { mode: 'candidate', engine: candidateCheck(engine, shipped, registry) };
  }
  if (!published) {
    if (!tagged && shipped.length && isBootstrapVersion(engine.version)) {
      throw new Error(
        `${engine.name}@${engine.version} is not on npm, but ${shipped.join(', ')} already shipped, so this is not the first release. ` +
        'Set the engine back to the version npm has and let a changeset move it (RELEASE.md § Release candidates).',
      );
    }
    throw new Error(
      `${engine.name}@${engine.version} is versioned but not on npm, so the previous release never finished. ` +
      'Run Release (publish) on main (workflow_dispatch) to publish it; do not cut another version on top.',
    );
  }
  return { mode: 'version', engine };
}

/**
 * A hand-set candidate must be exactly the next one: 1.0.0-rc.<N+1>, where rc.N is the highest engine version
 * tagged, every engine version tagged so far is a candidate (1.0.0 has not shipped), and npm has rc.N.
 */
function candidateCheck(engine, shipped, registry) {
  // The candidate's release commit already landed and its publish never finished: cutting it again would stack a
  // second `## <candidate>` section on the first. The fix is a Release (publish) run.
  if (changelogHasVersion(path.join(engine.dir, 'CHANGELOG.md'), engine.version)) {
    throw new Error(
      `${engine.name}@${engine.version} already has its CHANGELOG section, so its release commit landed but never reached npm. ` +
      'Run Release (publish) on main (workflow_dispatch) to publish it; do not cut it again.',
    );
  }
  const versions = shipped.map((t) => t.slice(`${rp.ENGINE}@`.length));
  checkTarget(engine, versions);
  checkRound(engine, versions, registry);
  checkPriorRelease(engine, versions, registry);
  return engine;
}

/** The target must sit above every release shipped, and `next` must never move backwards. */
function checkTarget(engine, versions) {
  const target = rcTarget(engine.version);
  const list = (vs) => vs.map((v) => `${rp.ENGINE}@${v}`).join(', ');
  // A candidate leads to a version above every release that shipped: 1.1.0-rc.1 after 1.0.0, never 1.0.0-rc.3.
  const passed = versions.filter((v) => /^\d+\.\d+\.\d+$/.test(v) && compareCore(v, target) >= 0);
  if (passed.length) {
    throw new Error(
      `${engine.name}@${engine.version} is a candidate for ${target}, but ${list(passed)} already shipped. ` +
      'A candidate comes before the release it leads to, never after it. Pick a higher target, or let a changeset move the engine.',
    );
  }
  // No candidate for 1.1.0 once a 2.0.0 candidate shipped.
  const higher = versions.filter((v) => rcTarget(v) && compareCore(rcTarget(v), target) > 0);
  if (higher.length) {
    throw new Error(
      `${engine.name}@${engine.version} is a candidate for ${target}, but ${list(higher)} already shipped under \`${PRERELEASE_DIST_TAG}\`, ` +
      'so it would move that tag backwards. Pick a target at or above the newest candidate line.',
    );
  }
}

/** The round must be the next one of its line (rc.1 for a new line), and the previous round must be on npm. */
function checkRound(engine, versions, registry) {
  const target = rcTarget(engine.version);
  const line = versions.filter((v) => rcTarget(v) === target);
  const highest = line.length ? Math.max(...line.map(rcNumber)) : 0;
  const want = `${target}-rc.${highest + 1}`;
  const n = rcNumber(engine.version);
  if (n <= highest) {
    throw new Error(`${engine.name}@${engine.version} is at or below ${target}-rc.${highest}, which already shipped. The next candidate is ${want}.`);
  }
  if (n > highest + 1) {
    const last = highest ? `${target}-rc.${highest} shipped last` : `no candidate of ${target} shipped yet`;
    throw new Error(`${engine.name}@${engine.version} skips a candidate: ${last}, so the next is ${want}.`);
  }
  if (highest && !registry(engine.name, `${target}-rc.${highest}`)) {
    throw new Error(
      `${rp.ENGINE}@${target}-rc.${highest} is tagged but not on npm, so that release never finished. ` +
      'Run Release (publish) on main (workflow_dispatch) first; do not cut another candidate on top.',
    );
  }
}

/**
 * The release before this one must have finished: its CHANGELOG section is written, so its version must be tagged and
 * on npm (a `release: v1.0.1` commit whose publish failed, say). Otherwise its changes would ship only under `next`.
 */
function checkPriorRelease(engine, versions, registry) {
  const log = path.join(engine.dir, 'CHANGELOG.md');
  if (!fs.existsSync(log)) return;
  const headings = fs.readFileSync(log, 'utf8').match(/^## (\d+\.\d+\.\d+\S*)[ \t]*$/gm) || [];
  const prior = headings.map((h) => h.slice(3).trim()).find((v) => v !== engine.version);
  if (prior && (!versions.includes(prior) || !registry(engine.name, prior))) {
    throw new Error(
      `${rp.ENGINE}@${prior}, the newest version in the engine's CHANGELOG, is not tagged and on npm, so that release never finished. ` +
      'Run Release (publish) on main (workflow_dispatch) first; do not cut a candidate on top.',
    );
  }
}

function bootstrapPrepare(root, { dry, date }) {
  const notes = path.join(root, NOTES_DIR, `${BOOTSTRAP_VERSION}.md`);
  if (!fs.existsSync(notes)) throw new Error(`the first release needs its curated notes at ${NOTES_DIR}/${BOOTSTRAP_VERSION}.md`);
  const fragments = cl.readFragments(path.join(root, cl.FRAGMENT_DIRNAME)).filter((f) => f.body.trim());
  const changesets = cs.readChangesets(path.join(root, cs.CHANGESET_DIRNAME));
  const pkgs = rp.publishable(root);
  const version = pkgs.find((p) => p.name === rp.ENGINE).version;
  const rc = isPrerelease(version);

  console.log(`Release plan: BOOTSTRAP — the first npm release, nothing is bumped.`);
  if (rc) console.log(`  pre-release: every package publishes under the npm \`${PRERELEASE_DIST_TAG}\` tag`);
  for (const p of pkgs) console.log(`  ${p.name}@${p.version}`);
  console.log(`  archive: ${fragments.length} fragment(s) and ${changesets.length} changeset(s) → changelog/pre-release-archive.md`);
  if (dry) return { name: `v${version}` };

  if (fragments.length || changesets.length) {
    const body = [
      fragments.length ? cs.fragmentsAsMarkdown(fragments) : '',
      changesets.length ? `### Changesets\n\n${cs.changesetsAsMarkdown(changesets) || '(empty changesets only)'}` : '',
    ].filter(Boolean).join('\n\n');
    cs.appendToArchive(
      `Folded into ${version} at release (${date})`,
      `Entries that landed after the Changesets cutover and before the first npm release. ${version} ships them; its notes are the curated \`release-notes/1.0.0.md\`, so they are archived here verbatim, as the earlier fragments were.`,
      body,
      path.join(root, 'changelog', 'pre-release-archive.md'),
    );
    for (const f of fragments) fs.rmSync(f.file);
    for (const c of changesets) fs.rmSync(c.file);
  }
  for (const p of pkgs) {
    const notesLink = `[release notes](${REPO_URL}/blob/main/${NOTES_DIR}/${BOOTSTRAP_VERSION}.md)`;
    let line;
    if (p.name !== rp.ENGINE) line = rc ? `- First release on npm, under the \`${PRERELEASE_DIST_TAG}\` tag with ${rp.ENGINE} ${version}.` : '- First release on npm.';
    else if (rc) line = `- Release candidate for ${BOOTSTRAP_VERSION}, on npm under the \`${PRERELEASE_DIST_TAG}\` tag: \`npm install ${rp.ENGINE}@${PRERELEASE_DIST_TAG}\`. What ${BOOTSTRAP_VERSION} does: ${notesLink}.`;
    else line = `- First release on npm. What it does, and how to install it: ${notesLink}.`;
    prependChangelogSection(path.join(p.dir, 'CHANGELOG.md'), p.name, p.version, line);
  }
  return { name: `v${version}` };
}

/** The engine's `fixed` group in .changeset/config.json (the engine alone when it has none). Exact names only. */
function engineGroup(root) {
  const config = JSON.parse(fs.readFileSync(path.join(root, cs.CHANGESET_DIRNAME, 'config.json'), 'utf8'));
  return (config.fixed || []).find((g) => g.includes(rp.ENGINE)) || [rp.ENGINE];
}

/** Each package's highest bump across the pending changesets and fragments, as the changesets declare it. */
function declaredBumps(changesets, fragments) {
  const rank = { none: 0, patch: 1, minor: 2, major: 3 };
  const bumps = new Map();
  const add = (name, type) => { if ((rank[type] || 0) > (rank[bumps.get(name)] || 0)) bumps.set(name, type); };
  for (const c of changesets) for (const r of cs.parseChangeset(c.text).releases || []) add(r.name, r.type);
  for (const f of fragments) add(rp.ENGINE, cs.fragmentBump(f));
  return bumps;
}

/**
 * Pin the engine's fixed group at the hand-set candidate after `changeset version` ran. Changesets cannot produce
 * 1.0.0-rc.<N+1> itself: any bump of a pre-release drops the suffix (1.0.0-rc.2 + patch is 1.0.0), and its pre
 * mode would also make every bumped 0.1.0 library a 0.1.1-rc.0. So it versions as usual and this undoes its move
 * on the group only: each member's version, every internal dependency on a member (its range prefix kept), and the
 * `## <version>` heading it wrote, which becomes `## <candidate>`. A member no changeset moved gets a written line.
 */
function pinCandidate(root, candidate, group, before) {
  for (const p of rp.workspacePackages(root)) {
    pinManifest(p, candidate, group);
    if (!group.includes(p.name)) continue;
    const log = path.join(p.dir, 'CHANGELOG.md');
    const moved = p.version !== before.get(p.name) && p.version !== candidate ? p.version : null;
    if (moved && changelogHasVersion(log, moved)) renameSection(log, moved, candidate, group);
    leadSection(log, p.name, candidate);
  }
}

/** One manifest: a group member's version, and every dependency on a member, its range prefix kept. */
function pinManifest(p, candidate, group) {
  const file = path.join(p.dir, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  let changed = group.includes(pkg.name) && pkg.version !== candidate;
  if (changed) pkg.version = candidate;
  for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
    for (const dep of group) {
      const m = String(pkg[field]?.[dep] ?? '').match(/^(\^|~|>=|=)?\d\S*$/);
      const pinned = m && `${m[1] || ''}${candidate}`;
      if (pinned && pkg[field][dep] !== pinned) { pkg[field][dep] = pinned; changed = true; }
    }
  }
  if (changed) fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}

/**
 * Rename the section Changesets just wrote, the first `## <moved>`, to `## <candidate>`; older sections stay as they
 * shipped. Its "Updated dependencies" lines name the group's members at the version Changesets picked: exact lines only.
 */
function renameSection(log, moved, candidate, group) {
  const text = fs.readFileSync(log, 'utf8');
  const head = new RegExp(`^## ${escapeRe(moved)}[ \\t]*$`, 'm').exec(text);
  const bodyAt = head.index + head[0].length;
  const nextAt = text.slice(bodyAt).search(/^## /m);
  const end = nextAt >= 0 ? bodyAt + nextAt : text.length;
  let section = `## ${candidate}${text.slice(bodyAt, end)}`;
  for (const dep of group) {
    section = section.replace(new RegExp(`^(\\s+- )${escapeRe(dep)}@${escapeRe(moved)}$`, 'gm'), `$1${dep}@${candidate}`);
  }
  fs.writeFileSync(log, `${text.slice(0, head.index)}${section}${text.slice(end)}`);
}

/**
 * Give a member's candidate section a line of its own when it has none: a new section when no changeset moved it,
 * or a lead line above "Updated dependencies", which the release notes skip.
 */
function leadSection(log, name, candidate) {
  const n = rcNumber(candidate);
  const target = rcTarget(candidate);
  const has = changelogHasVersion(log, candidate);
  if (has && changelogFirstLines(log, candidate).length) return;
  const first = !fs.existsSync(log) || !/^#{1,6}\s+\d+\.\d+/m.test(fs.readFileSync(log, 'utf8')) || (has && countVersionSections(log) === 1);
  const line = name === rp.ENGINE
    ? `- Release candidate ${n} for ${target}, on npm under the \`${PRERELEASE_DIST_TAG}\` tag: \`npm install ${rp.ENGINE}@${PRERELEASE_DIST_TAG}\`.`
    : `- ${first ? 'First release on npm' : `Release candidate ${n} for ${target}`}, under the \`${PRERELEASE_DIST_TAG}\` tag with ${rp.ENGINE} ${candidate}.`;
  if (!has) return void prependChangelogSection(log, name, candidate, line);
  const text = fs.readFileSync(log, 'utf8');
  fs.writeFileSync(log, text.replace(new RegExp(`^## ${escapeRe(candidate)}[ \\t]*\\n`, 'm'), (h) => `${h}\n${line}\n`));
}

function escapeRe(v) {
  return String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countVersionSections(file) {
  return (fs.readFileSync(file, 'utf8').match(/^## \d+\.\d+/gm) || []).length;
}

/**
 * What feybon.studio is built from: the paths whose push publishes the test Studio (.github/workflows/studio-test-publish.yml;
 * studio-publish.workflow.test.js holds the two lists together). Left out: what no one sees there, which is site pages
 * (feybon.com follows main), tests, and notes under docs/. A Markdown file elsewhere counts: the chat reads the design skills.
 */
const STUDIO_SOURCES = [
  'docs', 'lib', 'palettes', 'assets/fonts', 'exemplars', 'examples/media', 'feybon.js', 'package-lock.json',
  'design/skills', 'design/kit', 'design/editorial.md', 'design/design-principles.md',
  'tools/build-*-core.js', 'tools/lib/share-esm.js', 'tools/lib/lastra-closure.js', 'tools/prepare.js',
];
const NOT_STUDIO = [
  ':!docs/src/content', ':!docs/src/test', ':!docs/scripts/ios-safari', ':!docs/e2e*', ':!docs/route-budget*', ':!docs/*.md',
  ':!*.test.*', ':!*package.json',
];

/**
 * feybon.studio changes only when the engine's version does, and a Studio change names no package (.changeset/README.md).
 * So when the Studio changed since the engine's tag and no pending entry names the engine, this release would leave it old
 * without a word. Then a patch goes along. Returns the changed files, [] when nothing has to be added.
 *
 * Not while a release candidate is out: a patch would promote it to the release (checkPromotion). Nothing is lost there,
 * because the next candidate or the release itself takes everything along.
 */
function studioLeftBehind(root, engine, bumps) {
  if (bumps.has(rp.ENGINE)) return [];
  const tag = `v${engine.version}`;
  if (!tagExists(tag, root)) throw new Error(`no tag ${tag}, so this cannot tell whether the Studio changed since the last release. Fetch the tags (git fetch --tags).`);
  return git(['diff', '--name-only', tag, 'HEAD', '--', ...STUDIO_SOURCES, ...NOT_STUDIO], { cwd: root }).split('\n').filter(Boolean);
}

/** The engine patch that takes the Studio along; '' when none is needed. Prints why. */
function studioPatch(root, engine, bumps) {
  const changed = studioLeftBehind(root, engine, bumps);
  if (!changed.length) return '';
  const what = `${changed.length} file(s) of the Studio changed since v${engine.version} (${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ', …' : ''})`;
  if (isPrerelease(engine.version)) {
    console.warn(`warning: ${what}. This release has no new engine version, so feybon.studio stays as it is until the next candidate or ${rcTarget(engine.version) ?? 'the release'}.`);
    return '';
  }
  console.log(`  ${what}, and no entry names ${rp.ENGINE}. feybon.studio changes only with a new engine version, so a patch goes along.`);
  return `---\n"${rp.ENGINE}": patch\n---\n\nThe Studio at feybon.studio gets its latest fixes and improvements.\n`;
}

/** What this release takes: the pending fragments and changesets, and the engine patch that brings the Studio, if any. */
function pendingEntries(root, { engine, candidate }) {
  const fragments = cl.readFragments(path.join(root, cl.FRAGMENT_DIRNAME)).filter((f) => f.body.trim());
  const changesets = cs.readChangesets(path.join(root, cs.CHANGESET_DIRNAME))
    .filter((c) => (cs.parseChangeset(c.text).releases || []).length);
  const patch = candidate ? '' : studioPatch(root, engine, declaredBumps(changesets, fragments));
  const any = Boolean(fragments.length || changesets.length || patch);
  // A candidate always has something to release: the engine itself, moved by hand.
  if (!any && !candidate) throw new Error('nothing to release: no pending changeset in .changeset/ and no fragment in changelog.d/.');
  return { fragments, changesets, patch, any };
}

function versionPrepare(root, { dry, date, engine, lock = true, candidate = null }) {
  const { fragments, changesets, patch, any } = pendingEntries(root, { engine, candidate });
  const group = candidate ? engineGroup(root) : [];
  printPlan(root, { changesets, fragments, candidate, group });
  if (dry) {
    console.log('  (dry run: `changeset version` would run next; `npm run release:status` previews the bumps)');
    return { name: candidate ? `v${candidate}` : '(dry run)' };
  }
  const before = new Map(rp.workspacePackages(root).map((p) => [p.name, p.version]));
  cs.convertFragments({ fragmentDir: path.join(root, cl.FRAGMENT_DIRNAME), changesetDir: path.join(root, cs.CHANGESET_DIRNAME) });
  if (patch) fs.writeFileSync(path.join(root, cs.CHANGESET_DIRNAME, 'the-studio-goes-along.md'), patch);
  if (any) run(CHANGESET_BIN, ['version'], { cwd: root });
  if (candidate) pinCandidate(root, candidate, group, before);
  if (lock) run('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: root });
  const afterAll = rp.workspacePackages(root);
  const after = afterAll.find((p) => p.name === rp.ENGINE);
  if (!candidate) checkPromotion(engine, after, { changesets, fragments });
  const majors = afterAll.filter((p) => crossesMajor(before.get(p.name), p.version)).map((p) => `${p.name} ${before.get(p.name)} → ${p.version}`);
  if (candidate) return { name: `v${candidate}`, majors };
  return { name: after.version !== engine.version ? `v${after.version}` : `libraries-${date}`, majors };
}

/** The plan a prepare prints: the mode, what is pending and, for a candidate, what each library does. */
function printPlan(root, { changesets, fragments, candidate, group }) {
  const tally = {};
  for (const f of fragments) tally[cs.fragmentBump(f)] = (tally[cs.fragmentBump(f)] || 0) + 1;
  if (candidate) {
    console.log(`Release plan: CANDIDATE ${candidate}, the next release candidate. Everything publishes under the npm \`${PRERELEASE_DIST_TAG}\` tag.`);
    console.log(`  pinned at ${candidate}: ${group.join(', ')}`);
  } else {
    console.log('Release plan: version with Changesets.');
  }
  console.log(`  changesets: ${changesets.length} pending`);
  console.log(`  fragments:  ${fragments.length} to convert into ${rp.ENGINE} changesets ${JSON.stringify(tally)}`);
  if (!candidate) return;
  const bumps = declaredBumps(changesets, fragments);
  const libs = rp.publishable(root).filter((p) => !group.includes(p.name));
  const moving = libs.filter((p) => bumps.has(p.name));
  for (const p of moving) console.log(`  ${p.name}@${p.version}: ${bumps.get(p.name)} bump`);
  console.log(moving.length
    ? `  every other library (${libs.length - moving.length}) stays at its version, unless Changesets patches it as a dependent`
    : `  libraries: none pending, so all ${libs.length} stay at their versions (already on npm; not republished)`);
}

/**
 * A release candidate becomes the release only on purpose, and only the release it leads to. A library changeset
 * alone can still move the engine, because Changesets patches a dependent whose range the library leaves, and
 * semver's patch of 1.0.0-rc.1 is 1.0.0: that would publish 1.0.0 to `latest` as a side effect. Fragments all become
 * engine changesets, so they count as naming it. And semver's major of 1.3.0-rc.2 is 2.0.0, past its target.
 */
function checkPromotion(engine, after, { changesets, fragments }) {
  if (!isPrerelease(engine.version) || isPrerelease(after.version)) return;
  const namesEngine = fragments.length > 0
    || changesets.some((c) => (cs.parseChangeset(c.text).releases || []).some((r) => r.name === rp.ENGINE));
  if (!namesEngine) {
    throw new Error(
      `this release would move ${rp.ENGINE} ${engine.version} → ${after.version} although no pending changeset names the engine ` +
      '(a library bump left the engine\'s dependency range). The real release needs its own engine changeset; add one, or hold the ' +
      'library bump. Discard this working tree: nothing was committed.',
    );
  }
  const target = rcTarget(engine.version);
  if (target && after.version !== target) {
    throw new Error(
      `this release would move ${rp.ENGINE} ${engine.version} → ${after.version}, past ${target}, the version the candidate leads to. ` +
      `Promote it with a \`patch\` engine changeset, which always lands on ${target} (RELEASE.md § Release candidates). ` +
      'Discard this working tree: nothing was committed.',
    );
  }
}

/**
 * Does `from` → `to` cross a major line? For a 0.x package, reaching 1.0.0 counts: it ends the 0.x line.
 * A release that does waits for a human merge (release.yml), because the number is a promise to every user
 * and the old tool's history shows how often an entry is marked breaking by mistake (95 of 1,674 fragments).
 */
function crossesMajor(from, to) {
  if (!from || !to || from === to) return false;
  return Number(String(to).split('.')[0]) > Number(String(from).split('.')[0]);
}

function prepare({ root = ROOT, dry = false, skipChecks = false, registry, hasTag, build = true } = {}) {
  const problems = preflight(root);
  if (problems.length) {
    if (!dry) fail(problems, 'release refused');
    console.warn(`warning: a real --prepare would refuse:\n  - ${problems.join('\n  - ')}\n`);
  }
  if (!dry) {
    requireCleanTree(root);
    if (!skipChecks) run(process.execPath, [path.join(root, 'tools', 'build.js'), '--check', '--exclude-uncommitted'], { cwd: root });
  }
  const date = new Date().toISOString().slice(0, 10);
  const { mode, engine } = releaseMode(root, { registry, hasTag });
  const { name, majors = [] } = mode === 'bootstrap'
    ? bootstrapPrepare(root, { dry, date })
    : versionPrepare(root, { dry, date, engine, candidate: mode === 'candidate' ? engine.version : null });
  if (dry) {
    console.log('\n[dry-run] no files changed.');
    return { mode, name };
  }
  if (build) run('npm', ['run', 'build'], { cwd: root });

  // The release surface: every manifest, every package CHANGELOG, the lock, both entry folders
  // and the archive. Anything else the build touched means the tree was stale before the release.
  const surface = [
    'package-lock.json', cs.CHANGESET_DIRNAME, cl.FRAGMENT_DIRNAME, 'changelog/pre-release-archive.md',
    ...rp.workspacePackages(root).flatMap((p) => [path.join(p.rel, 'package.json'), path.join(p.rel, 'CHANGELOG.md')]),
  ].filter((f) => fs.existsSync(path.join(root, f)) || git(['ls-files', f], { cwd: root }));
  git(['add', '--all', '--', ...surface], { cwd: root });
  const stray = git(['status', '--porcelain'], { cwd: root }).split('\n').filter((l) => l && l[1] !== ' ').map((l) => l.slice(3));
  if (stray.length) {
    throw new Error(`the build changed files outside the release surface:\n  ${stray.join('\n  ')}\n\`npm run build\` on a clean tree should be a no-op.`);
  }
  git(['commit', '-m', `release: ${name}`], { cwd: root });
  const version = rp.workspacePackages(root).find((p) => p.name === rp.ENGINE).version;
  emit({ version, name, branch: `release/${name}`, needs_review: String(majors.length > 0), majors: majors.join('; ') });
  if (majors.length) console.log(`\nMajor version crossed, so the release PR will NOT auto-merge:\n  ${majors.join('\n  ')}`);
  console.log(`\nPrepared ${name} (${mode}). Next: push the branch, open the PR, let the queue merge it; Release (publish) takes over.`);
  return { mode, name, version, majors };
}

// ── publish ──────────────────────────────────────────────────────────────────

/** What a publish run has to do: each publish-set package not on npm, or not tagged. */
function publishPlan(root, { registry = npmHasVersion, hasTag = (t) => tagExists(t, root) } = {}) {
  return rp.publishable(root)
    .map((p) => ({ ...p, onNpm: registry(p.name, p.version), tagged: hasTag(`${p.name}@${p.version}`) }))
    .filter((p) => !p.onNpm || !p.tagged);
}

function planCommand({ root = ROOT, registry, hasTag } = {}) {
  const problems = rp.publishSetProblems({ strict: true, root });
  if (problems.length) fail(problems, 'publish refused');
  const plan = publishPlan(root, { registry, hasTag });
  const engine = rp.workspacePackages(root).find((p) => p.name === rp.ENGINE);
  for (const p of plan) console.log(`  ${p.name}@${p.version}${p.onNpm ? ' (on npm; tag only)' : ''}`);
  if (!plan.length) console.log('Nothing to publish: every package is on npm and tagged.');
  // engine_due: the engine's GitHub Release is still to come, so the workflow checks its name is free first.
  const engineDue = plan.some((p) => p.name === rp.ENGINE) && !(hasTag || ((t) => tagExists(t, root)))(`v${engine.version}`);
  emit({ release: plan.length ? 'true' : 'false', version: engine.version, engine_due: String(engineDue) });
  return plan;
}

/** Block the thread for `ms`: the release runs as one synchronous script. Tests inject their own. */
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Ask npm about every package in `items`, up to `polls` times, `intervalMs` apart, and return the names it
 * serves. A package can read as a 404 for a little while after `npm publish` succeeds: the registry's edge
 * cache answered the plan's lookup a minute earlier, or the owner approved it from staging seconds ago
 * (staging released rc.2's `feybon` 126 s after it was staged, so 9 checks 20 s apart cover 160 s). Returns `{ seen, errored }`: `seen` names the packages npm
 * serves. One round asks about every package still missing, so the
 * wait does not grow with the number of packages. A registry error (a timeout, a 5xx) counts as "not yet",
 * never as a crash: by now npm may already hold every package, and throwing would skip pushing the tags and
 * writing the workflow outputs. `errored` names the packages whose last lookup was such an error.
 */
function awaitOnNpm(registry, items, { polls = 9, intervalMs = 20000, wait = sleepSync } = {}) {
  const seen = new Set();
  const errored = new Set();
  for (let i = 0; i < polls; i++) {
    for (const p of items) {
      if (seen.has(p.name)) continue;
      try {
        if (registry(p.name, p.version)) seen.add(p.name);
        errored.delete(p.name);
      } catch {
        errored.add(p.name); // not yet; the next round asks again
      }
    }
    if (seen.size === items.length) break;
    if (i < polls - 1) wait(intervalMs);
  }
  return { seen, errored };
}

/**
 * Run `changeset publish` with `held` marked private, so Changesets skips them, then put every manifest
 * back byte for byte, even when the publish throws.
 */
function publishWithout(held, publish) {
  const saved = held.map((p) => [path.join(p.dir, 'package.json'), fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8')]);
  try {
    for (const [file, text] of saved) fs.writeFileSync(file, `${JSON.stringify({ ...JSON.parse(text), private: true }, null, 2)}\n`);
    return publish();
  } finally {
    for (const [file, text] of saved) fs.writeFileSync(file, text);
  }
}

/**
 * Publish the plan in waves, so an unscoped name never goes live ahead of the version it pins. npm's staged
 * publishing releases a new package by itself within a minute or two while it holds the engine for the
 * owner's approval (registry times: rc.1's libraries 76 s; rc.2's `faybon` 76 s and `feybon` 126 s after
 * staging, the engine held until the owner approved it 8 minutes later), so the approval order cannot
 * protect `npx feybon`. Each wave leaves out a LOCKSTEP name whose pinned version this run publishes and npm
 * does not serve yet, then asks npm (awaitOnNpm) about what it just published. The next wave runs only when
 * npm serves everything handed to it so far: a second `changeset publish` would try a held package again.
 * Without staging, the run is one `changeset publish` per lockstep level (engine, `feybon`, `faybon`).
 * A dry run counts a successful `changeset publish` as "would publish".
 * Returns `onNpmNow(p)` and `failure(missing)`, the error message for what is still missing.
 */
function publishInWaves(plan, { root, changesetBin, publishArgs, env, dry, registry, polls, pollMs, wait }) {
  const inRun = new Set(plan.filter((p) => !p.onNpm).map((p) => p.name));
  const served = new Set(plan.filter((p) => p.onNpm).map((p) => p.name));
  const errored = new Set();
  let pending = plan.filter((p) => !p.onNpm);
  let status = 0;
  while (pending.length) {
    const ready = (p) => !rp.LOCKSTEP[p.name] || !inRun.has(rp.LOCKSTEP[p.name]) || served.has(rp.LOCKSTEP[p.name]);
    const wave = pending.filter(ready);
    if (!wave.length) break;
    pending = pending.filter((p) => !ready(p));
    // The engine's `prepack` runs `npm run build`, whose ownership guard refuses a private publish-set package
    // unless the release says it holds it back.
    const waveEnv = { ...env, FEYBON_RELEASE_HELD: pending.map((p) => p.name).join(',') };
    status = publishWithout(pending, () => run(changesetBin, publishArgs, { cwd: root, env: waveEnv, allowFail: true }));
    // Ask npm even after a failed publish: Changesets publishes round by round, so some packages may be live.
    const { seen, errored: lost } = dry ? { seen: new Set(status === 0 ? wave.map((p) => p.name) : []), errored: new Set() }
      : awaitOnNpm(registry, wave, { polls, intervalMs: pollMs, wait });
    for (const n of seen) served.add(n);
    for (const n of lost) errored.add(n);
    if (status !== 0 || wave.some((p) => !served.has(p.name))) break;
  }
  const withheld = new Set(pending.map((p) => p.name));
  return {
    onNpmNow: (p) => served.has(p.name),
    failure: (missing) => missingMessage(status, missing, { served, errored, withheld, all: plan }),
  };
}

function publish({
  root = ROOT, dry = false, push = false, skipChecks = false, registry = npmHasVersion, hasTag, polls, pollMs, wait,
  changesetBin = CHANGESET_BIN,
} = {}) {
  hasTag = hasTag || ((t) => tagExists(t, root));
  if (!dry) requireCleanTree(root);
  if (!skipChecks) run(process.execPath, [path.join(root, 'tools', 'build.js'), '--check', '--exclude-uncommitted'], { cwd: root });
  const problems = rp.publishSetProblems({ strict: true, root });
  if (problems.length) fail(problems, 'publish refused');

  const plan = publishPlan(root, { registry, hasTag });
  if (!plan.length) {
    console.log('Nothing to publish: every package is on npm and tagged.');
    emit({ release: 'false', engine_released: 'false' });
    return { published: [], tags: [] };
  }
  console.log(`Publish plan${dry ? ' (DRY RUN: npm publish --dry-run, local tags only)' : ''}:`);
  for (const p of plan) console.log(`  ${p.name}@${p.version}${p.onNpm ? ' (already on npm; tag only)' : ''}`);

  const engine = plan.find((p) => p.name === rp.ENGINE);
  const vtag = engine ? `v${engine.version}` : null;
  // The engine's GitHub Release is due when `v<version>` does not exist yet. That covers the normal
  // run and the recovery run whose engine reached npm before the job died.
  const releaseDue = Boolean(engine && !hasTag(vtag));
  let notesFile = null;
  if (engine && !engine.onNpm && !releaseDue) {
    throw new Error(
      `${vtag} already tags ${git(['rev-list', '-n', '1', vtag], { cwd: root }).slice(0, 9)}, but ${engine.name}@${engine.version} ` +
      'is not on npm. That is the August tag: retire it first (issue #3449, release-day step 3: run the Retire the August tag ' +
      `workflow, which deletes ${vtag} and its Release). Nothing was published.`,
    );
  }
  // Only a release commit can unlock a publish: each package going to npm must carry its `## <version>`
  // section, which `changeset version` (or the first release) writes in the release PR. Without this, a push
  // to main after the August tag was retired could publish whatever main held, with no changelog for it.
  const unprepared = plan.filter((p) => !p.onNpm && !changelogHasVersion(path.join(p.dir, 'CHANGELOG.md'), p.version));
  if (unprepared.length) {
    throw new Error(
      `${unprepared.map((p) => `${p.name}@${p.version}`).join(', ')} ha${unprepared.length === 1 ? 's' : 've'} no \`## <version>\` ` +
      'section in its CHANGELOG.md, so this is not a release commit. Cut one with Release (prepare). Nothing was published.',
    );
  }
  if (releaseDue) {
    if (isBootstrapVersion(engine.version) && !fs.existsSync(path.join(root, NOTES_DIR, `${BOOTSTRAP_VERSION}.md`))) {
      throw new Error(`${NOTES_DIR}/${BOOTSTRAP_VERSION}.md is missing; the first release ships its curated notes. Nothing was published.`);
    }
    // Notes and zip BEFORE npm: either failing must leave nothing half-published.
    fs.mkdirSync(path.join(root, 'release'), { recursive: true });
    notesFile = path.join(root, 'release', `notes-${vtag}.md`);
    // The release's packages: this run's plan, plus any a previous attempt at this same commit already
    // published and tagged (a recovery run), so the notes list the whole release, not only what was left.
    const atHead = new Set(git(['tag', '--points-at', 'HEAD'], { cwd: root }).split('\n').filter(Boolean));
    const shipped = rp.publishable(root).filter((p) => plan.some((q) => q.name === p.name) || atHead.has(`${p.name}@${p.version}`));
    fs.writeFileSync(notesFile, releaseNotes(root, engine.version, shipped));
    run(process.execPath, [path.join(root, 'tools', 'build-release-zip.js'), '--skip-check'], { cwd: root });
  }

  const env = { ...process.env };
  if (dry) env.npm_config_dry_run = 'true';
  // A pre-release engine takes the whole run to `next`: the libraries it ships with are its candidates too.
  // A libraries-only run keeps npm's default.
  // A recovery run at the candidate's own commit (the engine published and tagged, a library left over) is
  // still the candidate's run: the engine's tag on HEAD says so.
  const workspaceEngine = rp.workspacePackages(root).find((p) => p.name === rp.ENGINE);
  const engineAtHead = git(['tag', '--points-at', 'HEAD'], { cwd: root }).split('\n').includes(`${rp.ENGINE}@${workspaceEngine.version}`);
  const prerelease = isPrerelease(workspaceEngine.version) && Boolean(engine || engineAtHead);
  const publishArgs = prerelease ? ['publish', '--tag', PRERELEASE_DIST_TAG] : ['publish'];
  const { onNpmNow, failure } = publishInWaves(plan, { root, changesetBin, publishArgs, env, dry, registry, polls, pollMs, wait });

  // Tag what npm now has.
  const tags = [];
  const missing = [];
  for (const p of plan) {
    const onNpm = onNpmNow(p);
    if (!onNpm) { missing.push(p); continue; }
    const t = `${p.name}@${p.version}`;
    if (!hasTag(t)) git(['tag', t], { cwd: root });
    tags.push(t);
  }
  const engineReleased = releaseDue && !missing.some((m) => m.name === engine.name);
  if (engineReleased && !hasTag(vtag)) { git(['tag', vtag], { cwd: root }); tags.push(vtag); }
  if (push && !dry && tags.length) run('git', ['push', 'origin', ...tags.map((t) => `refs/tags/${t}`)], { cwd: root });

  emit({ release: 'true', engine_released: String(engineReleased), version: engine ? engine.version : '', prerelease: String(prerelease) });
  console.log(`\n${dry ? '[dry-run] would publish and tag' : 'Tagged'}: ${tags.join(', ') || 'nothing'}${push && !dry ? ' (pushed)' : ''}`);
  if (notesFile) console.log(`  notes: ${path.relative(root, notesFile)}`);
  if (missing.length) throw new Error(failure(missing));
  return { published: plan, tags, notesFile, engineReleased, distTag: prerelease ? PRERELEASE_DIST_TAG : null };
}

// ── CLI ──────────────────────────────────────────────────────────────────────

function main(argv = process.argv.slice(2)) {
  const has = (f) => argv.includes(f);
  const dry = has('--dry-run');
  const phases = ['--prepare', '--publish', '--plan'].filter(has);
  if (phases.length > 1) throw new Error(`pick one phase, not ${phases.join(' and ')}`);
  if (has('--bump') || argv.some((a) => a.startsWith('--bump='))) {
    throw new Error('--bump is gone: each changeset names its own bump (.changeset/README.md).');
  }
  if (has('--publish')) return publish({ dry, push: has('--push'), skipChecks: has('--skip-checks') });
  if (has('--plan')) return planCommand();
  if (has('--prepare') || dry) return prepare({ dry, skipChecks: has('--skip-checks') });
  throw new Error([
    'pick a phase. A release is cut in two steps, because main takes no direct pushes:',
    '  npm run release:dry        preview the next release, change nothing',
    '  npm run release:prepare    cut the release commit (then push a branch and open a PR)',
    '  npm run release:publish    after it merges: publish to npm, tag, push the tags',
    'See RELEASE.md § How to cut a release.',
  ].join('\n'));
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    console.error(`release: ${e.message}`);
    process.exit(1);
  }
}

module.exports = {
  BOOTSTRAP_VERSION,
  PRERELEASE_DIST_TAG,
  isBootstrapVersion,
  isPrerelease,
  rcTarget,
  notesVersion,
  npmHasVersion,
  missingMessage,
  prependChangelogSection,
  changelogFirstLines,
  releaseNotes,
  releaseMode,
  crossesMajor,
  awaitOnNpm,
  bootstrapPrepare,
  versionPrepare,
  STUDIO_SOURCES,
  pinCandidate,
  engineGroup,
  prepare,
  publishPlan,
  publishWithout,
  planCommand,
  publish,
  main,
};

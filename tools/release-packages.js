/**
 * Which packages a release publishes, and the checks that hold that list true.
 *
 * The owner set the 1.0.0 publish list on 2026-11-23 (issue #3449): the engine plus twelve
 * libraries, each on its own version line; Cartiglio joined on 2026-12-09 (PR #4011), and Filo,
 * Fuoco, Suono, Tavola, Veduta and Vetrina on 2027-01-01, so it is nineteen libraries today. The unscoped `feybon` and `faybon` names joined on 2026-12-27: each
 * forwards to the engine's CLI at the engine's exact version. No library is held back
 * today. To hold a new one back, name it in `IGNORED` here and in `.changeset/config.json` `ignore`; it
 * joins a release by moving out of both, in one reviewed PR, with a changeset of its own: that changeset
 * writes the first CHANGELOG section, and a release refuses a package without one.
 *
 * Every workspace package is in exactly one of three places:
 *
 *   PUBLISH_SET    publishes. `changeset publish` puts it on npm when its version is not there.
 *   IGNORED        public in its package.json, but Changesets skips it (config `ignore`).
 *   private        `"private": true`. npm refuses to publish it, and so does Changesets.
 *
 * Two checks, one function. `publishSetProblems()` (the default, used by `build:check` and the
 * unit test) holds the classification on any commit. `{ strict: true }` is the release's
 * preflight: every package in PUBLISH_SET must exist and be public, so a release cut while one is
 * missing or private stops before it opens a PR, rather than publishing an engine whose
 * dependencies 404. The two differ only by PENDING and PENDING_RENAMES, which excuse, for the
 * default check alone, a publish-set package an open PR is about to make public or rename into
 * place. Both are empty today: #3451 made markup (now ordito) and lastra public, #3488 renamed
 * segno-markdown to segno-languages, and #3776 renamed ftt to battuta and markup to ordito in
 * the same commit that moved every reference, so nothing was left pending.
 *
 * Decision: engineering/decisions/2026-10-07-first-npm-release.md §11.
 */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(ROOT, '.changeset', 'config.json');
const ENGINE = '@laticent/feybon';

/** The owner's 1.0.0 list: the engine and twelve libraries (2026-11-23), then Cartiglio (2026-12-09, PR #4011) and the last six (2027-01-01). */
const PUBLISH_SET = Object.freeze([
  ENGINE,
  '@laticent/battuta',
  '@laticent/cadenza',
  '@laticent/calco',
  '@laticent/cartiglio',
  '@laticent/filo',
  '@laticent/fluido',
  '@laticent/fuoco',
  '@laticent/lastra',
  '@laticent/lente',
  '@laticent/mosaico',
  '@laticent/ordito',
  '@laticent/segno',
  '@laticent/segno-languages',
  '@laticent/squadra',
  '@laticent/suono',
  '@laticent/tavola',
  '@laticent/trama',
  '@laticent/veduta',
  '@laticent/vetrina',
  // The unscoped names (owner, 2026-12-27, for rc.2): `feybon` runs the engine's CLI so `npx feybon` works,
  // and `faybon` guards the typo. Both forward to @laticent/feybon at its exact version, and
  // `.changeset/config.json` `fixed` releases the three together.
  'feybon',
  'faybon',
]);

/**
 * Packages that release in lockstep with the engine: always its exact version, and each depends on
 * the package it forwards to at exactly that version. `.changeset/config.json` `fixed` must hold them
 * with the engine as one group, so `changeset version` moves all of them together.
 */
const LOCKSTEP = Object.freeze({ feybon: ENGINE, faybon: 'feybon' });

/** Public libraries that wait for a later release: none today. Must equal `.changeset/config.json` `ignore`. */
const IGNORED = Object.freeze([]);

/**
 * Publish-set members the default check lets be private or missing, because an open PR fixes
 * each. The strict check ignores this list. Add an entry with the PR that fixes it; delete it once
 * that PR merges.
 */
const PENDING = Object.freeze([]);

/** A workspace that never publishes, mapped to the publish-set package an open PR renames it to. */
const PENDING_RENAMES = Object.freeze({});

/** Every workspace package: name, version, folder, private flag and `@laticent/*` runtime deps. */
function workspacePackages(root = ROOT) {
  const rootManifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  return (rootManifest.workspaces || []).map((rel) => {
    const dir = path.join(root, rel);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies, ...pkg.optionalDependencies })
      .filter((d) => d.startsWith('@laticent/'));
    return { name: pkg.name, version: pkg.version, rel, dir, private: pkg.private === true, deps };
  });
}

function readConfig(configPath = CONFIG_PATH) {
  return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

/**
 * The unscoped names a running release holds back from one `changeset publish` call (tools/release.js
 * publishInWaves): it marks them private for that call, and the engine's `prepack` build runs this check
 * meanwhile. Only LOCKSTEP names count, and only the default check excuses them; the strict check, which
 * the release itself runs first, still refuses a committed private one.
 */
function heldByRelease() {
  return new Set((process.env.FEYBON_RELEASE_HELD || '').split(',').filter((n) => LOCKSTEP[n]));
}

/** A private publish-set package the default check lets through: pending, or held back by a running release. */
function privateExcused(name, strict) {
  return !strict && (PENDING.includes(name) || heldByRelease().has(name));
}

/**
 * Problems with the classification, as plain strings (empty = clean).
 * @param {{ strict?: boolean, root?: string, configPath?: string }} [opts]
 */
function publishSetProblems({ strict = false, root = ROOT, configPath = path.join(root, '.changeset', 'config.json') } = {}) {
  const problems = [];
  const pkgs = workspacePackages(root);
  const byName = new Map(pkgs.map((p) => [p.name, p]));
  let config;
  try {
    config = readConfig(configPath);
  } catch (e) {
    return [`.changeset/config.json is unreadable: ${e.message}`];
  }

  const ignore = [...(config.ignore || [])].sort();
  if (JSON.stringify(ignore) !== JSON.stringify([...IGNORED].sort())) {
    problems.push(
      `.changeset/config.json \`ignore\` (${ignore.join(', ') || 'empty'}) differs from IGNORED in tools/release-packages.js ` +
      `(${IGNORED.join(', ')}). Move a library between the two lists in both files at once.`,
    );
  }
  if (config.privatePackages?.tag !== false) {
    problems.push('.changeset/config.json `privatePackages.tag` must be false: a private package gets no release tag.');
  }

  for (const p of pkgs) {
    const inSet = PUBLISH_SET.includes(p.name);
    const ignored = IGNORED.includes(p.name);
    if (inSet && ignored) problems.push(`${p.name} is in both PUBLISH_SET and IGNORED.`);
    // A public package that is in neither list would publish the first time anyone ran a release.
    // The default check excuses a workspace an open PR is renaming (PENDING_RENAMES); the strict one,
    // which the release runs, refuses until the rename lands.
    if (!inSet && !ignored && !p.private && (strict || !PENDING_RENAMES[p.name])) {
      problems.push(
        `${p.name} (${p.rel}) is public but in neither PUBLISH_SET nor IGNORED, so the next release would publish it ` +
        'without anyone deciding to. Add it to one list, or mark it "private": true.',
      );
    }
    if (inSet && p.private && !privateExcused(p.name, strict)) {
      problems.push(`${p.name} is in PUBLISH_SET but "private": true, so npm would refuse it and the engine's install would 404.`);
    }
    // A published package that depends on an unpublished one installs with an E404. The default
    // check excuses a dependency that a pending rename replaces (PENDING_RENAMES).
    if (inSet && !p.private) {
      for (const d of p.deps) {
        if (!byName.has(d) || PUBLISH_SET.includes(d)) continue;
        if (!strict && PENDING_RENAMES[d]) continue;
        problems.push(`${p.name} depends on ${d}, which is not in PUBLISH_SET, so installing ${p.name} from npm would fail.`);
      }
    }
  }
  problems.push(...lockstepProblems(config, byName));
  for (const name of PUBLISH_SET) {
    if (!byName.has(name) && (strict || !PENDING.includes(name))) {
      problems.push(`${name} is in PUBLISH_SET but no workspace declares it.`);
    }
  }
  return problems;
}

/** LOCKSTEP broken: no `fixed` group, a version that differs from the engine's, or a forwarding dependency that is not exact. */
function lockstepProblems(config, byName) {
  const problems = [];
  const engine = byName.get(ENGINE);
  if (!engine) return problems;
  const group = [ENGINE, ...Object.keys(LOCKSTEP)].sort();
  if (!(config.fixed || []).some((g) => JSON.stringify([...g].sort()) === JSON.stringify(group))) {
    problems.push(`.changeset/config.json \`fixed\` has no group of exactly ${group.join(', ')}, so a release could move one without the others.`);
  }
  for (const [name, target] of Object.entries(LOCKSTEP)) {
    const p = byName.get(name);
    if (!p) continue; // PUBLISH_SET's own check reports a missing package
    if (p.version !== engine.version) problems.push(`${name} is ${p.version} but ${ENGINE} is ${engine.version}; they release at one version.`);
    const pkg = JSON.parse(fs.readFileSync(path.join(p.dir, 'package.json'), 'utf8'));
    const range = pkg.dependencies?.[target];
    if (range !== engine.version) {
      problems.push(`${name} must depend on ${target} at exactly ${engine.version} (found ${range === undefined ? 'no dependency' : `"${range}"`}), so it never runs another version.`);
    }
  }
  return problems;
}

/** The publish-set packages present in the workspace, ordered with the engine last. */
function publishable(root = ROOT) {
  return workspacePackages(root)
    .filter((p) => PUBLISH_SET.includes(p.name) && !p.private)
    .sort((a, b) => (a.name === ENGINE) - (b.name === ENGINE) || a.name.localeCompare(b.name));
}

module.exports = { LOCKSTEP, ROOT, ENGINE, PUBLISH_SET, IGNORED, PENDING, PENDING_RENAMES, workspacePackages, publishSetProblems, publishable };

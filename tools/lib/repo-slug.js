'use strict';
/**
 * The GitHub repository the tooling talks to, as `owner/name`: FEYBON_REPO when set, else the git
 * remote `origin`, else the `repo` in engineering/fleet/project.json.
 *
 * Reading the remote keeps the tools working across a repository rename (#4552). Before the
 * rename, `origin` names the old repository; after it, the new one. A hard-coded name is right on
 * only one side of the rename, and the 🚦 card has to be posted before it.
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT_PATH = path.join(ROOT, 'engineering', 'fleet', 'project.json');
const SLUG = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;

/** `owner/name` from a remote URL (https, the session git proxy's `/git/` form, ssh), or null. PURE. */
function slugFromUrl(url) {
  const s = String(url || '').trim().replace(/\/+$/, '').replace(/\.git$/, '');
  const m = /^(?:https?:\/\/(?:[^@/]+@)?[^/]+\/(?:git\/)?|ssh:\/\/(?:[^@/]+@)?[^/]+\/|[^@\s/]+@[^:\s/]+:)([^/]+\/[^/]+)$/.exec(s);
  return m && SLUG.test(m[1]) ? m[1] : null;
}

function readOrigin(cwd) {
  try {
    return execFileSync('git', ['remote', 'get-url', 'origin'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function projectSlug(file = PROJECT_PATH) {
  try {
    return slugFromUrl(JSON.parse(fs.readFileSync(file, 'utf8')).repo);
  } catch {
    return null;
  }
}

/** The repository as `owner/name`. `origin` and `fallback` are seams for tests. */
function resolveRepo({ env = process.env, origin, fallback, cwd = ROOT } = {}) {
  if (env.FEYBON_REPO) {
    if (!SLUG.test(env.FEYBON_REPO)) throw new Error(`FEYBON_REPO must be owner/name, not "${env.FEYBON_REPO}"`);
    return env.FEYBON_REPO;
  }
  return slugFromUrl(origin ?? readOrigin(cwd)) ?? fallback ?? projectSlug();
}

/** A project `repo` URL on github.com, pointed at the resolved repository; any other URL unchanged. */
function projectRepoUrl(url, opts = {}) {
  const own = /^https:\/\/github\.com\//.test(url) ? slugFromUrl(url) : null;
  return own ? `https://github.com/${resolveRepo({ fallback: own, ...opts })}` : url;
}

module.exports = { slugFromUrl, resolveRepo, projectRepoUrl };

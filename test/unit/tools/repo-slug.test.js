'use strict';
// tools/lib/repo-slug.js: the tooling finds its repository from the git remote, so `npm run card` and
// the relay work before and after the repository rename (#4552).
const test = require('node:test');
const assert = require('node:assert/strict');
const { slugFromUrl, resolveRepo, projectRepoUrl } = require('../../../tools/lib/repo-slug');

const OLD = ['Laticent', ['l', 'attice'].join('')].join('/');
const NEW = 'Laticent/feybon';

test('a remote URL gives owner/name in every form git writes', () => {
  for (const url of [
    `https://github.com/${NEW}`,
    `https://github.com/${NEW}.git`,
    `https://x-access-token:abc@github.com/${NEW}/`,
    `http://local_proxy@127.0.0.1:41613/git/${NEW}`,
    `git@github.com:${NEW}.git`,
    `ssh://git@github.com/${NEW}.git`,
  ]) {
    assert.equal(slugFromUrl(url), NEW, url);
  }
  for (const bad of ['', 'not a url', 'https://github.com/only-owner', 'https://github.com/a/b/c']) assert.equal(slugFromUrl(bad), null, bad);
});

test('the card resolves the old repository before the rename and the new one after', () => {
  const env = {};
  assert.equal(resolveRepo({ env, origin: `https://github.com/${OLD}` }), OLD, 'before: origin names the old repository');
  assert.equal(resolveRepo({ env, origin: `https://github.com/${NEW}` }), NEW, 'after: origin names the new one');
  assert.equal(projectRepoUrl(`https://github.com/${NEW}`, { env, origin: `https://github.com/${OLD}` }), `https://github.com/${OLD}`);
  assert.equal(projectRepoUrl(`https://github.com/${NEW}`, { env, origin: `https://github.com/${NEW}` }), `https://github.com/${NEW}`);
});

test('FEYBON_REPO wins over the remote; a malformed one is refused; no remote falls back to the project', () => {
  assert.equal(resolveRepo({ env: { FEYBON_REPO: 'me/fork' }, origin: `https://github.com/${OLD}` }), 'me/fork');
  assert.throws(() => resolveRepo({ env: { FEYBON_REPO: 'https://github.com/me/fork' } }), /FEYBON_REPO must be owner\/name/);
  assert.equal(resolveRepo({ env: {}, origin: '', fallback: 'a/b' }), 'a/b');
  assert.equal(resolveRepo({ env: {}, origin: '' }), NEW, 'engineering/fleet/project.json');
  assert.equal(projectRepoUrl('https://example.org/x', { env: {}, origin: `https://github.com/${OLD}` }), 'https://example.org/x', 'a non-GitHub project URL is left alone');
});

test('the relay and the card read the resolver, never a hard-coded repository', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', '..', '..', 'tools', f), 'utf8');
  assert.match(src('relay-core.js'), /const REPO = require\('\.\/lib\/repo-slug'\)\.resolveRepo\(\);/);
  assert.doesNotMatch(src('relay-core.js'), /const REPO = '/);
  assert.match(src('fleet-meta.js'), /repo: projectRepoUrl\(json\.repo\)/);
});

// Sessions attached before the rename reach GitHub only through the old name, so a tool that names the
// repository in a GitHub call or search reads it from the resolver; a hard-coded owner/name 403s there.
test('no tool hard-codes the repository in a GitHub call, search or default', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = path.join(__dirname, '..', '..', '..', 'tools');
  const slug = NEW.replace('/', '\\/');
  const hardCoded = new RegExp(`(['"\`])${slug}\\1|repos\\/${slug}\\/|repo:${slug}\\b`);
  // The merge gate pins the repository the owner's words cover; changing it is the owner's call.
  const PINNED = new Set(['cabina/gates/owner-merge-gate.mjs']);
  const offenders = fs
    .readdirSync(dir, { recursive: true })
    .map((f) => f.split(path.sep).join('/'))
    .filter((f) => /\.(m?js|cjs)$/.test(f) && !f.includes('node_modules/') && !PINNED.has(f))
    .filter((f) => hardCoded.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  assert.deepEqual(offenders, [], 'read the repository with resolveRepo() from tools/lib/repo-slug.js');
  for (const f of PINNED) assert.ok(fs.existsSync(path.join(dir, f)), `${f} is still where the pin names it`);
});

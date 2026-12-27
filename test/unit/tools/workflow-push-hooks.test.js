/**
 * NO REPO HOOKS ON A WORKFLOW'S `git push`.
 *
 * `npm ci` runs the root `prepare` script (tools/prepare.js), and that runs `lefthook install`.
 * So in any job that ran `npm ci`, a later `git push` from the checkout runs lefthook.yml's
 * pre-push hooks. That is wrong twice over:
 *
 * - It runs repo code while a write token sits in the step's environment, and the hook receives
 *   the push URL, which carries the token.
 * - It fails. The hooks need installs a CI job does not do: `docs-typecheck` needs
 *   `docs/node_modules`. Release (prepare) run 52076868733, 2026-12-27, cut the rc.1 commit and then
 *   had its push refused: `sh: 1: astro: not found`, then `integration-tests · broken pipe`.
 *
 * Hooks are a local backstop (CLAUDE.md, "Hooks are the backstop"). A job's own gate steps are its
 * checks, so a push step turns them off with `LEFTHOOK: '0'`. That is not HARD RULE #14's
 * `--no-verify`: no hook failed on a change; the hook should never have run in CI.
 *
 * The rule has no exemption list on purpose. A push from a fresh `git clone` in a temp dir runs no
 * hooks today, but the guard costs one line and the rule stays true when a job's install changes.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const WF_DIR = path.join(__dirname, '..', '..', '..', '.github', 'workflows');

// A `git … push` on one line, or a repo tool that pushes for the step (branch-prune's delete).
const PUSHES = /\bgit\b[^\n]*\spush\b|tools\/branch-prune\.mjs push\b/;

const lefthookOff = (...envs) => envs.some((env) => env && String(env.LEFTHOOK) === '0');

function pushSteps() {
  const found = [];
  for (const file of fs.readdirSync(WF_DIR).filter((f) => /\.ya?ml$/.test(f))) {
    const doc = YAML.parse(fs.readFileSync(path.join(WF_DIR, file), 'utf8'));
    for (const [job, spec] of Object.entries(doc?.jobs || {})) {
      for (const step of spec?.steps || []) {
        if (!PUSHES.test(String(step.run || ''))) continue;
        found.push({ id: `${file}::${job}::${step.name || '(unnamed step)'}`, off: lefthookOff(step.env, spec.env, doc.env) });
      }
    }
  }
  return found;
}

test('every workflow step that pushes sets LEFTHOOK=0', () => {
  const steps = pushSteps();
  // The finder must see the known push sites, or an empty result would pass vacuously.
  for (const file of ['release.yml', 'golden-bless.yml', 'sync-backlog.yml']) {
    assert.ok(
      steps.some((s) => s.id.startsWith(`${file}::`)),
      `found no push step in ${file}: the pattern no longer matches it`,
    );
  }
  const missing = steps.filter((s) => !s.off).map((s) => s.id);
  assert.deepEqual(
    missing,
    [],
    `these steps push with repo hooks live (npm ci installed lefthook). Add LEFTHOOK: '0' to the step's env:\n  ${missing.join('\n  ')}`,
  );
});

test('the push pattern matches the shapes in use and nothing else', () => {
  for (const s of ['git push -q origin main', 'git push --force "https://x" \\', 'git -C "$w" push origin HEAD', 'node tools/branch-prune.mjs push --plan p']) {
    assert.ok(PUSHES.test(s), s);
  }
  for (const s of ['git pull', 'echo pushed', 'gh api repos/x/git/refs', 'git commit -m "push it"x']) {
    assert.ok(!PUSHES.test(s), s);
  }
});

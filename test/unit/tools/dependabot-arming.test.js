/**
 * Dependabot PRs merge on the owner's word, like any other PR (owner, 2026-12-04, #3810, option 1).
 *
 * The retired workflow turned auto-merge on with the built-in token, and the queue never took a PR
 * armed that way (#3767: armed, clean and green through a fresh build, never queued). So nothing in
 * the repo arms a Dependabot PR on its own any more, and a Dependabot PR the owner armed through
 * arm-batch is disarmed on a rebase like any other. The PRs the old workflow armed are left alone:
 * the owner said to disarm none of those without their word.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const WORKFLOWS = path.join(ROOT, '.github', 'workflows');

test('no workflow arms a Dependabot PR on its own', () => {
  for (const f of fs.readdirSync(WORKFLOWS).filter((n) => /\.ya?ml$/.test(n))) {
    // Join continued lines, so a `gh pr merge \` split over lines still reads as one command.
    const text = fs.readFileSync(path.join(WORKFLOWS, f), 'utf8').replace(/\\\n\s*/g, ' ');
    const arms = /gh pr merge[^\n]*--auto\b/.test(text) || /enablePullRequestAutoMerge/.test(text) || /-X\s+PUT[^\n]*\/auto_merge|\/auto_merge[^\n]*-X\s+PUT/.test(text);
    if (arms) assert.doesNotMatch(text, /dependabot\[bot\]/, `${f} arms PRs and names Dependabot`);
  }
  assert.equal(fs.existsSync(path.join(WORKFLOWS, 'dependabot-auto-merge.yml')), false);
});

/** The disarm job's `if:`, evaluated for one PR with the few operators it uses. */
function disarms(pr) {
  const wf = YAML.parse(fs.readFileSync(path.join(WORKFLOWS, 'disarm-on-push.yml'), 'utf8'));
  const expr = wf.jobs.disarm.if
    .replace(/github\.event\.pull_request\.auto_merge\.enabled_by\.login/g, JSON.stringify(pr.armedBy ?? null))
    .replace(/github\.event\.pull_request\.auto_merge/g, pr.armedBy ? '"on"' : 'null')
    .replace(/github\.event\.pull_request\.user\.login/g, JSON.stringify(pr.author))
    .replace(/github\.event\.pull_request\.head\.ref/g, JSON.stringify(pr.ref || 'dependabot/npm/x'))
    .replace(/github\.event\.pull_request\.head\.repo\.full_name/g, '"o/r"')
    .replace(/github\.repository/g, '"o/r"')
    .replace(/'/g, '"');
  assert.match(expr, /^[\s"\w[\]/.!=&|()-]*$/, `unexpected token in: ${expr}`);
  return Function(`return (${expr});`)();
}

test('a rebase disarms a Dependabot PR the owner armed, and leaves the old workflow-armed ones', () => {
  assert.equal(disarms({ author: 'dependabot[bot]', armedBy: 'saden1' }), true);
  assert.equal(disarms({ author: 'dependabot[bot]', armedBy: 'github-actions[bot]' }), false);
  assert.equal(disarms({ author: 'dependabot[bot]', armedBy: null }), false, 'not armed: nothing to disarm');
  assert.equal(disarms({ author: 'saden1', armedBy: 'saden1' }), true);
  assert.equal(disarms({ author: 'saden1', armedBy: 'saden1', ref: 'chore/golden-bless' }), false);
});

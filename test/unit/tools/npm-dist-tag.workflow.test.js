/**
 * .github/workflows/npm-dist-tag.yml, the "Set npm dist-tag" button (RELEASE.md, "Moving a dist-tag").
 *
 * The package choices must equal PUBLISH_SET plus all-engine-group, so a package added to the publish
 * set can't be left out of the button. The rest pins what makes the job safe: dispatch only, the
 * `automation` environment (the only place NPM_TOKEN lives), the token in one step's env, inputs
 * reaching the shell only through env, a dry run by default, the same npm pin as release-publish.yml,
 * a concurrency group of its own, and no `git push`.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const { PUBLISH_SET } = require('../../../tools/release-packages.js');
const { ENGINE_GROUP } = require('../../../tools/npm-dist-tag.js');

const DIR = path.resolve(__dirname, '../../../.github/workflows');
const TEXT = fs.readFileSync(path.join(DIR, 'npm-dist-tag.yml'), 'utf8');
const DOC = YAML.parse(TEXT);
const JOB = DOC.jobs['dist-tag'];
const INPUTS = DOC.on.workflow_dispatch.inputs;
/** A GitHub expression as the workflow writes it: `${{ <inner> }}`. */
const expr = (inner) => `\${{ ${inner} }}`;

test('the package choices are PUBLISH_SET plus all-engine-group', () => {
  assert.deepEqual(INPUTS.package.options, [...PUBLISH_SET, ENGINE_GROUP]);
  assert.equal(INPUTS.package.type, 'choice');
});

test('dispatch only, with a dry run on by default', () => {
  assert.deepEqual(Object.keys(DOC.on), ['workflow_dispatch']);
  assert.equal(INPUTS.dry_run.type, 'boolean');
  assert.equal(INPUTS.dry_run.default, true);
  assert.equal(INPUTS.allow_downgrade.default, false);
  assert.equal(INPUTS.tag.default, 'latest');
  assert.equal(INPUTS.version.required, true);
});

test('runs in the automation environment, in its own group (never `release`), ready for OIDC', () => {
  assert.equal(JOB.environment, 'automation');
  // A pending run in `release` would be cancelled by a dispatch here (one pending run per group).
  assert.deepEqual(DOC.concurrency, { group: 'npm-dist-tag', 'cancel-in-progress': false });
  assert.equal(DOC.permissions['id-token'], 'write');
  assert.equal(DOC.permissions.contents, 'read');
});

test('npm is pinned to the same version as release-publish.yml', () => {
  const pin = (text) => text.match(/npm install --global npm@(\S+)/)?.[1];
  const publish = fs.readFileSync(path.join(DIR, 'release-publish.yml'), 'utf8');
  assert.ok(pin(publish), 'release-publish.yml pins npm');
  assert.equal(pin(TEXT), pin(publish));
});

test('the token is in exactly one step, which runs the tool, and nothing echoes it', () => {
  const withToken = JOB.steps.filter((s) => JSON.stringify(s).includes('secrets.NPM_TOKEN'));
  assert.equal(withToken.length, 1);
  assert.equal(withToken[0].env.NODE_AUTH_TOKEN, expr('secrets.NPM_TOKEN'));
  assert.match(withToken[0].run, /node tools\/npm-dist-tag\.js/);
  assert.equal(JOB.env, undefined, 'no job-level env that could carry the token to other steps');
  assert.equal((TEXT.match(/secrets\./g) || []).length, 1);
  for (const s of JOB.steps) {
    assert.doesNotMatch(s.run || '', /NODE_AUTH_TOKEN|NPM_TOKEN|\.npmrc|set -x/, s.name);
  }
});

test('inputs reach the shell only through env, never interpolated into a script', () => {
  for (const s of JOB.steps) assert.doesNotMatch(s.run || '', /\$\{\{/, s.name || s.uses);
  const step = JOB.steps.find((s) => /npm-dist-tag\.js/.test(s.run || ''));
  for (const [key, input] of [['PACKAGE', 'package'], ['VERSION', 'version'], ['TAG', 'tag'], ['DRY_RUN', 'dry_run'], ['ALLOW_DOWNGRADE', 'allow_downgrade']]) {
    assert.equal(step.env[key], expr(`inputs.${input}`));
  }
  // The script's exit code must fail the step, after the summary is written.
  assert.match(step.run, /node tools\/npm-dist-tag\.js "\$\{args\[@\]\}" > dist-tag\.log 2>&1 \|\| status=\$\?/);
  assert.match(step.run, /exit "\$status"\s*$/);
  assert.match(step.run, /--dry-run/);
  assert.match(step.run, /--allow-downgrade/);
});

test('no git push, no npm ci, and the checkout keeps no credentials', () => {
  for (const s of JOB.steps) assert.doesNotMatch(s.run || '', /git push|npm ci\b/, s.name || s.uses);
  const checkout = JOB.steps.find((s) => /^actions\/checkout@/.test(s.uses || ''));
  assert.equal(checkout.with['persist-credentials'], false);
});

#!/usr/bin/env node
/**
 * Run the plugin contract's shared test cases (spec/conformance/plugin/) against the reference implementation:
 * lib/plugins/plugin.schema.json for whether a manifest is well formed, and the zip door's gate
 * (lib/cli/package-gate.js `refusePackage`) for whether a plugin from outside the tree is admitted. The cases are
 * the shared part, written against spec/LPM-1.0.md; this file is OUR adapter, and spec/conformance/plugin/README.md
 * is the format.
 *
 *   node tools/plugin-conformance.js            # run every case, print a table
 *
 * Exit 1 when any case fails. The unit tier runs the same cases (test/unit/spec/plugin-conformance.test.js), plus a
 * failing arm.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const CASES_DIR = path.join(ROOT, 'spec', 'conformance', 'plugin');

/** Every case: `<name>.case.json`, in name order. */
function listCases(dir = CASES_DIR) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.case.json'))
    .sort()
    .map((f) => ({ name: f.slice(0, -'.case.json'.length), ...JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }));
}

let validate;
function schemaValidator() {
  if (!validate) {
    const Ajv2020 = require('ajv/dist/2020').default;
    const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib', 'plugins', 'plugin.schema.json'), 'utf8'));
    validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
  }
  return validate;
}

/** The package a door reads, built from a case: its manifest, and each `files` entry under the role its suffix names. */
function packageOf(c) {
  const name = c.manifest?.name ?? 'plugin';
  const files = {};
  const roles = {};
  for (const [role, text] of Object.entries(c.files ?? {})) {
    const file = `${name}.${role}`;
    files[file] = text;
    roles[role] = file;
  }
  return { type: 'plugin', name, manifest: c.manifest, roles, files };
}

/** What the reference implementation concludes about one case, in the case's own terms. */
function observe(c) {
  const out = { valid: schemaValidator()(c.manifest) };
  if (c.expect && ('door' in c.expect || 'reason' in c.expect)) {
    const { refusePackage } = require('../lib/cli/package-gate.js');
    const why = refusePackage(packageOf(c));
    out.door = why ? 'refuse' : 'admit';
    out.why = why ?? '';
  }
  if (c.expect && 'consent' in c.expect) {
    // The approval digest (spec §6.5): the renderer, its fence, its kinds with their slots, its declared return fields.
    const { pluginDigest } = require('../lib/packages/trust.js');
    const { pluginKindPins, pluginReturnFields } = require('../lib/core/code-shape.mjs');
    const fence = Object.keys(c.manifest?.contributes?.fences ?? {})[0] ?? '';
    out.consent = pluginDigest(Buffer.from(c.files['render.js'], 'utf8'), fence, pluginKindPins(c.manifest), pluginReturnFields(c.manifest));
  }
  return out;
}

/** Every way a case's expectation differs from what the reference concludes: `[]` when it passes. */
function runCase(c) {
  const got = observe(c);
  return Object.keys(c.expect).flatMap((k) => {
    // `reason`: a pattern the door's refusal must match, so a refuse case is refused for the rule it is about.
    if (k === 'reason') return new RegExp(c.expect.reason, 'i').test(got.why) ? [] : [`reason: expected /${c.expect.reason}/i, got ${JSON.stringify(got.why)}`];
    return got[k] === c.expect[k] ? [] : [`${k}: expected ${JSON.stringify(c.expect[k])}, got ${JSON.stringify(got[k])}`];
  });
}

if (require.main === module) {
  let failed = 0;
  for (const c of listCases()) {
    const diff = runCase(c);
    if (diff.length) failed++;
    console.log(`${diff.length ? 'FAIL' : 'ok  '}  §${c.section}  ${c.name}${diff.length ? `\n      ${diff.join('\n      ')}` : ''}`);
  }
  process.exit(failed ? 1 : 0);
}

module.exports = { listCases, observe, runCase, packageOf };

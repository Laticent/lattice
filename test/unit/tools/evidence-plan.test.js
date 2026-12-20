/**
 * Unit: tools/evidence-plan.js — the diff → real-surface plan the raise loop starts from
 * (engineering/workflow/pre-merge-card.md §The raise loop). Each case names a surface that must appear,
 * so a rule that stops firing turns this red.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { changedFiles, evidencePlan, format } = require(path.join(__dirname, '..', '..', '..', 'tools', 'evidence-plan.js'));

const surfaces = (files) => evidencePlan(files).steps.map((s) => s.surface);

test('every plan carries the gates and the unit tests', () => {
  const s = surfaces([]);
  assert.ok(s.includes('gates'));
  assert.ok(s.includes('unit tests for the changed files'));
  assert.equal(evidencePlan([]).ownerStop, false);
});

test('a docs-site change owes three widths, WebKit and Gecko, and screenshots', () => {
  const s = surfaces(['docs/src/components/ui/button.tsx']);
  assert.ok(s.some((x) => /Chromium at desktop, tablet and mobile/.test(x)));
  assert.ok(s.some((x) => /WebKit.*Gecko/.test(x)));
  assert.ok(s.some((x) => /screenshots at 1440, 820 and 390/.test(x)));
});

test('a docs-site change owes the touch projects too: per-PR CI runs no @parity test', () => {
  const docs = evidencePlan(['docs/src/components/studio/ComposeView.tsx']).steps.find((s) => /Chromium at desktop/.test(s.surface));
  for (const p of ['desktop-touch', 'tablet-touch', 'mobile-touch']) assert.match(docs.command, new RegExp(`--project=${p}\\b`));
});

test('a docs/src/lib change owes screenshots too: it renders what the preview shows', () => {
  assert.ok(surfaces(['docs/src/playground/single-slide-render.ts']).some((x) => /screenshots at 1440/.test(x)));
  assert.ok(!surfaces(['docs/src/test/x.test.ts']).some((x) => /screenshots at 1440/.test(x)));
});

test('a theme CSS change owes the integration tier and a light/dark look, not the owner', () => {
  const plan = evidencePlan(['palettes/indaco/indaco.css']);
  const s = plan.steps.map((x) => x.surface);
  assert.ok(s.some((x) => /PR render slice/.test(x)));
  assert.ok(s.some((x) => /light and dark/.test(x)));
  assert.equal(plan.ownerStop, false);
});

test('an export-pipeline change is the one owner stop', () => {
  assert.equal(evidencePlan(['lib/core/pdf-timestamps.js']).ownerStop, true);
  assert.equal(evidencePlan(['lib/export/x.js']).ownerStop, true);
  assert.equal(evidencePlan(['lattice.js']).ownerStop, true, 'the CLI calls page.pdf()');
  assert.equal(evidencePlan(['lib/core/print-sheet.mjs']).ownerStop, true, 'the @page CSS export uses');
  assert.ok(surfaces(['lattice.js']).some((x) => /PR render slice/.test(x)));
});

test('a path in the platform-suites registry plans an optional dispatch for that suite', () => {
  const step = evidencePlan(['lib/core/sanitize-slide-html.mjs']).steps.find((x) => x.kind === 'optional');
  assert.ok(step, 'an optional row');
  assert.match(step.command, /suites=.*ios-safari-studio/);
  assert.match(step.why, /UNVERIFIED/);
});

test('platform suites are dispatch-only: never a read row, never a required dispatch (owner, 2026-11-27)', () => {
  // file-confine.js is in export-confine's paths; before 2026-11-27 the PR run started it and the plan said "read the PR".
  const plan = evidencePlan(['lib/core/file-confine.js']);
  assert.ok(!plan.steps.some((x) => x.kind === 'read' || x.kind === 'dispatch'), 'no row the card waits on');
  const optional = plan.steps.find((x) => x.kind === 'optional');
  assert.ok(optional, 'export-confine is still offered as an optional dispatch');
  assert.match(optional.command, /export-confine/);
  assert.match(format(plan), /\[optional\] rows never set the card's grade/);
});

test('a component doc alone owes no render tier', () => {
  assert.ok(!surfaces(['lib/plugins/chart-family/kinds/bar/bar.docs.md']).some((x) => /PR render slice/.test(x)));
});

test('the render slice follows ci.yml\'s code filter, since PR CI no longer runs it (D2)', () => {
  const owes = (f) => surfaces([f]).some((x) => /PR render slice/.test(x));
  for (const f of ['tools/build.js', 'test/integration/export/export-formats.test.js', 'examples/x.md', 'exemplars/a/b.md', 'kit/Sample-Deck.md', 'package-lock.json', '.github/workflows/ci.yml', 'assets/fonts/x.woff2', 'lib/runtime/index.js']) {
    assert.ok(owes(f), `${f} reaches the render slice in CI, so the plan owes it locally`);
  }
  for (const f of ['docs/src/pages/index.astro', 'engineering/workflow.md', 'lib/components/anchor/x/x.docs.md', '.github/workflows/docs.yml']) {
    assert.ok(!owes(f), `${f} never ran the render slice in CI`);
  }
});

test('every `node <script>` a surface prints exists from the directory the command is in', () => {
  // The player row once ran `cd docs && … && node tools/verify-player-input.mjs`, so the script
  // was looked up under docs/ and the step failed with MODULE_NOT_FOUND on every run.
  const fs = require('node:fs');
  const { SURFACES } = require(path.join(__dirname, '..', '..', '..', 'tools', 'evidence-plan.js'));
  const root = path.join(__dirname, '..', '..', '..');
  const missing = [];
  for (const s of SURFACES) {
    let cwd = '.';
    const saved = [];
    for (let part of s.command.split('#')[0].split(/&&|;/)) {
      part = part.trim();
      while (part.startsWith('(')) { saved.push(cwd); part = part.slice(1).trim(); }
      let closes = 0;
      while (part.endsWith(')')) { closes++; part = part.slice(0, -1).trim(); }
      const cd = part.match(/^cd\s+(\S+)$/);
      if (cd) cwd = path.join(cwd, cd[1]);
      const node = part.match(/^node\s+(\S+\.(?:m?js|cjs))\b/);
      if (node && !fs.existsSync(path.join(root, cwd, node[1]))) missing.push(`${s.surface}: ${path.join(cwd, node[1])}`);
      for (; closes > 0; closes--) cwd = saved.pop() ?? '.';
    }
  }
  assert.deepEqual(missing, []);
});

test('the plan names every kind the diff touches and pre-fills their proofs (pre-merge-card.md §Verification profiles)', () => {
	const one = evidencePlan(['tools/card.js', 'test/unit/tools/card.test.js']);
	assert.deepEqual(one.kinds, ['workflow tooling']);
	assert.match(format(one), /^Kind: workflow tooling\. Ceiling: VERY HIGH\.$/m);
	const two = evidencePlan(['lib/export/pdf.js', 'lib/engine/kernel.js']);
	assert.deepEqual(two.kinds, ['export', 'engine']);
	assert.equal(two.proofPlan.ceiling, 'HIGH', 'the owner\'s export sign-off is the strictest ceiling');
	const text = format(two);
	assert.match(text, /This diff spans 2 kinds, so the plan takes the union/);
	assert.match(text, /\| Interaction: export × engine: /);
	assert.ok(text.indexOf('## Proof plan') < text.indexOf('Evidence plan:'), 'the plan to paste comes first, the surfaces after');
});

test('changedFiles: committedOnly reads the commits alone, never the staged or untracked tree (#32)', () => {
	const calls = [];
	const git = (args) => {
		calls.push(args.join(' '));
		if (args[0] === 'diff' && args[2] === 'base...HEAD') return { status: 0, stdout: 'tools/card.js\n' };
		if (args[0] === 'diff') return { status: 0, stdout: '.github/workflows/ci.yml\n' };
		return { status: 0, stdout: 'docs/src/components/studio/Rail.tsx\n' };
	};
	assert.deepEqual(changedFiles('base', { committedOnly: true, git }), ['tools/card.js']);
	assert.deepEqual(calls, ['diff --name-only base...HEAD'], 'no read of the working tree at all');
	assert.deepEqual(changedFiles('base', { git }), ['.github/workflows/ci.yml', 'docs/src/components/studio/Rail.tsx', 'tools/card.js'], 'by default, work in progress counts');
	assert.throws(() => changedFiles('base', { git: () => ({ status: 128, stderr: 'bad ref' }) }), /bad ref/);
});

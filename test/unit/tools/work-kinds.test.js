/**
 * Unit: verification profiles by kind of work (engineering/workflow/pre-merge-card.md §Verification
 * profiles). tools/work-kinds.js sorts files into kinds; tools/lib/verification-profiles.js reads the
 * profiles table and turns kinds into a pre-filled proof plan. The table is checked here against the
 * kinds the code can return, so a kind without a row, or a row whose ceiling disagrees with its
 * proofs, turns this red.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { describe, test } = require('node:test');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const { KINDS, OTHER, kindOfFile, kindsOf, primaryKind } = require(path.join(ROOT, 'tools', 'work-kinds.js'));
const vp = require(path.join(ROOT, 'tools', 'lib', 'verification-profiles.js'));
const { cells, parsePlan, SURFACES } = require(path.join(ROOT, 'tools', 'lib', 'proof-plan.js'));

const table = vp.parseProfiles(fs.readFileSync(path.join(ROOT, vp.DOC), 'utf8'));
const dataset = fs
	.readFileSync(path.join(ROOT, 'engineering', 'decisions', '2026-12-19-verification-profiles', 'cards.jsonl'), 'utf8')
	.trim()
	.split('\n')
	.map(JSON.parse);

describe('work-kinds: the kind of a change', () => {
	test('a test or a doc riding with real work belongs to that work', () => {
		assert.deepEqual(kindsOf(['lib/engine/kernel.js', 'test/unit/kernel.test.js', 'README.md']), ['engine']);
		assert.deepEqual(kindsOf(['test/unit/a.test.js', 'notes.md']), ['tests only']);
		assert.deepEqual(kindsOf(['design/editorial.md']), ['docs only']);
		assert.deepEqual(kindsOf(['package.json']), [OTHER]);
		assert.deepEqual(kindsOf([]), [OTHER]);
	});

	test('each file has one kind, so a Studio file is never also the docs site', () => {
		assert.equal(kindOfFile('docs/src/components/studio/Rail.tsx'), 'studio ui');
		assert.deepEqual(kindsOf(['docs/src/components/studio/Rail.tsx']), ['studio ui']);
		assert.deepEqual(kindsOf(['docs/src/pages/index.astro', 'docs/src/components/studio/Rail.tsx']), ['studio ui', 'docs site']);
	});

	test('several kinds come back in risk order', () => {
		assert.deepEqual(kindsOf(['.github/workflows/ci.yml', 'lib/export/pdf.js', 'tools/card.js']), ['export', 'ci', 'workflow tooling']);
	});

	test('primaryKind is the first of kindsOf on every carded PR in the dataset', () => {
		assert.equal(dataset.length, 1114);
		for (const r of dataset) {
			const p = primaryKind(r.files);
			const all = kindsOf(r.files);
			if (all.length > 1 || all[0] !== OTHER) assert.equal(all[0], p, `#${r.n}`);
		}
	});
});

describe('verification profiles: the table in pre-merge-card.md', () => {
	test('every kind the code returns has exactly one row, and every row is a kind', () => {
		const kinds = [...KINDS.map(([k]) => k), OTHER];
		assert.deepEqual(Object.keys(table).sort(), [...kinds].sort());
	});

	test('each row names real surfaces, and its ceiling is what its proofs imply', () => {
		for (const [kind, row] of Object.entries(table)) {
			assert.ok(row.proofs.length, `${kind}: no fixed proofs`);
			for (const p of row.proofs) assert.ok(SURFACES.includes(p.surface), `${kind}: "${p.surface}" is not a surface`);
			assert.equal(row.ceiling, vp.impliedCeiling(row.proofs), kind);
			if (row.ceiling !== 'VERY HIGH') assert.match(row.steps, /\breply\b/, `${kind}: owner steps must say how to reply`);
		}
	});
});

describe('verification profiles: the plan for a diff', () => {
	test('one kind: its proofs, its ceiling, no interaction claim', () => {
		const plan = vp.profilePlan(['workflow tooling'], table);
		assert.equal(plan.ceiling, 'VERY HIGH');
		assert.ok(plan.claims.every((c) => c.claim.startsWith('workflow tooling: ')));
		assert.ok(!plan.claims.some((c) => /^Interaction/.test(c.claim)));
	});

	test('several kinds: the union of proofs, the strictest ceiling, one interaction claim per pair', () => {
		const plan = vp.profilePlan(['export', 'engine', 'ci'], table);
		assert.equal(plan.ceiling, 'HIGH');
		for (const k of ['export', 'engine', 'ci']) {
			for (const p of table[k].proofs) assert.ok(plan.claims.some((c) => c.surfaces.includes(p.surface) && c.claim.endsWith(p.proof)), `${k}: ${p.proof}`);
		}
		const pairs = plan.claims.filter((c) => /^Interaction: /.test(c.claim)).map((c) => c.claim.split(':')[1].trim());
		assert.deepEqual(pairs, ['export × engine', 'export × ci', 'engine × ci']);
		// The row's surfaces are all session surfaces, so its own ceiling is VERY HIGH; the plan keeps the strictest kind's.
		assert.equal(plan.claims.find((c) => c.claim.startsWith('Interaction: export × engine')).ceiling, 'VERY HIGH');
	});

	test('a proof two kinds share appears once', () => {
		const plan = vp.profilePlan(['studio ui', 'docs site'], table);
		const looks = plan.claims.filter((c) => c.claim.endsWith('`npm run look` at 1440, 820 and 390'));
		assert.equal(looks.length, 1);
	});

	test('the printed plan parses, and is refused only for the missing checker review', () => {
		const md = vp.formatPlan(vp.profilePlan(['export', 'engine'], table));
		assert.match(md, /^Kinds: export, engine\. This diff spans 2 kinds/m);
		const parsed = parsePlan(md);
		assert.equal(parsed.claims.length, vp.profilePlan(['export', 'engine'], table).claims.length);
		assert.deepEqual(parsed.errors, [parsed.errors.find((e) => /Plan reviewed by/.test(e))]);
	});

	test('a token-only change is theme work, not slide layout', () => {
		assert.deepEqual(kindsOf(['lib/base/base.tokens.css']), ['theme token']);
		assert.deepEqual(kindsOf(['lib/base/base.css']), ['slide layout']);
	});

	test('a claim survives the table: pipes and backslashes read back as written (CodeQL 1559)', () => {
		for (const text of ['a|b', 'a\\|b', 'ends in \\', 'p\\\\|q', '`a|b`', '||']) {
			assert.equal(cells(`| 1 | ${vp.escapeCell(text)} | unit | HIGH |`)[1], text, JSON.stringify(text));
		}
	});

	test('a kind with no row is an error, not a silent empty plan', () => {
		assert.throws(() => vp.profilePlan(['made up'], table), /no row for: made up/);
	});
});

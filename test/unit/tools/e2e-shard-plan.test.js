// The Studio E2E nightly's time-balanced legs (docs/e2e/shard-plan.mjs) and the report parser that
// re-blesses their weights (docs/scripts/e2e-shard-bless.mjs). The property that matters is that every
// (project, spec) pair lands in exactly one leg: a pair in no leg is a test that silently never runs.
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const load = (rel) => import(pathToFileURL(path.join(root, rel)).href);

const projects = [{ name: 'desktop' }, { name: 'compose-default', testMatch: /(lessons|filo-[a-z-]+)\.spec\.ts$/ }, { name: 'webkit-tablet' }];
const specs = ['a.spec.ts', 'ba.spec.ts', 'filo-live.spec.ts', 'journeys/x.spec.ts', 'lessons.spec.ts', 'new.spec.ts'];
const weights = {
	'desktop|e2e/a.spec.ts': 120,
	'desktop|e2e/lessons.spec.ts': 370,
	'compose-default|e2e/lessons.spec.ts': 371,
	'webkit-tablet|e2e/filo-live.spec.ts': 200,
	'webkit-tablet|e2e/journeys/x.spec.ts': 90,
	'desktop|e2e/ba.spec.ts': 15,
};

test('every (project, spec) pair lands in exactly one leg, weighted or not', async () => {
	const { planLegs, pairKey } = await load('docs/e2e/shard-plan.mjs');
	for (const n of [1, 2, 3, 8]) {
		const legs = planLegs({ projects, specs, weights, n });
		assert.equal(legs.length, n);
		const all = legs.flatMap((l) => l.keys);
		assert.equal(new Set(all).size, all.length, `n=${n}: a pair is in two legs`);
		const expected = [];
		for (const p of projects) for (const s of specs) if (!p.testMatch || p.testMatch.test(s)) expected.push(pairKey(p.name, s));
		assert.deepEqual([...all].sort(), expected.sort(), `n=${n}: a pair is missing or invented`);
	}
});

test("a project's own testMatch narrows its pairs before dealing", async () => {
	const { planLegs } = await load('docs/e2e/shard-plan.mjs');
	const keys = planLegs({ projects, specs, weights, n: 2 }).flatMap((l) => l.keys);
	const compose = keys.filter((k) => k.startsWith('compose-default|')).sort();
	assert.deepEqual(compose, ['compose-default|e2e/filo-live.spec.ts', 'compose-default|e2e/lessons.spec.ts']);
});

test('weighted pairs balance by seconds; an unweighted pair keeps its leg when others are added', async () => {
	const { planLegs, hashLeg } = await load('docs/e2e/shard-plan.mjs');
	const legs = planLegs({ projects: [{ name: 'p' }], specs: ['a', 'b', 'c', 'd'].map((s) => `${s}.spec.ts`), weights: { 'p|e2e/a.spec.ts': 300, 'p|e2e/b.spec.ts': 200, 'p|e2e/c.spec.ts': 100, 'p|e2e/d.spec.ts': 100 }, n: 2 });
	// Longest first into the lighter leg: 300 | 200, then 100 joins the 200 (300 | 300), then the tie goes to leg 1.
	assert.deepEqual(legs.map((l) => l.load), [400, 300]);
	const k = 'p|e2e/new.spec.ts';
	const where = (extra) => planLegs({ projects: [{ name: 'p' }], specs: ['new.spec.ts', ...extra], weights: {}, n: 8 }).findIndex((l) => l.keys.includes(k));
	assert.equal(where([]), hashLeg(k, 8));
	assert.equal(where(['zz.spec.ts', 'aa.spec.ts']), hashLeg(k, 8));
});

test('specsRegExp matches exactly the listed spec paths, by whole file name', async () => {
	const { specsRegExp } = await load('docs/e2e/shard-plan.mjs');
	const re = specsRegExp(['a.spec.ts', 'journeys/x.spec.ts']);
	assert.ok(re.test('/w/docs/e2e/a.spec.ts'));
	assert.ok(re.test('C:\\w\\docs\\e2e\\journeys\\x.spec.ts'));
	assert.ok(!re.test('/w/docs/e2e/ba.spec.ts'), 'a suffix of another name must not match');
	assert.ok(!re.test('/w/docs/e2e/x.spec.ts'), 'the folder is part of the name');
	assert.ok(!specsRegExp([]).test('/w/docs/e2e/a.spec.ts'), 'an empty leg matches nothing');
});

test('the bless parser times each test that ran, and skips what did not', async () => {
	const { parseReport } = await load('docs/scripts/e2e-shard-bless.mjs');
	const text = [
		'  ✓    2 [webkit-phone] › e2e/strip-drag.spec.ts:188:1 › @webkit-phone a long press (11.9s)',
		'  ✓    3 [webkit-phone] › e2e/strip-drag.spec.ts:200:1 › Workspace › AI keeps it (1.1m)',
		'  ✘    4 [desktop] › e2e/journeys/x.spec.ts:5:3 › suite › fails (250ms)',
		'  -    5 [desktop] › e2e/journeys/x.spec.ts:9:3 › skipped one',
		'  396 passed (38.7m)',
	].join('\n');
	assert.deepEqual(parseReport(text), {
		'webkit-phone|e2e/strip-drag.spec.ts|@webkit-phone a long press': 11.9,
		'webkit-phone|e2e/strip-drag.spec.ts|Workspace › AI keeps it': 66,
		'desktop|e2e/journeys/x.spec.ts|suite › fails': 0.25,
	});
});

test("a weight is the newest run's tests, each at its median: a file that grew is not weighed at its old size", async () => {
	const { pairWeights } = await load('docs/scripts/e2e-shard-bless.mjs');
	// `grew` gains a 100 s test a night. The median of its totals would be 200; the next night runs all 300.
	const grew = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`p|e2e/grew.spec.ts|t${i} | piped`, 100]));
	const runs = [
		{ ...grew(1), 'p|e2e/same.spec.ts|a': 10, 'p|e2e/gone.spec.ts|a': 5 },
		{ ...grew(2), 'p|e2e/same.spec.ts|a': 30 },
		{ ...grew(3), 'p|e2e/same.spec.ts|a': 20 },
	];
	assert.deepEqual(pairWeights(runs), { 'p|e2e/grew.spec.ts': 300, 'p|e2e/same.spec.ts': 20 });
});

test('a testMatch the planner cannot read throws instead of widening the project', async () => {
	const { planLegs } = await load('docs/e2e/shard-plan.mjs');
	for (const testMatch of ['**/a.spec.ts', ['a.spec.ts'], /a\.spec\.ts$/g]) {
		assert.throws(() => planLegs({ projects: [{ name: 'p', testMatch }], specs, weights: {}, n: 2 }), /cannot read/);
	}
	// A project's own RegExp is tested on the absolute path, as Playwright tests it.
	const keys = planLegs({ projects: [{ name: 'p', testMatch: /[\\/]journeys[\\/]/ }], specs, weights: {}, n: 2, testDir: '/w/docs/e2e' }).flatMap((l) => l.keys);
	assert.deepEqual(keys, ['p|e2e/journeys/x.spec.ts']);
});

test('every test file Playwright would load is listed, not only *.spec.ts', async () => {
	const fs = await import('node:fs');
	const os = await import('node:os');
	const { listSpecs } = await load('docs/e2e/shard-plan.mjs');
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-shard-'));
	try {
		fs.mkdirSync(path.join(dir, 'journeys'));
		for (const f of ['a.spec.ts', 'b.spec.tsx', 'c.test.mjs', 'journeys/d.spec.js', 'helper.ts', 'fixture.json']) fs.writeFileSync(path.join(dir, f), '');
		assert.deepEqual(listSpecs(dir), ['a.spec.ts', 'b.spec.tsx', 'c.test.mjs', 'journeys/d.spec.js']);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test('every leg carries an even share of every project, so one slow engine slows every leg alike', async () => {
	const { planLegs } = await load('docs/e2e/shard-plan.mjs');
	// One longest-first plan over ALL pairs gives desktop 100 + desktop 40 | webkit 70 + desktop 60 + webkit 30: both
	// webkit pairs in one leg. Per project, each leg gets one of them (desktop 100 + webkit 70 | desktop 60 + 40 + webkit 30).
	const projects = [{ name: 'desktop' }, { name: 'webkit-tablet' }];
	const specs = ['a.spec.ts', 'b.spec.ts', 'c.spec.ts'];
	const weights = { 'desktop|e2e/a.spec.ts': 100, 'desktop|e2e/b.spec.ts': 60, 'desktop|e2e/c.spec.ts': 40, 'webkit-tablet|e2e/a.spec.ts': 70, 'webkit-tablet|e2e/b.spec.ts': 30 };
	const legs = planLegs({ projects, specs, weights, n: 2 });
	for (const l of legs) assert.equal(l.keys.filter((k) => k.startsWith('webkit-tablet|') && weights[k]).length, 1, `webkit-tablet split evenly: ${l.keys.join(', ')}`);
	assert.deepEqual(legs.map((l) => l.load).sort((a, b) => a - b), [130, 170]);
});

test("a small project's one big pair is levelled by the big projects' small pairs, not stranded on one leg", async () => {
	const { planLegs } = await load('docs/e2e/shard-plan.mjs');
	// compose-default's real shape: one 6-minute `lessons` pair and little else, beside a big project of even small pairs.
	// Whole bins, heaviest project first, gave 140 | 90; dealt into the running totals, lightest project first, 120 | 110.
	const projects = [{ name: 'desktop' }, { name: 'compose-default' }];
	const specs = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'lessons'].map((s) => `${s}.spec.ts`);
	const weights = { 'compose-default|e2e/lessons.spec.ts': 60, 'compose-default|e2e/a.spec.ts': 10 };
	for (const s of specs.slice(0, 8)) weights[`desktop|e2e/${s}`] = 20;
	const loads = planLegs({ projects, specs, weights, n: 2 }).map((l) => l.load);
	assert.ok(Math.max(...loads) <= 120, `legs ${loads.join(' | ')}: the lump was not levelled`);
});

test('every weight in the committed file names a spec that exists', async () => {
	// A renamed or deleted spec keeps its old key otherwise, and the spec under its new name is dealt at the default
	// weight, so the legs drift out of balance with no error (the backdrop → finish spec renames, #4403; rename-vocabulary: keep).
	const { readFileSync, existsSync } = await import('node:fs');
	const weights = JSON.parse(readFileSync(path.join(root, 'docs/e2e/shard-weights.json'), 'utf8'));
	const missing = [...new Set(Object.keys(weights).filter((k) => k.includes('|')).map((k) => k.slice(k.indexOf('|') + 1)))].filter((spec) => !existsSync(path.join(root, 'docs', spec)));
	assert.deepEqual(missing, [], 'weights name specs that no longer exist: rename or drop their keys');
});

/** The nightly's e2e job and report job, as the workflow declares them. */
async function nightly() {
	const { readFileSync } = await import('node:fs');
	const { default: YAML } = await import('yaml');
	const { jobs } = YAML.parse(readFileSync(path.join(root, '.github/workflows/studio-e2e-nightly.yml'), 'utf8'));
	const script = jobs.plan.steps.find((s) => s.id === 'plan').run;
	const legs = Object.fromEntries([...script.matchAll(/^\s*(\w+)\) legs=(\d+)/gm)].map((m) => [m[1], Number(m[2])]));
	return { e2e: jobs.e2e, report: jobs['e2e-report'], script, legs };
}

test('the report job reads every leg the run has, and no other, in every scope', async () => {
	// A leg past LEGS is never read, so its failures go unreported; a LEGS past the matrix reads as a leg that never ran.
	const { execFileSync } = await import('node:child_process');
	const { mkdtempSync, readFileSync, rmSync } = await import('node:fs');
	const { tmpdir } = await import('node:os');
	const { e2e, report, script, legs } = await nightly();
	assert.equal(e2e.strategy.matrix.shard, '${{ fromJSON(needs.plan.outputs.shards) }}');
	assert.match(report.env.LEGS, /needs\.plan\.outputs\.legs/);
	assert.deepEqual(Object.keys(legs), ['nightly', 'weekly', 'all']);
	const dir = mkdtempSync(path.join(tmpdir(), 'e2e-plan-'));
	try {
		for (const [SCOPE, n] of Object.entries(legs)) {
			const out = path.join(dir, SCOPE);
			execFileSync('bash', ['-c', script], { env: { ...process.env, SCOPE, GITHUB_OUTPUT: out } });
			const got = Object.fromEntries(readFileSync(out, 'utf8').trim().split('\n').map((l) => l.split('=')));
			assert.deepEqual(got, { scope: SCOPE, legs: String(n), record: SCOPE === 'weekly' ? 'off' : 'on-failure', shards: JSON.stringify(Array.from({ length: n }, (_, k) => k + 1)) });
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('only a nightly-scope run writes on the nightly issue; the weekly specs and a whole run have their own', async () => {
	const { execFileSync } = await import('node:child_process');
	const { report } = await nightly();
	const heads = report.steps.map((s) => s.run || '').filter((r) => r.includes("TITLE='"));
	assert.equal(heads.length, 2);
	for (const run of heads) {
		const pick = run.slice(run.indexOf("TITLE='"), run.lastIndexOf("TITLE='")) + run.slice(run.lastIndexOf("TITLE='")).split('\n')[0];
		const title = (SCOPE) => execFileSync('bash', ['-euc', `${pick}\necho "$TITLE"`], { env: { ...process.env, SCOPE } }).toString();
		assert.match(title('nightly'), /^\[studio-e2e\] /);
		for (const scope of ['weekly', 'all']) assert.match(title(scope), /^\[studio-e2e-weekly\] /);
	}
	assert.match(report.env.SCOPE, /'11 7 \* \* 0' && 'weekly' \|\| 'nightly'/);
});

test('every spec runs nightly or weekly, never both and never neither; an untagged one is weekly', async () => {
	const { readFileSync } = await import('node:fs');
	const { listSpecs, scopeSpecs } = await load('docs/e2e/shard-plan.mjs');
	const dir = path.join(root, 'docs/e2e');
	const all = listSpecs(dir);
	const of = (scope) => scopeSpecs(all, scope, (f) => readFileSync(path.join(dir, f), 'utf8'));
	assert.deepEqual([...of('nightly'), ...of('weekly')].sort(), all);
	assert.deepEqual(of('all'), all);
	assert.ok(of('nightly').length && of('weekly').length);
	const text = { 'a.spec.ts': '// @critical: undo and redo\nx', 'b.spec.ts': 'x // about @critical: specs', 'c.spec.ts': '// @critical:\n' };
	assert.deepEqual(scopeSpecs(Object.keys(text), 'nightly', (f) => text[f]), ['a.spec.ts']);
	assert.throws(() => scopeSpecs(all, 'daily', () => ''), /nightly, weekly or all/);
});

/** Minutes a leg's step should take on a slow runner: the site build, then its tests over 2 workers at the slow rate. */
const SLOW_SITE_BUILD_MIN = 4.4; // step time less test time on run 52747721885's two slow legs; 3.0 on a fast one
const SLOW_RUNNER = 1.4; // the slowest leg of the five nights to 2026-12-30 (run 51939742871, leg 5)
const slowLegMinutes = (seconds) => SLOW_SITE_BUILD_MIN + (seconds / 2 / 60) * SLOW_RUNNER;
/** The slowest leg's minutes when that is past 90% of the step's limit, else null. */
const tooLong = (loads, limit) => {
	const worst = Math.max(...loads.map(slowLegMinutes));
	return worst > 0.9 * limit ? worst : null;
};

test('no leg is expected past 90% of its step limit on a slow runner', async () => {
	// The step cuts a leg at the limit, and the tests it had left never run. Red here at a re-bless: the suite outgrew
	// its legs, so add legs or cut test time (both change CI or the suite: the owner's call), not this number.
	// It reads the committed weights only: a spec with no weight yet, or growth since the last re-bless, is not in it.
	const { readFileSync } = await import('node:fs');
	const { planLegs, scopeSpecs } = await load('docs/e2e/shard-plan.mjs');
	const { e2e, legs } = await nightly();
	const limit = e2e.steps.find((s) => s.id === 'e2e')['timeout-minutes'];
	const weights = JSON.parse(readFileSync(path.join(root, 'docs/e2e/shard-weights.json'), 'utf8'));
	const pairs = Object.keys(weights).map((k) => k.split('|e2e/'));
	const projects = [...new Set(pairs.map((p) => p[0]))].map((name) => ({ name }));
	const specs = [...new Set(pairs.map((p) => p[1]))].sort();
	for (const [scope, n] of Object.entries(legs)) {
		const mine = scopeSpecs(specs, scope, (f) => readFileSync(path.join(root, 'docs/e2e', f), 'utf8'));
		const loads = planLegs({ projects, specs: mine, weights, n }).map((l) => l.load);
		const worst = tooLong(loads, limit);
		assert.equal(worst, null, `${scope}: a leg is expected to take ${worst?.toFixed(1)} min on a slow runner, past 90% of the ${limit}-minute step`);
	}
});

test('the headroom check catches the load that was cut on 2026-12-30', () => {
	// Sixteen legs held 30.8 minutes of tests each, and the one on a slow runner reached the 45-minute step.
	assert.ok(tooLong([20 * 120, 30.8 * 120], 45) > 45);
	assert.equal(tooLong([20 * 120, 24.7 * 120], 45), null);
});

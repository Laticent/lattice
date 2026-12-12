const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tally, compare, format, exitCode, joinBaselines } = require('../../../tools/lib/fit-harness/ratchet');

const row = (o) => ({ arm: 'structural', variant: 'orig', size: 'story', venue: 'hall', src: 'a.md', lost: 0, pages: [{ fits: true, cut: null }], ...o });

test('tally counts clipped and lost original slides of the structural arm only', () => {
  const t = tally([
    row({ pages: [{ fits: false, cut: 'content' }] }),
    row({ lost: 2 }),
    row({ pages: [{ fits: false, cut: 'footer' }] }), // a footer-only cut is not a clip
    row({ variant: 'add', pages: [{ fits: false, cut: 'content' }] }), // edits are not counted
    row({ arm: 'rescue-20-30', pages: [{ fits: false, cut: 'content' }] }), // simulated arms are not counted
  ]);
  assert.deepEqual(t, { 'a.md': { 'story@hall': { clip: 1, unreadable: 0, lost: 1 } } });
});

test('compare names a count that rose, and a count that fell as a win', () => {
  const base = { 'a.md': { 'story@hall': { clip: 2, lost: 1 } } };
  const r = compare(base, { 'a.md': { 'story@hall': { clip: 3, lost: 0 } } });
  assert.deepEqual(r.regressions, [{ src: 'a.md', cell: 'story@hall', metric: 'clip', was: 2, now: 3 }]);
  assert.deepEqual(r.wins, [{ src: 'a.md', cell: 'story@hall', metric: 'lost', was: 1, now: 0 }]);
});

test('a source or cell the baseline lacks starts at zero, so a new component that clips fails', () => {
  const r = compare({}, { 'new.md': { 'square@laptop': { clip: 1, lost: 0 } } });
  assert.equal(r.regressions.length, 1);
  assert.equal(compare({}, { 'new.md': { 'square@laptop': { clip: 0, lost: 0 } } }).regressions.length, 0);
});

test('format carries the marker the nightly workflow reads', () => {
  assert.match(format({ regressions: [{ src: 'a.md', cell: 'story@hall', metric: 'clip', was: 0, now: 1 }], wins: [] }), /ROSE above the baseline/);
  assert.match(format({ regressions: [], wins: [] }), /no count rose/);
});

test('an expected cell with no rows is NOT SCORED, never silently absent', () => {
  const t = tally([], [['a.md', 'story@hall']]);
  assert.deepEqual(t, { 'a.md': { 'story@hall': { unscored: true } } });
});

test('a run that scored nothing is not clean: every render failing must not read as green', () => {
  const base = { 'a.md': { 'story@hall': { clip: 1, lost: 0 } } };
  const r = compare(base, tally([], [['a.md', 'story@hall']]));
  assert.equal(r.nothingScored, true);
  assert.equal(exitCode(r), 3);
  assert.match(format(r), /NOTHING SCORED/);
  assert.doesNotMatch(format(r), /no count rose/);
  // and an empty run (no galleries matched) is not clean either
  assert.equal(compare(base, {}).nothingScored, true);
});

test('a cell the baseline scores but this run did not fails; a known-unscored cell does not', () => {
  const base = { 'a.md': { 'story@hall': { clip: 0, lost: 0 } }, 'd.md': { 'story@hall': { unscored: true } } };
  const now = tally([row({})], [['a.md', 'story@hall'], ['d.md', 'story@hall']]);
  const r = compare(base, now);
  assert.equal(exitCode(r), 0, 'diagram-like known gap stays visible but not red');
  const lost = compare({ ...base, 'b.md': { 'story@hall': { clip: 0, lost: 0 } } }, { ...now, 'b.md': { 'story@hall': { unscored: true } } });
  assert.equal(exitCode(lost), 3);
  assert.match(format(lost), /NOT SCORED/);
});

test('a known-unscored cell that scores again is reported for a bless, not as a regression', () => {
  const r = compare({ 'd.md': { 'story@hall': { unscored: true } } }, { 'd.md': { 'story@hall': { clip: 2, lost: 0 } } });
  assert.equal(r.regressions.length, 0);
  assert.equal(r.scored.length, 1);
});

test('exit codes: 0 clean, 1 a count rose', () => {
  assert.equal(exitCode(compare({ 'a.md': { 'x@y': { clip: 0, lost: 0 } } }, { 'a.md': { 'x@y': { clip: 0, lost: 0 } } })), 0);
  assert.equal(exitCode(compare({ 'a.md': { 'x@y': { clip: 0, lost: 0 } } }, { 'a.md': { 'x@y': { clip: 1, lost: 0 } } })), 1);
});

test('an unreadable page (crammed prose, no cut) is counted apart from clips', () => {
  const t = tally([row({ pages: [{ fits: false, cut: 'unreadable' }] }), row({ pages: [{ fits: false, cut: 'content' }, { fits: false, cut: 'unreadable' }] })]);
  assert.deepEqual(t['a.md']['story@hall'], { clip: 1, unreadable: 1, lost: 0 });
  const r = compare({ 'a.md': { 'story@hall': { clip: 1, lost: 0 } } }, t);
  assert.deepEqual(r.regressions, [{ src: 'a.md', cell: 'story@hall', metric: 'unreadable', was: 0, now: 1 }]);
});

test('a baseline source this run never walked is NOT SCORED, never silently absent', () => {
  // The chart kinds moved out of lib/components and the source walk lost them: their baseline
  // entries produced no cells, and a compare over the run's own cells read "no count rose".
  const base = { 'a.md': { 'story@hall': { clip: 0, lost: 0 } }, 'gone.md': { 'story@hall': { clip: 1, lost: 0 } } };
  const r = compare(base, { 'a.md': { 'story@hall': { clip: 0, lost: 0 } } });
  assert.deepEqual(r.regressions, [{ src: 'gone.md', cell: 'story@hall', metric: 'unscored', missing: true }]);
  assert.equal(exitCode(r), 3);
  assert.match(format(r), /NOT SCORED.*never walked it/);
  // A run asked for fewer cells (`--only`, `--sizes`) is not blamed for the rest.
  assert.deepEqual(compare(base, { 'a.md': { 'story@hall': { clip: 0, lost: 0 } } }, { inScope: (src) => src === 'a.md' }).regressions, []);
});

// The nightly sweeps each venue in its own leg (fit-nightly.yml); tools/fit-ratchet-join.js joins them.
const leg = (venue, clip = 0) => ({ 'b.md': { [`story@${venue}`]: { clip, unreadable: 0, lost: 0 } }, 'a.md': { [`square@${venue}`]: { clip: 0, unreadable: 0, lost: 0 } } });
const all = joinBaselines([leg('laptop'), leg('hall'), leg('phone')]);

test('merging the venue legs gives one sorted baseline holding every leg\'s cells', () => {
  assert.deepEqual(Object.keys(all), ['a.md', 'b.md']);
  assert.deepEqual(Object.keys(all['b.md']), ['story@hall', 'story@laptop', 'story@phone']);
  assert.equal(exitCode(compare(all, joinBaselines([leg('phone'), leg('laptop'), leg('hall')]))), 0);
});

test('a cell two legs both carry throws, so one leg can never silently overwrite another', () => {
  assert.throws(() => joinBaselines([leg('hall'), leg('hall', 1)]), /b\.md at story@hall is in more than one bless file/);
});

test('a leg that died writes no bless file, and its cells come back NOT SCORED, not clean', () => {
  const r = compare(all, joinBaselines([leg('laptop'), leg('hall')]));
  assert.deepEqual(r.regressions.map((x) => `${x.src} ${x.cell} ${x.metric}`).sort(), ['a.md square@phone unscored', 'b.md story@phone unscored']);
  assert.equal(exitCode(r), 3);
  assert.equal(exitCode(compare(all, joinBaselines([leg('laptop'), leg('hall'), leg('phone', 1)]))), 1);
});

test('a count that rose is listed before the NOT SCORED cells, so a dead leg cannot push it out of the issue excerpt', () => {
  const lines = format(compare(all, joinBaselines([leg('laptop'), leg('hall', 1)]))).split('\n');
  const rise = lines.findIndex((l) => l.includes('story@hall: clip 0 -> 1'));
  const unscored = lines.findIndex((l) => l.includes('NOT SCORED (the baseline'));
  assert.ok(rise >= 0 && unscored >= 0 && rise < unscored, lines.join('\n'));
});

test('the join tool writes no joined baseline when a named venue has no leg, and names it', () => {
  const { execFileSync } = require('node:child_process');
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fit-join-'));
  const put = (name, obj) => { const f = path.join(dir, name); fs.writeFileSync(f, JSON.stringify(obj)); return f; };
  const base = put('base.json', all);
  const out = path.join(dir, 'joined.json');
  const run = (files) => {
    try {
      return { code: 0, text: execFileSync(process.execPath, [path.join(__dirname, '../../../tools/fit-ratchet-join.js'), '--ratchet', base, '--venues', 'laptop,hall,phone', '--out', out, ...files], { encoding: 'utf8' }) };
    } catch (e) {
      return { code: e.status, text: e.stdout };
    }
  };
  try {
  const partial = run([put('l.json', leg('laptop')), put('p.json', leg('phone'))]);
  assert.equal(partial.code, 3);
  assert.match(partial.text, /venue hall has no leg baseline/);
  assert.equal(fs.existsSync(out), false);
  const whole = run([put('l2.json', leg('laptop')), put('h.json', leg('hall')), put('p2.json', leg('phone'))]);
  assert.equal(whole.code, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), all);
  assert.equal(run(['--venues']).code, 2); // an empty list would check no venue
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the join tool writes no joined baseline when a shard leg is missing, though its venue has another shard', () => {
  const { execFileSync } = require('node:child_process');
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fit-join-'));
  const put = (name, obj) => { const f = path.join(dir, name); fs.writeFileSync(f, JSON.stringify(obj)); return f; };
  // Shard legs: each venue's cells split by source, a.md in shard 1 and b.md in shard 2.
  const shard = (venue, src) => ({ [src]: leg(venue)[src] });
  const base = put('base.json', all);
  const out = path.join(dir, 'joined.json');
  const run = (extra, files) => {
    try {
      return { code: 0, text: execFileSync(process.execPath, [path.join(__dirname, '../../../tools/fit-ratchet-join.js'), '--ratchet', base, '--venues', 'laptop,hall,phone', ...extra, '--out', out, ...files], { encoding: 'utf8' }) };
    } catch (e) {
      return { code: e.status, text: e.stdout };
    }
  };
  try {
    const six = ['laptop', 'hall', 'phone'].flatMap((v) => [put(`${v}1.json`, shard(v, 'a.md')), put(`${v}2.json`, shard(v, 'b.md'))]);
    // hall's second shard died: every venue is still carried, so only the leg count can see it.
    const five = six.filter((f) => !f.endsWith('hall2.json'));
    // FALSIFIABLE: without --legs the venue check passes and the partial join is written.
    const blind = run([], five);
    assert.equal(blind.code, 3);
    assert.equal(fs.existsSync(out), true);
    fs.rmSync(out);
    const partial = run(['--legs', '6'], five);
    assert.equal(partial.code, 3);
    assert.match(partial.text, /1 of 6 legs have no baseline/);
    assert.equal(fs.existsSync(out), false);
    const whole = run(['--legs', '6'], six);
    assert.equal(whole.code, 0);
    assert.deepEqual(JSON.parse(fs.readFileSync(out, 'utf8')), all);
    assert.equal(run(['--legs', '0'], six).code, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the harness shards split the sources with no deck twice and none left out', () => {
  const path = require('node:path');
  const { fitSources } = require('../../../tools/lib/fit-harness/sources');
  const root = path.join(__dirname, '../../..');
  const every = fitSources(root);
  const shards = [1, 2, 3].map((i) => fitSources(root, { shard: { i, n: 3 } }));
  assert.ok(shards.every((s) => s.length >= Math.floor(every.length / 3)), shards.map((s) => s.length).join(','));
  assert.deepEqual(shards.flat().sort(), every);
  assert.deepEqual(fitSources(root, { shard: { i: 1, n: 1 } }), every);
});

test("fit-report's LEGS names every venue x shard the fit matrix runs, and nothing else", () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const YAML = require('yaml');
  const wf = YAML.parse(fs.readFileSync(path.join(__dirname, '../../../.github/workflows/fit-nightly.yml'), 'utf8'));
  const { venue, shard } = wf.jobs.fit.strategy.matrix;
  const matrix = venue.flatMap((v) => shard.map((s) => `${v}-${s}`)).sort();
  // A leg the matrix runs but LEGS omits is never joined; one LEGS names but the matrix drops reads NO BASELINE forever.
  assert.deepEqual(wf.jobs['fit-report'].env.LEGS.split(/\s+/).filter(Boolean).sort(), matrix);
  assert.deepEqual(wf.jobs['fit-report'].env.VENUES.split(/\s+/).filter(Boolean).sort(), [...venue].sort());
  // Every leg's sweep passes its own shard of the matrix's count.
  const sweep = wf.jobs.fit.steps.find((s) => /fit:harness/.test(s.run || ''));
  assert.match(sweep.run, new RegExp(`--shard "\\$SHARD/${shard.length}"`));
});

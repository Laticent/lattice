// The oracle (tools/oracle-core.mjs; owner, 2026-12-01, event 7dc70b5e "approve oracle").
// Each case is a real miss from the fleet's own history.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const REPO = path.join(__dirname, '..', '..', '..');
let oracle;
let relay;
before(async () => {
  oracle = await import(path.join(REPO, 'tools', 'oracle-core.mjs'));
  relay = require(path.join(REPO, 'tools', 'relay-core.js'));
});

const NOW = '2026-12-01T06:00:00Z';
const living = (session, goals) =>
  relay.livingHeader({ baton: 'held', holder: `J · ${session}`, since: 'x', checkpoint: 'y', head: 'abc1234', next: 'z', goals });
const session = (id, title, tags) => ({ id, title, tags, session_status: 'SESSION_STATUS_RUNNING' });
const open = (title, extra = {}) => ({ title, state: 'open', pushed_at: '2026-11-30T12:00:00Z', ...extra });

test('duplicate goals: Studio Startup and Studio Storage both building the vault', () => {
  const goal = { goal: 'a vault for Studio decks in lib/vault', waits_on: 'none', unblocks: 'none' };
  const snap = {
    now: NOW,
    sessions: [session('session_A', 'Studio Startup', ['line:studio-startup', 'pr:3701']), session('session_B', 'Studio Storage', ['line:studio-storage', 'pr:3702'])],
    prs: { 3701: open('startup', { living: { body: living('session_A', goal) } }), 3702: open('storage', { living: { body: living('session_B', { ...goal, goal: 'A vault for Studio decks, in lib/vault.' }) } }) },
  };
  const { items } = oracle.pass(snap);
  assert.deepEqual(items.map((i) => [i.heading, i.tag]), [['duplicate goals', 'decide']]);
  assert.match(items[0].text, /#3701 and #3702: keep one/);
  // The same goal on ONE line is that line's own work, not a duplicate.
  snap.sessions[1].tags = ['line:studio-startup', 'pr:3702'];
  assert.deepEqual(oracle.pass(snap).items, []);
});

test('stale plans: the S4 row on #3581 said open after the PR merged', () => {
  const plan = '```\n🗺️ Plan — fleet-metadata\n...\n  S4 · plan gate and its card\n    session A · PR 1 · #3590 open\n```';
  const snap = { now: NOW, prs: { 3581: open('plan', { plan: { body: plan } }), 3590: { title: 'S4', state: 'merged' } } };
  const { items } = oracle.pass(snap);
  assert.equal(items.length, 1);
  assert.match(items[0].text, /#3581's plan says #3590 is open; it is merged/);
  snap.prs[3590].state = 'open';
  assert.deepEqual(oracle.pass(snap).items, []);
});

test('superseded: #3674 was tested on code #3675 rewrote after its last push', () => {
  const snap = {
    now: NOW,
    prs: { 3674: open('fix', { pushed_at: '2026-11-30T10:00:00Z' }) },
    overlap: { prs: [{ number: 3674, files: ['lib/engine/render.js', 'docs/a.md'] }], pairs: [] },
    merged: [
      { number: 3675, merged_at: '2026-11-30T11:00:00Z', files: ['lib/engine/render.js'] },
      { number: 3600, merged_at: '2026-11-29T11:00:00Z', files: ['lib/engine/render.js'] },
    ],
  };
  const { items } = oracle.pass(snap);
  assert.equal(items.length, 1);
  assert.match(items[0].text, /^#3675 merged after #3674's last push and rewrote lib\/engine\/render\.js/);
  // Merged before the push: already tested against it.
  snap.merged[0].merged_at = '2026-11-30T09:00:00Z';
  assert.deepEqual(oracle.pass(snap).items, []);
});

test('overlaps across lines, gates that opened, a raise whose feature closed, and expired facts', () => {
  const snap = {
    now: NOW,
    sessions: [session('session_A', 'A', ['line:one', 'pr:10']), session('session_B', 'B', ['line:two', 'pr:11']), session('session_C', 'C', ['line:one', 'pr:12'])],
    prs: {
      10: open('a', { living: { body: living('session_A', { goal: 'g1', waits_on: '#9', unblocks: 'none' }) } }),
      11: open('b'),
      12: open('c'),
      9: { title: 'gate', state: 'merged' },
      20: { title: 'feature', state: 'closed' },
    },
    overlap: { prs: [], pairs: [{ a: 10, b: 11, files: ['x.js'] }, { a: 10, b: 12, files: ['y.js'] }] },
    raises: [{ raise: 21, feature: 20 }],
    facts: [{ key: 'studio-cap', text: '0.5 KB left', expires: '2026-11-30', source: '#3713' }],
  };
  const byHeading = Object.groupBy(oracle.pass(snap).items, (i) => i.heading);
  // #10 and #12 are one line's own PRs: not an overlap to route.
  assert.deepEqual(byHeading.overlaps.map((i) => i.text), ['#10 and #11 share 1 files (x.js): tell B to merge after #10']);
  assert.deepEqual(byHeading['gates opened'].map((i) => [i.tag, i.text]), [
    ['route', 'tell A: #9 merged (#10 waits on it)'],
    ['decide', '#21 raised the budget for #20, which closed unmerged: revert the raise or keep it'],
  ]);
  assert.match(byHeading['expired facts'][0].text, /"studio-cap" expired 2026-11-30/);
});

test('the pass shows six headings, caps each at three, and leaves out PRs untouched for a week', () => {
  const prs = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [n, open(`p${n}`)]));
  prs[6] = open('old', { pushed_at: '2026-11-01T00:00:00Z' });
  const pairs = [1, 2, 3, 4, 6].map((n) => ({ a: n, b: 5, files: ['f.js'] }));
  const { text, items } = oracle.pass({ now: NOW, prs, overlap: { prs: [], pairs } });
  assert.equal(items.length, 4);
  assert.match(text, /^ORACLE — 4 items on PRs pushed in 7 days/);
  assert.match(text, /… 1 more: \/oracle all/);
  for (const h of ['overlaps', 'duplicate goals', 'stale plans', 'superseded', 'expired facts', 'gates opened']) assert.match(text, new RegExp(`^${h} \\(`, 'm'));
  assert.match(text, /none \(shared facts land with oracle PR 2\)/);
  assert.equal(oracle.pass({ now: NOW, prs, overlap: { prs: [], pairs } }, { all: true }).items.length, 5);
});

test('the ledger: one block per line, its goal, PRs, files, waits on and what needs it', () => {
  const snap = {
    now: NOW,
    sessions: [session('session_A', 'Oracle', ['line:oracle', 'pr:30']), session('session_B', 'Facts', ['line:facts', 'pr:31'])],
    prs: {
      30: open('ledger', { living: { body: living('session_A', { goal: 'one view of the fleet', waits_on: 'none', unblocks: '#31' }) } }),
      31: open('facts', { living: { body: living('session_B', { goal: 'shared facts', waits_on: '#30', unblocks: 'none' }) } }),
    },
    overlap: { prs: [{ number: 30, files: ['a.js', 'b.js'] }], pairs: [] },
  };
  const text = oracle.ledger(snap);
  assert.match(text, /^LEDGER — 2 lines of work, 2 open PRs/);
  assert.match(text, /^oracle\n {2}goal {7}one view of the fleet\n {2}sessions {3}Oracle\n {2}open PRs {3}#30 · 2 files\n {2}waits on {3}none\n {2}unblocks {3}#31\n {2}needed by {2}facts$/m);
  assert.match(text, /^facts\n {2}goal {7}shared facts/m);
});

test('prior work: the stylesheet restart while the October loader already existed', () => {
  const sources = [
    { name: 'engineering/decisions/2026-10-18-on-demand-styles.md', text: '# On-demand styles\n\nThe loader fetches each layout stylesheet on demand.' },
    { name: 'followups.d/other.md', text: 'unrelated work on charts' },
  ];
  assert.deepEqual(oracle.priorHits(sources, 'stylesheet loader'), [
    { name: 'engineering/decisions/2026-10-18-on-demand-styles.md', line: 'The loader fetches each layout stylesheet on demand.' },
  ]);
  assert.deepEqual(oracle.priorHits(sources, 'stylesheet vault'), []);
  assert.deepEqual(oracle.priorHits(sources, 'a b'), []);
});

test('the living comment carries the brief\'s goal lines, and a plan card refuses an empty prior-work field', () => {
  const body = relay.buildLivingBody({
    cardText: '```\ncard\n```',
    card: { card: 'continuation', priorities: [{ title: 'x' }], context: { goal: 'one view', waits_on: '#3716', unblocks: 'none' } },
    holder: 'J · session_X',
    since: 'S',
    checkpoint: 'C',
    head: 'abc1234',
  });
  assert.match(body, /^goal: one view\nwaits on: #3716\nunblocks: none\n```/m);
  const { renderCard } = require(path.join(REPO, 'tools', 'agent-card.js'));
  const { loadDesks, loadProject } = require(path.join(REPO, 'tools', 'fleet-meta.js'));
  const plan = { card: 'plan', line: 'x', what: 'y', prior_work: 'none', earlier_calls: { searched: 's', calls: [] }, slices: [{ id: 'S1', title: 't', session: 'A', pr: 1 }], budget: { sessions: 1, agents: 1 } };
  assert.match(renderCard(plan, { desks: loadDesks(), ...loadProject() }).errors.join('\n'), /prior_work: name the earlier work/);
  assert.equal(renderCard({ ...plan, prior_work: 'the 2026-10-18 loader note' }, { desks: loadDesks(), ...loadProject() }).ok, true);
});

test('the edges: a closed gate, a merged feature, a live fact, "none." goals, no-session PRs, needed-by', () => {
  const g = (goal, waits = 'none') => ({ goal, waits_on: waits, unblocks: 'none' });
  const snap = {
    now: NOW,
    prs: {
      // Two PRs of one session with no live session record: one line, so neither an overlap nor a duplicate goal.
      40: open('a', { living: { body: living('session_Z', g('same goal', '#41')) } }),
      42: open('b', { living: { body: living('session_Z', g('same goal')) } }),
      // A goal of "none." is no goal.
      43: open('c', { living: { body: living('session_Y', g('None.')) } }),
      44: open('d', { living: { body: living('session_X', g('none written')) } }),
      41: { title: 'closed gate', state: 'closed' },
      50: { title: 'merged feature', state: 'merged' },
    },
    overlap: { prs: [], pairs: [{ a: 40, b: 42, files: ['x.js'] }] },
    // A raise whose feature merged, or is still open, spent its budget well.
    raises: [{ raise: 51, feature: 50 }, { raise: 52, feature: 42 }],
    facts: [{ key: 'k', text: 't', expires: '2026-12-31', source: 's' }],
  };
  // A closed (not merged) gate, a feature that merged and a fact that has not expired are no items.
  assert.deepEqual(oracle.pass(snap).items, []);
  const text = oracle.ledger(snap);
  // needed-by names only a line that waits on this line's PR: nothing here waits on #43.
  assert.match(text, /^session session_Y\n {2}goal {7}none written/m);
  assert.match(text, /^session session_Y[\s\S]*?needed by {2}none$/m);
});

test('raiseLinks reads every commit of git log --format=%s%n%b%x00, not only the first', () => {
  const log = 'feat(x): one (#3720)\n\nraise-for: #3700\n\0\nfix(y): two (#3721)\n\n\0\nchore(z): raise (#3722)\n\nRaise-For: #3710\n\0\n';
  assert.deepEqual(oracle.raiseLinks(log), [{ raise: 3720, feature: 3700 }, { raise: 3722, feature: 3710 }]);
});

test('a source that could not be read says so under its heading, never "none"', () => {
  const { text } = oracle.pass({ now: NOW, prs: {}, overlap: null, merged: null, raises: null, unread: { overlaps: 'npm run conflicts failed (gh: 502)' } });
  assert.match(text, /^overlaps \(0\)\n {2}not read: npm run conflicts failed \(gh: 502\)/m);
  assert.match(text, /^superseded \(0\)\n {2}not read: its source failed/m);
  assert.match(text, /^gates opened \(0\)\n {2}not read:/m);
  assert.doesNotMatch(text, /^overlaps \(0\)\n {2}none$/m);
  assert.match(oracle.pass({ now: NOW, prs: {}, unreadPrs: [3590] }).text, /^stale plans \(0\)\n {2}not read: #3590; any item about them is missing/m);
});

test('superseded uses the push time only: a comment edit after a merge does not hide it', () => {
  const snap = {
    now: NOW,
    prs: { 60: open('x', { pushed_at: null, updated_at: '2026-11-30T10:00:00Z', created_at: '2026-11-29T00:00:00Z' }) },
    overlap: { prs: [{ number: 60, files: ['a.js'] }], pairs: [] },
    merged: [{ number: 61, merged_at: '2026-11-30T12:00:00Z', files: ['a.js'] }],
  };
  // No push time: an update (a comment edit) is not a push, so no claim; the PR still counts as active by it.
  assert.deepEqual(oracle.pass(snap).items, []);
  snap.prs[60].pushed_at = '2026-11-30T10:00:00Z';
  assert.equal(oracle.pass(snap).items.length, 1);
});

test('stale plans, replayed from the real #3581 plan: it fires once #3616 merges, and is quiet just before', () => {
  // The plan card exactly as posted on issue #3581 (last edited 2026-11-30 13:42 UTC); #3616 merged at
  // 15:11 that day, and #2354 is still open. The Storage Desk's session carries the plan:issue-3581 tag.
  const body = fs.readFileSync(path.join(REPO, 'test', 'fixtures', 'oracle', 'plan-3581.md'), 'utf8');
  const at = (now, merged) => ({
    now,
    sessions: [{ id: 'session_01DPMMjGsBXjjiuVzjpAr5bU', title: '🗄️ Storage Desk', session_status: 'SESSION_STATUS_IDLE', tags: ['desk:storage', 'line:storage-vault', 'plan:issue-3581', 'pr:3616'] }],
    planCards: [{ where: 3581, at: '2026-11-30T13:42:16Z', body }],
    prs: { 3616: merged ? { title: 'slice 3', state: 'merged', merged_at: '2026-11-30T15:11:10Z' } : { title: 'slice 3', state: 'open' }, 2354: { title: 'desktop', state: 'open' } },
  });
  assert.deepEqual(oracle.planRefs(body), [3581, 3616, 2354]);
  assert.deepEqual(oracle.pass(at('2026-11-30T15:10:00Z', false)).items, []);
  const { items } = oracle.pass(at('2026-11-30T15:12:00Z', true));
  assert.equal(items.length, 1);
  assert.match(items[0].text, /^#3581's plan \(last edited 2026-11-30 13:42 UTC\) names #3616, which merged 2026-11-30 15:11 UTC: tell 🗄️ Storage Desk to repost the plan$/);
  // An edit after the merge makes the plan current again.
  const fresh = at('2026-11-30T15:12:00Z', true);
  fresh.planCards[0].at = '2026-11-30T15:11:30Z';
  assert.deepEqual(oracle.pass(fresh).items, []);
});

test('gates opened, replayed from 2026-12-02: #3765 waited on #3751, #3726 on #3762; each fires at the merge, quiet before', () => {
  // Real numbers and merge times. The living comments are built as npm run card -- --living now must
  // build them: goal and waits_on are required in every brief.
  const living = (goal, waitsOn) =>
    relay.buildLivingBody({ cardText: '```\ncard\n```', card: { card: 'continuation', priorities: [{ title: 'x' }], context: { goal, waits_on: waitsOn, unblocks: 'none' } }, holder: 'J · session_X', since: 'S', checkpoint: 'C', head: 'abc1234' });
  const cases = [
    { pr: 3765, title: 'site(home)', on: 3751, merged: '2026-12-02T19:39:03Z', session: '🏠 Home Redesign', tag: 'line:home-redesign' },
    { pr: 3726, title: 'feat(cc-query): /meter', on: 3762, merged: '2026-12-02T16:06:20Z', session: '🔁 Workflow · PR Overlap Tool', tag: 'line:pr-overlap' },
  ];
  for (const c of cases) {
    const snap = (now, merged) => ({
      now,
      sessions: [{ id: `session_${c.pr}`, title: c.session, session_status: 'SESSION_STATUS_IDLE', tags: [c.tag, `pr:${c.pr}`] }],
      prs: {
        [c.pr]: { title: c.title, state: 'open', pushed_at: '2026-12-02T12:00:00Z', living: { body: living(c.title, `#${c.on}`) } },
        [c.on]: merged ? { title: 'gate', state: 'merged', merged_at: c.merged } : { title: 'gate', state: 'open' },
      },
    });
    const before = new Date(Date.parse(c.merged) - 60e3).toISOString();
    const after = new Date(Date.parse(c.merged) + 60e3).toISOString();
    assert.deepEqual(oracle.pass(snap(before, false)).items, [], `#${c.pr} before`);
    const { items } = oracle.pass(snap(after, true));
    assert.deepEqual(items.map((i) => i.heading), ['gates opened'], `#${c.pr} after`);
    assert.equal(items[0].text, `tell ${c.session}: #${c.on} merged (#${c.pr} waits on it)`);
  }
});

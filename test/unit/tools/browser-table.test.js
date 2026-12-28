// The 🚦 card's browser table (tools/lib/browser-table.js; workflow/pre-merge-card.md §Pre-merge card,
// "The browser table"). Each refusal has its failing arm; the readers the merge tools use still read a card
// that carries the table.
process.env.FEYBON_REPO = 'Laticent/feybon';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const bt = require('../../../tools/lib/browser-table');
const { renderCard } = require('../../../tools/agent-card');
const { loadPlainWords } = require('../../../tools/fleet-meta');

const ROOT = path.join(__dirname, '..', '..', '..');
const OPTS = { plainWords: loadPlainWords() };
const HEAD = 'abcdef1234567890abcdef1234567890abcdef12';
const RUN = 'https://github.com/Laticent/feybon/actions/runs/42';
const row = (over = {}) => ({
  claim: 1,
  chromium: `pass ${RUN}`,
  firefox: `pass ${RUN}`,
  webkit: `fail ${RUN}`,
  iphone_simulator: 'unverified: the suite was not dispatched',
  ...over,
});
const plan = { claims: [{ n: 1 }, { n: 2 }] };
const card = (over = {}) => ({
  card: 'pre-merge', pr: 7, title: 'x',
  pick: { verdict: 'merge', why: 'green' },
  confidence: { level: 'very high', limited_by: 'nothing', graded_by: 'checker agent' },
  raise_it: 'nothing outstanding', raised: 'none', first_grade: 'very high', code_review: 'checker agent',
  change: { what: 'w', why: 'w' }, proof: { ran: `unit tests at ${HEAD.slice(0, 7)}` },
  risk: { if_wrong: 'a', revert: 'b', left_behind: 'none' },
  browsers: [row(), row({ claim: 2, webkit: `pass ${RUN}` })],
  ...over,
});

let read, gate;
before(async () => {
  read = await import(path.join(ROOT, 'tools', 'cabina', 'core', 'card-format.mjs'));
  gate = await import(path.join(ROOT, '.claude', 'hooks', 'owner-merge-gate.mjs'));
});

test('a well-formed table and a "no browser surface" line both pass', () => {
  assert.deepEqual(bt.browserErrors([row()], { plan }), []);
  assert.deepEqual(bt.browserErrors('no browser surface: docs only', { kinds: ['docs only'] }), []);
  assert.deepEqual(bt.browserErrors('no browser surface: engine only', { kinds: ['engine', 'workflow tooling'] }), []);
});

test('a missing table is refused when required, and only warned about (by npm run card) when not', () => {
  assert.match(bt.browserErrors(undefined).join(), /add the browser table/);
  assert.deepEqual(bt.browserErrors(undefined, { required: false }), []);
  assert.equal(bt.browsersRequired('2026-12-28T23:59:59Z'), false);
  assert.equal(bt.browsersRequired('2026-12-29T00:00:00Z'), true);
  assert.equal(bt.browsersRequired(undefined), true, 'no date (a --body file): the rule holds');
});

test('each bad cell is refused: no run link, a non-https link, no reason, a missing browser, a stray word', () => {
  const errs = (r) => bt.browserErrors([r]).join('\n');
  assert.match(errs(row({ chromium: 'pass' })), /claim 1, chromium/);
  assert.match(errs(row({ firefox: 'fail http://example.com/run' })), /claim 1, firefox/);
  assert.match(errs(row({ iphone_simulator: 'unverified:' })), /claim 1, iphone_simulator/);
  assert.match(errs(row({ webkit: 'ok' })), /claim 1, webkit/);
  assert.match(errs(row({ webkit: `PASS ${RUN}` })), /claim 1, webkit/, 'lower case only');
  assert.match(errs(row({ chromium: 'pass https://x.io/a)b' })), /claim 1, chromium/, 'a ")" would break the table');
  assert.match(errs(row({ chromium: 'pass https://x.io/a|b' })), /claim 1, chromium/, 'a "|" would break the table');
  const { firefox: _f, ...noFirefox } = row();
  assert.match(errs(noFirefox), /claim 1 has no firefox cell/);
});

test('a column must be a claim in the proof plan, and appear once', () => {
  assert.match(bt.browserErrors([row({ claim: 9 })], { plan }).join(), /claim 9 is not in the PR body's proof plan/);
  assert.match(bt.browserErrors([row(), row()], { plan }).join(), /claim 1 appears twice/);
  assert.deepEqual(bt.browserErrors([row({ claim: 9 })]), [], 'no plan read: nothing to cross-check');
});

test('"no browser surface" is refused for work a browser runs, and a one-liner must say it', () => {
  for (const kind of ['studio ui', 'docs site', 'export', 'desktop']) {
    assert.match(bt.browserErrors('no browser surface: trust me', { kinds: ['engine', kind] }).join(), new RegExp(`${kind}.*give the table`));
  }
  assert.match(bt.browserErrors('n/a').join(), /"no browser surface: <why>"/);
  assert.match(bt.browserErrors('no browser surface').join(), /"no browser surface: <why>"/, 'the reason is required');
});

test('the card prints one line in the fence and the Markdown table under it', () => {
  const r = renderCard(card(), OPTS);
  assert.equal(r.ok, true, r.errors.join('; '));
  const i = r.lines.findIndex((l) => l.trim() === 'browsers');
  assert.ok(i > r.lines.findIndex((l) => l.trim() === 'PROOF'), 'the line is under PROOF');
  assert.match(r.lines.slice(i + 1, i + 3).join(' '), /pass 5 · fail 1 · UNVERIFIED 2/);
  const [fenced, table] = r.text.split('\n```\n\n');
  assert.ok(!fenced.includes('| Chromium |'), 'the table is not inside the fence');
  const rows = table.split('\n').filter((l) => l.startsWith('| '));
  assert.deepEqual(rows.map((l) => l.split(' | ')[0].slice(2)), ['Browser', 'Chromium', 'Firefox', 'WebKit (Linux, Playwright)', 'iPhone Simulator']);
  assert.equal(rows[0], '| Browser | Claim 1 | Claim 2 |', 'one column per claim');
  assert.equal(rows[3], `| WebKit (Linux, Playwright) | [fail](${RUN}) | [pass](${RUN}) |`, 'a run link can be clicked');
  assert.match(rows[4], /UNVERIFIED: the suite was not dispatched/);
  // The renderer refuses a missing table by default; npm run card passes browsersRequired: false for an older PR.
  const { browsers: _b, ...bare } = card();
  assert.match(renderCard(bare, OPTS).errors.join(), /add the browser table/);
  assert.equal(renderCard(bare, { ...OPTS, browsersRequired: false }).ok, true);
  // A bad row prints its own error, not a "must be text" one from the schema.
  const bad = renderCard(card({ browsers: [row({ claim: 1.5 })] }), OPTS).errors.join('\n');
  assert.match(bad, /claim/);
  assert.doesNotMatch(bad, /must be text|oneOf/);
  // The kinds from git reach the check.
  assert.match(renderCard(card({ browsers: 'no browser surface: x', kinds: ['studio ui'] }), OPTS).errors.join(), /studio ui/);
  // A "|" in a reason cannot break the table.
  const piped = renderCard(card({ browsers: [row({ iphone_simulator: 'unverified: a | b' })] }), OPTS);
  assert.match(piped.text, /UNVERIFIED: a \\\| b \|$/m);
  // …nor a backslash before it.
  const slashed = renderCard(card({ browsers: [row({ iphone_simulator: 'unverified: a \\| b' })] }), OPTS);
  assert.ok(slashed.text.includes('UNVERIFIED: a \\\\\\| b |'), slashed.text.split('\n').at(-1));
});

test('the merge readers read a card that carries the table exactly as one that does not', () => {
  const withTable = renderCard(card(), OPTS).text;
  const without = renderCard(card({ browsers: 'no browser surface: a test card' }), OPTS).text;
  for (const body of [withTable, without]) {
    const c = read.readCard(body, HEAD);
    assert.equal(c.level, 'VERY HIGH');
    assert.equal(c.pick, 'MERGE');
    assert.equal(c.current, true);
    assert.equal(read.cardField(body, 'graded by'), 'checker agent');
    const comment = { body, author: 'saden1', createdAt: 't', updatedAt: 't' };
    assert.equal(read.newestCardOf([comment], 7), comment);
    // afk's card rule in the merge gate reads it the same way.
    assert.equal(gate.afkCardReason({ bot: false, head: HEAD, comments: [comment] }, 7), '');
  }
});

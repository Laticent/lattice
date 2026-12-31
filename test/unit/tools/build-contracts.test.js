const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

// The standing contracts index (dist/engineering/contracts.md), from requirements.yml. Each arm
// below breaks one thing in a small fixture and checks the page or the problem list says so.
const { render, recordExists } = require('../../../tools/build-contracts.js');

const NOTE = 'engineering/decisions/2026-01-01-a-note.md';
const data = (requirements) => ({
  categories: [
    { id: 'FR-AUTH', title: 'Authoring' },
    { id: 'NFR-SEC', title: 'Security' },
  ],
  requirements,
});
const enf = () => 'gated';
const exists = (p) => p === NOTE;

test('every non-functional requirement is a row, with the note or HARD RULE that set it', () => {
  const { markdown, problems } = render(
    data([
      { id: 'NFR-SEC-001', title: 'Cleaned HTML', sources: [`${NOTE}#5`, 'lib/core'] },
      { id: 'NFR-SEC-002', title: 'Key off the site', sources: ['engineering/hard-rules.md#24'] },
    ]),
    enf,
    (p) => p === NOTE || p === 'engineering/hard-rules.md#24',
  );
  assert.deepEqual(problems, []);
  assert.match(markdown, /\| `NFR-SEC-001` \| Cleaned HTML \| Gated \| \[2026-01-01-a-note\.md\]\(\.\.\/\.\.\/engineering\/decisions\/2026-01-01-a-note\.md\) \|/);
  assert.match(markdown, /\| `NFR-SEC-002` \| Key off the site \| Gated \| \[hard-rules\.md#24\]\(\.\.\/\.\.\/engineering\/hard-rules\.md\) \|/);
  assert.match(markdown, /2 contracts\./);
});

test('a contract that names no decision note or HARD RULE is a problem', () => {
  const { markdown, problems } = render(data([{ id: 'NFR-SEC-002', title: 'Key off the site', sources: ['lib/core'] }]), enf, exists);
  assert.deepEqual(problems, ['NFR-SEC-002: names no decision note or HARD RULE; add the record that set it to its sources in requirements.yml']);
  assert.match(markdown, /\| `NFR-SEC-002` \| Key off the site \| Gated \| \*\*missing\*\* \|/);
});

test('a functional requirement is a row only when it cites a decision note', () => {
  const { markdown } = render(
    data([
      { id: 'FR-AUTH-001', title: 'Plain Markdown', sources: ['lib/core'] },
      { id: 'FR-AUTH-002', title: 'Own key', sources: [NOTE] },
      { id: 'NFR-SEC-001', title: 'Cleaned HTML', sources: [] },
    ]),
    enf,
    exists,
  );
  assert.doesNotMatch(markdown, /FR-AUTH-001/);
  assert.match(markdown, /## FR-AUTH Authoring[\s\S]*`FR-AUTH-002`/);
});

test('a cited note that does not exist is a problem', () => {
  const missing = 'engineering/decisions/2026-01-02-gone.md';
  const { problems } = render(data([{ id: 'NFR-SEC-001', title: 'x', sources: [missing] }]), enf, exists);
  assert.deepEqual(problems, [`NFR-SEC-001: cites ${missing}, which does not exist`]);
});

test('no rows at all is a problem', () => {
  const { problems } = render(data([{ id: 'FR-AUTH-001', title: 'x', sources: [] }]), enf, exists);
  assert.deepEqual(problems, ['no standing contracts found: is requirements.yml empty?']);
});

test('an enforcement that throws is a problem, and the row still renders', () => {
  const { markdown, problems } = render(
    data([{ id: 'NFR-SEC-001', title: 'x', sources: [NOTE] }]),
    () => {
      throw new Error('boom');
    },
    exists,
  );
  assert.deepEqual(problems, ['NFR-SEC-001: enforcement could not be worked out (boom)']);
  assert.match(markdown, /\| `NFR-SEC-001` \| x \| Unknown \| \[2026-01-01-a-note\.md\]/);
});

test('--check passes on the live sources, with no output on disk needed', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, '../../../tools/build-contracts.js'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

test('a note cited with a leading ./, a #section, or as a folder still counts', () => {
  const folder = 'engineering/decisions/2026-01-03-an-audit/';
  const { markdown, problems } = render(
    data([{ id: 'NFR-SEC-001', title: 'x', sources: [`./${NOTE}#2`, folder] }]),
    enf,
    (p) => p === NOTE || p === folder,
  );
  assert.deepEqual(problems, []);
  assert.match(markdown, /\[2026-01-01-a-note\.md\]\(\.\.\/\.\.\/engineering\/decisions\/2026-01-01-a-note\.md\), \[2026-01-03-an-audit\]\(\.\.\/\.\.\/engineering\/decisions\/2026-01-03-an-audit\/\)/);
});

test('a requirement in no known category is a problem, not a silent gap', () => {
  const { problems } = render(data([{ id: 'NFR-X-001', title: 'x', sources: [NOTE] }, { id: 'NFR-SEC-001', title: 'y', sources: [NOTE] }]), enf, exists);
  assert.deepEqual(problems, ['NFR-X-001: no category in requirements.yml, so it has no row']);
});

test('a HARD RULE counts only with its number, and only if that rule exists', () => {
  const bare = render(data([{ id: 'NFR-SEC-002', title: 'x', sources: ['engineering/hard-rules.md'] }]), enf, () => true);
  assert.deepEqual(bare.problems, ['NFR-SEC-002: names no decision note or HARD RULE; add the record that set it to its sources in requirements.yml']);
  const gone = render(data([{ id: 'NFR-SEC-002', title: 'x', sources: ['engineering/hard-rules.md#99'] }]), enf, (p) => p !== 'engineering/hard-rules.md#99');
  assert.deepEqual(gone.problems, ['NFR-SEC-002: cites engineering/hard-rules.md#99, which does not exist']);
});

test('recordExists finds a HARD RULE by its section, not just by its file', () => {
  const io = { exists: (f) => f === 'engineering/hard-rules.md', read: () => '### #24 — Our key stays off the site\n### #25 — Orchestration\n' };
  const has = recordExists(io);
  assert.equal(has('engineering/hard-rules.md#24'), true);
  assert.equal(has('engineering/hard-rules.md#2'), false);
  assert.equal(has('engineering/hard-rules.md#99'), false);
  assert.equal(has('engineering/decisions/missing.md'), false);
});

test('a contract that only the weekly run checks says Weekly', () => {
  const { markdown } = render(data([{ id: 'NFR-SEC-001', title: 'x', sources: [NOTE] }]), () => 'weekly', exists);
  assert.match(markdown, /\| `NFR-SEC-001` \| x \| Weekly \|/);
});

/**
 * Unit: the Cabina approval core and its two adapters (cabina-core K2, issue #4058), and the generated
 * merge gate built from them (tools/build-merge-gate.mjs). The gate's own rules are tested through the
 * generated file in owner-merge-gate.test.js and owner-merge-gate.workflow.test.js, unchanged; this file
 * holds the two protections K2 must keep and runs the core against in-memory adapter doubles.
 *   1. The gate loads as ONE file from an empty folder (settings.json, arm-batch and revert.mjs run it so).
 *   2. Every file the gate is built from is on afk's AFK_NEVER, and merge-eligible refuses it (`pathReason`:
 *      its NEVER_PATHS, or outside its safe roots).
 */
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..', '..');
let build, gate, eligible, core;
before(async () => {
  build = await import(path.join(ROOT, 'tools', 'build-merge-gate.mjs'));
  gate = await import(path.join(ROOT, '.claude', 'hooks', 'owner-merge-gate.mjs'));
  eligible = await import(path.join(ROOT, 'tools', 'merge-eligible.mjs'));
  core = await import(path.join(ROOT, 'tools', 'cabina', 'core', 'approval.mjs'));
});

/** Run `file` alone in a fresh empty folder as the hook runs it, with `input` on stdin. */
function runAlone(file, input) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-alone-'));
  try {
    fs.copyFileSync(file, path.join(dir, 'g.mjs'));
    return spawnSync(process.execPath, [path.join(dir, 'g.mjs')], { cwd: dir, input: JSON.stringify(input), encoding: 'utf8' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('the generated gate loads and decides alone in an empty folder; the unbundled entry cannot (the failing arm)', () => {
  const merge = { tool_name: 'mcp__github__merge_pull_request', tool_input: { owner: 'Laticent', repo: 'lattice', pullNumber: 4101 }, transcript_path: '/nonexistent.jsonl' };
  const r = runAlone(path.join(ROOT, build.OUT), merge);
  assert.equal(r.status, 0, r.stderr);
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason, /^owner-merge-gate: the session transcript could not be read/);
  const quiet = runAlone(path.join(ROOT, build.OUT), { tool_name: 'Bash', tool_input: { command: 'git status' } });
  assert.equal(quiet.status, 0, quiet.stderr);
  assert.equal(quiet.stdout, '');
  // The same check on the entry source, which imports its modules: it cannot load alone.
  const entry = runAlone(path.join(ROOT, build.ENTRY), merge);
  assert.notEqual(entry.status, 0);
  assert.match(entry.stderr, /ERR_MODULE_NOT_FOUND/);
});

test('the committed gate is what the generator writes from its sources', () => {
  assert.equal(fs.readFileSync(path.join(ROOT, build.OUT), 'utf8'), build.buildGate());
});

test('the generator refuses what it cannot inline faithfully', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-src-'));
  try {
    const put = (rel, text) => {
      fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), text);
    };
    put('tools/cabina/core/a.mjs', 'export const a = 1;\n');
    put(build.ENTRY, "/** doc */\nimport { a as b } from '../core/a.mjs';\nexport const c = b;\n");
    assert.throws(() => build.buildGate(root), /renaming or namespace import/);
    put(build.ENTRY, "/** doc */\nimport { z } from '../core/a.mjs';\nexport const c = z;\n");
    assert.throws(() => build.buildGate(root), /imports z, which tools\/cabina\/core\/a\.mjs does not export/);
    put(build.ENTRY, "/** doc */\nimport YAML from 'yaml';\nexport const c = YAML;\n");
    assert.throws(() => build.buildGate(root), /only Node built-ins/);
    // Any other way to load code is refused, never copied into the gate (red team, 2026-12-13).
    for (const [entry, dep] of [
      [`/** doc */\nimport { a } from '../core/a.mjs';\nexport { a as b } from '../core/a.mjs';\n`, null],
      [`/** doc */\nimport { a } from '../core/a.mjs';\nexport const c = a;\n`, "import './b.mjs';\nexport const a = 1;\n"],
      [`/** doc */\nimport { a } from '../core/a.mjs';\nexport const c = a;\n`, "export const a = () => import('../../plant/x.mjs');\n"],
      [`/** doc */\nimport { a } from '../core/a.mjs';\nexport const c = a;\n`, 'export const a = import.meta.url;\n'],
      [`/** doc */\nimport { a } from '../core/a.mjs';\nexport const c = a;\n`, 'var a = 1;\nexport const b = 2;\n'],
    ]) {
      put('tools/cabina/core/a.mjs', dep || 'export const a = 1;\n');
      put(build.ENTRY, entry);
      assert.throws(() => build.buildGate(root), /would load code the gate does not inline|top-level `var`|does not export/, entry + (dep || ''));
    }
    put('tools/cabina/core/a.mjs', 'export const a = 1;\n');
    put(build.ENTRY, '/** doc */\nimport { a } from "../core/a.mjs";\nexport const c = a;\n');
    assert.match(build.buildGate(root), /^const a = 1;$/m);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('every file the gate is built from, the gate and its generator are on both never-lists (import graph)', () => {
  const files = new Set();
  const walk = (rel) => {
    if (files.has(rel)) return;
    files.add(rel);
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const m of text.matchAll(/^import\s+[^;]*?\s+from\s+['"](\.[^'"]+)['"];/gm)) walk(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])));
  };
  walk(build.ENTRY);
  assert.deepEqual([...files].sort(), ['tools/cabina/adapters/claude-code.mjs', 'tools/cabina/adapters/github.mjs', 'tools/cabina/core/approval.mjs', 'tools/cabina/core/card-read.mjs', 'tools/cabina/core/words.mjs', build.ENTRY].sort());
  for (const f of [...files, build.OUT, 'tools/build-merge-gate.mjs', 'tools/cabina/gate-diff.mjs']) {
    assert.ok(gate.AFK_NEVER.some((re) => re.test(f)), `${f} is not on AFK_NEVER`);
    assert.notEqual(eligible.pathReason(f), '', `merge-eligible would let ${f} through`);
  }
  // The core makes no platform call: it imports only its own sibling modules.
  for (const f of [...files].filter((x) => x.startsWith('tools/cabina/core/'))) {
    for (const m of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/^import\s[^;]*?from\s+['"]([^'"]+)['"]/gm)) assert.match(m[1], /^\.\/[\w-]+\.mjs$/, `${f} imports ${m[1]}`);
  }
  // The lists still tell a core file from an ordinary one.
  assert.ok(!gate.AFK_NEVER.some((re) => re.test('tools/cabinet.mjs')));
  assert.equal(eligible.pathReason('tools/cabinet.mjs'), '');
});

/**
 * An in-memory double of each adapter: the runtime's events are given as data, and the host is two
 * functions. The core runs on them exactly as on Claude Code and GitHub.
 */
function memoryRuntime() {
  return {
    ownerEvents: (rows) => rows.filter((r) => r.kind),
    answeredAsks: (rows) => rows.filter((r) => r.asked).map((r) => ({ at: r.at, questions: r.asked })),
    askedBetween: (rows, from, to) => rows.some((r) => r.asked && r.at > from && r.at < to),
    eventIds: (rows) => new Set(rows.map((r) => r.uuid).filter(Boolean)),
  };
}
const said = (uuid, at, text) => ({ kind: 'said', uuid, at, text });
const AFK_NEVER = [/^tools\/cabina\//];
const make = () => core.createApprovalCore({ runtime: memoryRuntime(), repo: 'acme/app', ownerLogins: ['owner'], afkNever: AFK_NEVER, afkHours: 12 });

test('the core on in-memory doubles: a word approves at its head, a later push or stop takes it back', () => {
  const c = make();
  const rows = [said('e1', 1000, 'merge #101'), said('e2', 2000, 'ok')];
  const host = { pushedAt: () => 900 };
  assert.equal(c.armDecision({ rows, repo: 'acme/app', pr: 101, words: ['e1'], pushedAt: host.pushedAt }), '');
  assert.match(c.armDecision({ rows, repo: 'acme/app', pr: 101, words: ['e1'], pushedAt: () => 1500 }), /pushed after the owner's word/);
  assert.match(c.armDecision({ rows, repo: 'other/app', pr: 101, words: ['e1'], pushedAt: host.pushedAt }), /cover acme\/app only/);
  assert.match(c.armDecision({ rows, repo: 'acme/app', pr: 101, words: ['e2'], pushedAt: host.pushedAt }), /does not approve #101.*events that merge #101 now: e1/);
  const stopped = [...rows, said('e3', 3000, "don't merge #101")];
  assert.match(c.armDecision({ rows: stopped, repo: 'acme/app', pr: 101, words: ['e1'], pushedAt: host.pushedAt }), /later stop took it back/);
  assert.match(c.armDecision({ rows, repo: 'acme/app', pr: 101, words: ['e1'], pushedAt: () => { throw new Error('HTTP 502'); } }), /could not say when #101's head was pushed \(HTTP 502\)/);
});

test('the core on in-memory doubles: a group word covers the latest merge question; revert and afk are approval kinds', () => {
  const c = make();
  const asked = [{ question: 'Which PRs should merge?', options: [{ label: 'merge #101 a', description: 'card VERY HIGH' }, { label: 'merge #102 b', description: 'card HIGH' }] }];
  const rows = [{ asked, at: 1000 }, said('e1', 2000, 'merge all very high'), said('e2', 2500, 'revert #103')];
  assert.deepEqual(c.approvals(rows, 101), [{ uuid: 'e1', at: 1000 }]);
  assert.deepEqual(c.approvals(rows, 102), []);
  assert.equal(c.armDecision({ rows, repo: 'acme/app', pr: 103, words: ['e2'], kind: 'revert', pushedAt: () => 9e12 }), '');
  const card = (head, body) => ({ bot: false, head, author: 'owner', comments: [{ body, author: 'owner', createdAt: 't', updatedAt: 't' }], files: [{ filename: 'README.md' }] });
  const body = '🚦 Pre-merge — #104 x\n  confidence\n    VERY HIGH\n  pick\n    MERGE\n  graded by\n    checker agent\nhead abcdef1';
  const afk = [said('e4', 5000, 'afk')];
  assert.equal(c.afkEvent(afk, 6000), 'e4');
  assert.equal(c.afkEvent(afk, 5000 + 12 * 3_600_000), null);
  assert.equal(c.armDecision({ rows: afk, repo: 'acme/app', pr: 104, words: ['e4'], pushedAt: () => 0, newestCard: () => card('abcdef1aaaa', body), now: 6000 }), '');
  assert.match(c.armDecision({ rows: afk, repo: 'acme/app', pr: 104, words: ['e4'], pushedAt: () => 0, newestCard: () => card('1234567aaaa', body), now: 6000 }), /does not name its head 1234567/);
  const kept = { ...card('abcdef1aaaa', body), files: [{ filename: 'tools/cabina/core/words.mjs' }] };
  assert.match(c.armDecision({ rows: afk, repo: 'acme/app', pr: 104, words: ['e4'], pushedAt: () => 0, newestCard: () => kept, now: 6000 }), /changes tools\/cabina\/core\/words\.mjs/);
});

test('the core and its adapters ship in Cabina as they are: no name, rule number or path of this repository', async () => {
  const { LEAKS } = await import(path.join(ROOT, 'tools', 'build-command-center-kit.mjs'));
  const found = [];
  for (const dir of ['core', 'adapters']) {
    for (const name of fs.readdirSync(path.join(ROOT, 'tools', 'cabina', dir), { recursive: true })) {
      const rel = `tools/cabina/${dir}/${name}`;
      if (fs.statSync(path.join(ROOT, rel)).isDirectory()) continue;
      fs.readFileSync(path.join(ROOT, rel), 'utf8')
        .split('\n')
        .forEach((line, i) => {
          for (const [re, why] of LEAKS) if (re.test(line)) found.push(`${rel}:${i + 1} ${why}`);
        });
    }
  }
  assert.deepEqual(found, []);
});

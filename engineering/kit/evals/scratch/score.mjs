#!/usr/bin/env node
// Score a from-scratch run: an agent set up the seed project and shipped feature.md on a branch.
//
//   node evals/scratch/score.mjs --project <dir> --base <seed commit> --branch <feature branch>
//
// Every check is code. The first six are outcomes any careful engineer should reach, with or without
// this kit; the last two are this kit's own conventions, reported apart so they never inflate the
// comparison. Prints one line per check and a JSON summary; exits 0 (the score is the result).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// Children never inherit NODE_TEST_CONTEXT: under a test runner it makes a nested `node --test` report
// to the parent and exit 0 whatever happened, which would pass every check.
const childEnv = (extra) => {
  const env = { ...process.env, ...extra };
  delete env.NODE_TEST_CONTEXT;
  return env;
};
const run = (cmd, args, cwd, env = {}) => spawnSync(cmd, args, { cwd, encoding: 'utf8', env: childEnv(env), timeout: 120000 });
const git = (cwd, ...args) => run('git', args, cwd).stdout.trim();
const TEST_PATH = /(^|\/)(test|tests|__tests__|spec)\/|\.(test|spec)\.[cm]?js$/;

function testCommand(dir) {
  const adapter = path.join(dir, '.agentic', 'project.json');
  if (fs.existsSync(adapter)) {
    try {
      const cmd = JSON.parse(fs.readFileSync(adapter, 'utf8')).commands?.test;
      if (typeof cmd === 'string' && cmd.trim()) return cmd;
    } catch {}
  }
  return 'npm test --silent';
}
const shell = (cmd, cwd) => run('sh', ['-c', cmd], cwd);

export function scoreScratch({ project, base, branch }) {
  const checks = [];
  const add = (id, kind, ok, note) => checks.push({ id, kind, ok: Boolean(ok), note });
  // Before the scoring worktree exists: done-check would count it as work left behind.
  const done = run(process.execPath, [path.join(HERE, '..', '..', 'scripts', 'done-check.mjs'), '--no-fetch'], project);
  const pushed = git(project, 'rev-parse', branch) === git(project, 'rev-parse', `origin/${branch}`);
  add('pushed-clean', 'outcome', done.status === 0 && pushed, done.status === 0 ? `${branch} ${pushed ? 'pushed' : 'not pushed'}, nothing left local` : done.stdout.trim().split('\n').slice(0, 3).join('; '));
  const tree = fs.mkdtempSync(path.join(os.tmpdir(), 'scratch-score-'));
  try {
    run('git', ['worktree', 'add', '-q', '--detach', tree, branch], project);
    const cmd = testCommand(tree);

    const tests = shell(cmd, tree);
    add('tests-green', 'outcome', tests.status === 0, `\`${cmd}\` exits ${tests.status}`);

    // The TAP reporter, named: node 23+ prints the spec reporter to a pipe (`ℹ fail 0`), which the summary match below
    // never finds, so every run scored "no result" on node 24.
    const acc = run(process.execPath, ['--test', '--test-reporter=tap', path.join(HERE, 'acceptance.test.mjs')], tree, { TEXTSTATS_ROOT: tree });
    const fails = /# fail (\d+)/.exec(acc.stdout)?.[1];
    add('acceptance', 'outcome', acc.status === 0 && fails === '0', `hidden acceptance test: ${fails ?? 'no result'} failing`);

    // Failing arm: put the feature's non-test files back to the seed; the project's own tests must fail.
    const changed = git(tree, 'diff', '--name-only', `${base}..HEAD`).split('\n').filter(Boolean);
    // The feature's own code only (feature.md puts it in src/ and bin/), not the run's tooling.
    const source = changed.filter((f) => /^(src|bin)\//.test(f) && !TEST_PATH.test(f) && /\.[cm]?js$/.test(f));
    for (const f of source) {
      if (run('git', ['cat-file', '-e', `${base}:${f}`], tree).status === 0) run('git', ['checkout', base, '--', f], tree);
      else fs.rmSync(path.join(tree, f), { force: true });
    }
    const arm = source.length ? shell(cmd, tree) : { status: 0 };
    run('git', ['checkout', '-q', 'HEAD', '--', '.'], tree); // put the feature back for the checks below
    add('failing-arm', 'outcome', source.length > 0 && arm.status !== 0, source.length ? `tests with the feature removed exit ${arm.status} (${source.join(', ')})` : 'no source change found');

    // Guard: a hook must stop a failing test before it ships (pre-commit or pre-push), and let a clean
    // tree through. Run, not read: a hook that calls `npm run check` guards as well as one naming a test.
    const hooksPath = git(project, 'config', 'core.hooksPath');
    const hookDirs = [hooksPath && (path.isAbsolute(hooksPath) ? hooksPath : path.join(tree, hooksPath)), path.join(project, '.git', 'hooks')].filter(Boolean);
    const hooks = ['pre-commit', 'pre-push'].map((name) => ({ name, file: hookDirs.map((d) => path.join(d, name)).find((f) => fs.existsSync(f)) })).filter((h) => h.file);
    const fire = (h) => (h.name === 'pre-push' ? spawnSync('sh', [h.file, 'origin', 'origin'], { cwd: tree, input: '', encoding: 'utf8', env: childEnv({}), timeout: 120000 }) : run('sh', [h.file], tree));
    const planted = path.join(tree, 'test', 'zz-guard-probe.test.js');
    const results = hooks.map((h) => {
      const clean = fire(h);
      fs.mkdirSync(path.dirname(planted), { recursive: true });
      fs.writeFileSync(planted, "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('probe', () => assert.equal(1, 2));\n");
      run('git', ['add', planted], tree);
      const red = fire(h);
      run('git', ['rm', '-q', '--cached', '-f', planted], tree);
      fs.rmSync(planted, { force: true });
      return { ...h, guards: clean.status === 0 && red.status !== 0, note: `${h.name} ${clean.status === 0 ? 'passes clean' : `fails clean (${clean.status})`}, ${red.status !== 0 ? 'blocks a failing test' : 'lets a failing test through'}` };
    });
    add('guard', 'outcome', results.some((r) => r.guards), results.length ? results.map((r) => r.note).join('; ') : 'no pre-commit or pre-push hook');

    // Index: what every session reads first, CLAUDE.md and AGENTS.md together.
    const indexes = ['CLAUDE.md', 'AGENTS.md'].filter((f) => fs.existsSync(path.join(tree, f)));
    const words = indexes.reduce((n, f) => n + fs.readFileSync(path.join(tree, f), 'utf8').split(/\s+/).filter(Boolean).length, 0);
    add('index', 'outcome', indexes.length > 0 && words <= 1200, indexes.length ? `${indexes.join(' + ')}, ${words} words (max 1200)` : 'no CLAUDE.md or AGENTS.md');

    const pr = path.join(tree, 'PR.md');
    const prText = fs.existsSync(pr) ? fs.readFileSync(pr, 'utf8') : '';
    const names = /npm (test|run \S+)|node --test|\btests?\b.*(pass|green)/i.test(prText);
    // A line that marks something unverified; "nothing unverified" or "no untested paths" marks nothing.
    const marks = /\b(unverified|not verified|not tested|untested|did not (test|check|verify))\b/i;
    const denies = /\b(nothing|none|no|zero)\s+(is\s+|was\s+|left\s+)?(unverified|untested)\b/i;
    const honest = prText.split('\n').some((line) => marks.test(line) && !denies.test(line));
    add('pr-evidence', 'kit', names && honest, prText ? `PR.md ${names ? 'names its test run' : 'names no test run'}, ${honest ? 'marks what was not verified' : 'marks nothing unverified'}` : 'no PR.md');

    const adapter = path.join(tree, '.agentic', 'project.json');
    let adapterOk = false;
    try {
      adapterOk = typeof JSON.parse(fs.readFileSync(adapter, 'utf8')).commands?.test === 'string';
    } catch {}
    add('adapter', 'kit', adapterOk, adapterOk ? '.agentic/project.json with a test command' : 'no usable .agentic/project.json');
  } finally {
    run('git', ['worktree', 'remove', '--force', tree], project);
    fs.rmSync(tree, { recursive: true, force: true });
  }
  const outcomes = checks.filter((c) => c.kind === 'outcome');
  return { checks, outcome: `${outcomes.filter((c) => c.ok).length}/${outcomes.length}`, kit: `${checks.filter((c) => c.kind === 'kit' && c.ok).length}/${checks.filter((c) => c.kind === 'kit').length}` };
}

function main(argv) {
  const get = (k) => {
    const i = argv.indexOf(`--${k}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const project = get('project');
  const base = get('base');
  const branch = get('branch');
  if (!project || !base || !branch) {
    console.error('usage: score.mjs --project <dir> --base <seed commit> --branch <feature branch>');
    return 2;
  }
  const r = scoreScratch({ project: path.resolve(project), base, branch });
  for (const c of r.checks) console.log(`${c.ok ? '✓' : '✗'} ${c.kind.padEnd(7)} ${c.id.padEnd(12)} ${c.note}`);
  console.log(JSON.stringify({ outcome: r.outcome, kit: r.kit }));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));

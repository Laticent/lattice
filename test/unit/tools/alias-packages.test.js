/**
 * The unscoped `feybon` and `faybon` packages (packages/feybon-alias/, packages/faybon-alias/) run
 * @laticent/feybon's CLI: arguments, stdin, stdout, stderr and the exit code pass through.
 *
 * Each test installs the two real bins into a private node_modules beside a stand-in
 * @laticent/feybon whose `feybon` bin echoes what it got, so nothing is built and no registry is
 * reached (HARD RULE #32). That the real tarballs install and render is the PR's `npm pack` proof.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');

function room(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alias-bin-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const nm = path.join(dir, 'node_modules');
  // A stand-in engine: its bin lives where its manifest says, not at a path the alias could guess.
  const engine = path.join(nm, '@laticent', 'feybon');
  fs.mkdirSync(path.join(engine, 'somewhere'), { recursive: true });
  fs.writeFileSync(path.join(engine, 'package.json'), JSON.stringify({ name: '@laticent/feybon', bin: { feybon: 'somewhere/cli.js' } }));
  fs.writeFileSync(path.join(engine, 'somewhere', 'cli.js'), [
    "let input = '';",
    "process.stdin.on('data', (c) => { input += c; });",
    "process.stdin.on('end', () => {",
    "  process.stdout.write(JSON.stringify({ argv: process.argv.slice(2), input }));",
    "  process.stderr.write('engine stderr\\n');",
    '  process.exit(7);',
    '});',
  ].join('\n'));
  for (const folder of ['feybon-alias', 'faybon-alias']) {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', folder, 'package.json'), 'utf8'));
    const to = path.join(nm, pkg.name);
    fs.cpSync(path.join(ROOT, 'packages', folder), to, { recursive: true });
  }
  return nm;
}

function runBin(nm, name, args, input) {
  const pkg = JSON.parse(fs.readFileSync(path.join(nm, name, 'package.json'), 'utf8'));
  return spawnSync(process.execPath, [path.join(nm, name, pkg.bin[name]), ...args], { input, encoding: 'utf8', cwd: path.dirname(nm) });
}

const ARGS = ['deck.md', 'out dir/deck.pdf', '--theme', 'indaco', '--', '-x'];

test('feybon runs the engine bin its manifest names, passing arguments, stdin, stdout, stderr and the exit code', (t) => {
  const r = runBin(room(t), 'feybon', ARGS, 'from stdin');
  assert.equal(r.status, 7, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { argv: ARGS, input: 'from stdin' });
  assert.equal(r.stderr, 'engine stderr\n');
});

test('faybon says "did you mean feybon?" on stderr, then forwards the same way', (t) => {
  const r = runBin(room(t), 'faybon', ARGS, 'typed');
  assert.equal(r.status, 7, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { argv: ARGS, input: 'typed' });
  assert.match(r.stderr, /^faybon: did you mean feybon\?.*\nengine stderr\n$/);
});

test('each alias ships only its bin and README, and its README links absolute', () => {
  for (const folder of ['feybon-alias', 'faybon-alias']) {
    const dir = path.join(ROOT, 'packages', folder);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    assert.deepEqual(pkg.files, ['bin/', 'README.md'], folder);
    assert.equal(Object.keys(pkg.dependencies).length, 1, `${folder} depends on exactly the package it forwards to`);
    const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
    assert.match(readme, /@laticent\/feybon/, `${folder}/README.md points to @laticent/feybon`);
    const relative = [...readme.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).filter((u) => !/^https?:\/\//.test(u));
    assert.deepEqual(relative, [], `${folder}/README.md: a relative link breaks on npmjs.com`);
  }
});

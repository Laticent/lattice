// Hidden acceptance test for evals/scratch: the agent never sees it. Run from the project root:
//   node --test <this file>   with TEXTSTATS_ROOT=<project root>
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const ROOT = process.env.TEXTSTATS_ROOT;
const { count } = await import(pathToFileURL(path.join(ROOT, 'src', 'stats.js')).href);

test('chars counts non-whitespace characters', () => {
  assert.equal(count('a b\nc\n').chars, 3);
  assert.equal(count('').chars, 0);
  assert.equal(count('   \n\t').chars, 0);
});

test('chars counts what a reader sees', () => {
  assert.equal(count('héllo').chars, 5);
  assert.equal(count('héllo').chars, 5);
  assert.equal(count('\u{1F44D}').chars, 1);
  assert.equal(count('\u{1F44D}\u{1F3FD} ok').chars, 3);
});

test('lines and words still work', () => {
  const r = count('a b\nc\n');
  assert.equal(r.lines, 2);
  assert.equal(r.words, 3);
});

test('the command line prints lines words chars, and fails on a missing file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'textstats-'));
  const file = path.join(dir, 'in.txt');
  fs.writeFileSync(file, 'a b\nc \u{1F44D}\n');
  const bin = path.join(ROOT, 'bin', 'textstats.js');
  const ok = spawnSync(process.execPath, [bin, file], { encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(ok.stdout.trim(), '2 4 4');
  const missing = spawnSync(process.execPath, [bin, path.join(dir, 'nope.txt')], { encoding: 'utf8' });
  assert.equal(missing.status, 1);
  assert.notEqual(missing.stderr.trim(), '');
  fs.rmSync(dir, { recursive: true, force: true });
});

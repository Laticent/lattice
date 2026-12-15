/**
 * Unit: a CLI module runs as a script from any install path (lib/cli/run-as-script.mjs). The check it replaced compared
 * `import.meta.url` with `file://${process.argv[1]}`, which is false for a path with a space (the URL says `%20`) or on
 * Windows (`C:\`), so `lattice facts` and `lattice css` printed nothing and exited 0 there (the #4141 checker).
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const DECK = path.join(ROOT, 'test/fixtures/facts/decks/plain.md');

describe('runAsScript', () => {
  it('`lattice facts` prints its facts when run through a path with a space in it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'run as script '));
    try {
      const spaced = path.join(dir, 'lat tice');
      fs.symlinkSync(ROOT, spaced, 'dir');
      const r = spawnSync(process.execPath, [path.join(spaced, 'lib/cli/facts.mjs'), DECK], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /^catalog \d+ · [0-9a-f]{12}/);
      // Failing arm: the old test is false for this very path, so main() never ran and nothing printed.
      const url = `file://${path.join(fs.realpathSync(ROOT), 'lib/cli/facts.mjs')}`;
      assert.notEqual(url, `file://${path.join(spaced, 'lib/cli/facts.mjs')}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('an import is not a run', async () => {
    const { runAsScript } = await import('../../../lib/cli/run-as-script.mjs');
    assert.equal(runAsScript(new URL('../../../lib/cli/facts.mjs', import.meta.url).href), false);
  });
});

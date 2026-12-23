/**
 * Unit: Lente's two package entries, as built (followups.d/4119, retired by the split).
 *
 * `applyOps` ships in its own entry, `@laticent/lente/apply`, so the Studio's startup JavaScript never carries the
 * planner. That split is only safe if both entries share ONE copy of the Doc's internals: `applyOps` takes a Doc only
 * when `openDoc`'s own class made it, and carries fingerprints in the WeakMaps that class reads. Two copies would refuse
 * every Doc with a TypeError. This test loads both entries through the package's `exports`, so it reads the BUILT dist/
 * (`npm run lente-lib:build`), the way the CLI and the Studio load them.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { applyOps } from '@laticent/lente/apply';
import { applyDeck } from '../../../docs/src/lib/lente-write.mjs';
import { openDeck } from '../../../lib/core/lente-host.mjs';

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../docs/src/lib/lente/dist');
// The class, as esbuild writes it (`var DocImpl = class _DocImpl`) or as written (`class DocImpl`).
const DOC_IMPL = /\bDocImpl = class\b|\bclass DocImpl\b/;
const DECK = '---\npalette: indaco\n---\n\n# One\n\n---\n\n# Two\n\n---\n\n# Three\n';

describe('Lente: the apply entry and the index share one Doc', () => {
  it('a Doc from `openDoc` (the index) passes `applyOps` from `@laticent/lente/apply`', () => {
    const doc = openDeck(DECK);
    const [a, b, c] = doc.units.map((u) => u.id);
    const fp = doc.fingerprint(0);
    const r = applyDeck(doc, [{ kind: 'slide.move', target: { slide: a }, after: { slide: c } }]);
    assert.equal(r.ok, true, r.ok ? '' : r.reason);
    assert.deepEqual(
      r.doc.units.map((u) => u.id),
      [b, c, a],
    );
    // The moved slide's fingerprint is the one the base Doc hashed: one set of unit records, read through one class.
    assert.equal(r.doc.fingerprint(2), fp);
    assert.match(r.doc.text, /# Two[\s\S]*# Three[\s\S]*# One/);
  });

  it('refuses a Doc another copy of Lente made, by name', () => {
    assert.throws(() => applyOps({ units: [] }, [{ kind: 'slide.delete', target: { number: 1 } }]), /applyOps takes a Doc that openDoc made/);
  });

  it('the Doc internals are built once, in a chunk both entries import', () => {
    // Read dist/ only once it is what the source builds today, so this passes or fails on the code (HARD RULE #32).
    const fresh = spawnSync(process.execPath, [path.join(DIST, '../../../../../tools/build-lente-lib.js'), '--check'], { encoding: 'utf8' });
    assert.equal(fresh.status, 0, `Lente's dist/ is stale: run npm run lente-lib:build\n${fresh.stderr}`);
    const files = fs.readdirSync(DIST).filter((f) => f.endsWith('.mjs'));
    const holding = (re) => files.filter((f) => re.test(fs.readFileSync(path.join(DIST, f), 'utf8')));
    assert.equal(holding(DOC_IMPL).length, 1, 'one DocImpl');
    assert.equal(holding(/\bfingerprints = (?:\/\*[^*]*\*\/ )?new WeakMap\(/).length, 1, 'one WeakMap of fingerprints');
    const [chunk] = holding(DOC_IMPL);
    assert.match(chunk, /^chunk-[A-Z0-9]+\.mjs$/);
    for (const entry of ['index.mjs', 'apply.mjs']) assert.match(fs.readFileSync(path.join(DIST, entry), 'utf8'), new RegExp(`from "\\./${chunk.replace('.', '\\.')}"`));
    // The planner is the apply entry's alone: the index the Studio loads at startup does not carry it.
    assert.deepEqual(holding(/\bfunction planOps\(/), ['apply.mjs']);
  });
});

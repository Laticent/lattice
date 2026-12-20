// `lattice facts` (lib/cli/facts.mjs): the versioned output and its fixtures
// (engineering/decisions/2026-12-12-lente-deck-facts.md §3 rule 7; slice F6's proofs, §7).

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { deckFactsRecord } from '../../../lib/cli/facts.mjs';
import { CATALOG, CATALOG_HASH, CATALOG_VERSION } from '../../../lib/core/deck-facts.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const FIX = path.join(ROOT, 'test/fixtures/facts');
const CLI = path.join(ROOT, 'lib/cli/facts.mjs');
const decks = fs.readdirSync(path.join(FIX, 'decks')).filter((f) => f.endsWith('.md'));
const versions = fs.readdirSync(FIX).filter((d) => /^\d+$/.test(d));

// A name both catalogs know: the fixture printed it, and this catalog still answers it (not retired).
const live = new Set(CATALOG.filter((r) => r.retired === undefined).map((r) => r.name));
const slideLive = new Set([...live].filter((n) => n.startsWith('slide.')).map((n) => n.slice('slide.'.length)));

/** Every answer `kept` holds that `now` must reproduce, as [where, kept, now]. */
function shared(kept, now) {
  const out = [];
  for (const part of ['deck', 'derived']) for (const [k, a] of Object.entries(kept[part])) if (live.has(k)) out.push([`${part} ${k}`, a, now[part][k]]);
  kept.slides.forEach((s, i) => {
    for (const [k, a] of Object.entries(s)) if (k !== 'n' && slideLive.has(k)) out.push([`slide ${i + 1} ${k}`, a, now.slides[i]?.[k]]);
  });
  return out;
}

describe('lattice facts: the versioned output (§3 rule 7)', () => {
  it('names its catalog and the catalog hash', () => {
    const rec = deckFactsRecord('# A\n');
    assert.equal(rec.catalog, CATALOG_VERSION);
    assert.equal(rec.catalogHash, CATALOG_HASH);
  });
  it('a fixture is kept for every version up to this one', () => {
    for (let v = 1; v <= CATALOG_VERSION; v++) {
      assert.ok(versions.includes(String(v)), `test/fixtures/facts/${v}/ is missing: run the CLI with --json on test/fixtures/facts/decks/*.md`);
      for (const d of decks) assert.ok(fs.existsSync(path.join(FIX, String(v), d.replace(/\.md$/, '.json'))), `${v}/${d}`);
    }
  });
  it('this build reproduces every answer whose name both versions know', () => {
    let n = 0;
    for (const v of versions) {
      for (const d of decks) {
        const kept = JSON.parse(fs.readFileSync(path.join(FIX, v, d.replace(/\.md$/, '.json')), 'utf8'));
        const now = deckFactsRecord(fs.readFileSync(path.join(FIX, 'decks', d), 'utf8'), { version: Number(v) });
        assert.equal(now.slides.length, kept.slides.length, `${v}/${d}: slide count`);
        for (const [where, a, b] of shared(kept, now)) {
          n++;
          assert.deepEqual(b, a, `${v}/${d} ${where}`);
        }
      }
    }
    assert.ok(n > 100, `${n} answers compared`);
  });
  it('FAILING ARM: a fact whose meaning moved under the same name is caught', () => {
    const d = decks[0];
    const kept = JSON.parse(fs.readFileSync(path.join(FIX, '1', d.replace(/\.md$/, '.json')), 'utf8'));
    const now = deckFactsRecord(fs.readFileSync(path.join(FIX, 'decks', d), 'utf8'));
    now.derived['slides.shown'] = { value: now.derived['slides.shown'].value + 1 };
    assert.ok(shared(kept, now).some(([, a, b]) => JSON.stringify(a) !== JSON.stringify(b)));
  });
  it('the command prints the same record, and refuses a catalog it lacks', () => {
    const file = path.join(FIX, 'decks', decks[0]);
    const out = JSON.parse(execFileSync(process.execPath, [CLI, file, '--json'], { encoding: 'utf8' }));
    assert.deepEqual(out, JSON.parse(JSON.stringify(deckFactsRecord(fs.readFileSync(file, 'utf8')))));
    const r = spawnSync(process.execPath, [CLI, file, '--version', String(CATALOG_VERSION + 1)], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /made for a newer Lattice/);
  });
  it('counts the pages the engine renders when the file opens with a byte-order mark (#4071, P3)', () => {
    // Node's utf8 read keeps the mark; the engine drops one and reads `split: rule`, so the two headings are one page.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'facts-bom-'));
    try {
      const file = path.join(dir, 'bom-rule.md');
      fs.writeFileSync(file, '\uFEFF---\nsplit: rule\n---\n\n# Alpha\n\na\n\n# Bravo\n\nb\n');
      const out = JSON.parse(execFileSync(process.execPath, [CLI, file, '--json'], { encoding: 'utf8' }));
      assert.deepEqual(out.derived['pages.written'], { value: 1 });
      assert.deepEqual(out.derived['pages.shown'], { value: 1 });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Every core journey has a test in the merge queue's `studio-journeys` job (ci.yml), which selects them by tag.
// The journeys come from the one list (docs/e2e-live/journeys.ts), so a journey added there with no test tagged
// `@journey-<id>` fails here, not silently in the queue. Studio-watch plan, 2026-12-14.

const ROOT = path.resolve(__dirname, '..', '..', '..');
const E2E = path.join(ROOT, 'docs', 'e2e');

function journeyIds() {
  const src = fs.readFileSync(path.join(ROOT, 'docs', 'e2e-live', 'journeys.ts'), 'utf8');
  return [...src.matchAll(/\{\s*id:\s*(\d+),/g)].map((m) => Number(m[1]));
}

function specTexts(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...specTexts(p));
    else if (e.name.endsWith('.spec.ts')) out.push(fs.readFileSync(p, 'utf8'));
  }
  return out;
}

test('every core journey has at least one e2e test tagged @journey-<id>', () => {
  const ids = journeyIds();
  assert.equal(ids.length, 13, 'the journey list holds the 13 core journeys');
  const tagged = new Set(specTexts(E2E).flatMap((t) => [...t.matchAll(/@journey-(\d+)\b/g)].map((m) => Number(m[1]))));
  const missing = ids.filter((id) => !tagged.has(id));
  assert.deepEqual(missing, [], `journeys with no tagged test: ${missing.join(', ')}`);
  const unknown = [...tagged].filter((id) => !ids.includes(id));
  assert.deepEqual(unknown, [], `tags that name no journey: ${unknown.join(', ')}`);
});

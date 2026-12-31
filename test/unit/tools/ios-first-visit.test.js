/**
 * Unit: the iOS Simulator suite's first visit (#4726). Every probe shares one Safari session, so the runner empties the site's
 * storage before the probe that needs a new visitor. It once emptied localStorage only, and the Studio brought an earlier
 * probe's deck back from IndexedDB.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..', '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, 'docs', ...p), 'utf8');

/** `WIPE_STORAGE` as a page runs it: its source text alone, against a page whose databases are `names`; `held` never closes. */
async function wipe(names, held) {
  const { WIPE_STORAGE } = await import(path.join(ROOT, 'docs', 'scripts', 'ios-safari', 'wipe-storage.mjs'));
  const left = new Set(names);
  const cleared = [];
  const files = { entries: () => Object.entries({ 'deck.bin': {} })[Symbol.iterator](), removeEntry: async (name) => cleared.push(name) };
  const store = (name) => ({ clear: () => cleared.push(name) });
  const page = {
    localStorage: store('localStorage'),
    sessionStorage: store('sessionStorage'),
    navigator: { storage: { getDirectory: async () => files } },
    setTimeout,
    clearTimeout,
    indexedDB: {
      databases: async () => [...left].map((name) => ({ name })),
      deleteDatabase: (name) => {
        const req = {};
        if (name !== held) {
          queueMicrotask(() => {
            left.delete(name);
            req.onsuccess();
          });
        }
        return req;
      },
    },
  };
  const run = vm.runInNewContext(WIPE_STORAGE, page);
  return { done: run(held ? 1 : undefined), left, cleared };
}

test('a first visit has no database, no web storage and no private file left', async () => {
  const { done, left, cleared } = await wipe(['feybon-vault', 'feybon-filo']);
  await done;
  assert.deepEqual([...left], []);
  assert.deepEqual(cleared, ['localStorage', 'sessionStorage', 'deck.bin']);
});

test('a database another page holds open is an error that names it, never a quiet half-wipe', async () => {
  const { done } = await wipe(['feybon-vault', 'feybon-filo'], 'feybon-vault');
  await assert.rejects(done, /feybon-vault database is still open/);
});

test('the title the Compose probe waits for is the first-visit deck\'s own', () => {
  const wanted = /const FIRST_DECK = '([^']+)'/.exec(read('scripts', 'ios-safari', 'compose-probe.js'))[1];
  assert.ok(read('src', 'components', 'studio', 'decks.ts').includes(`\\n\\n# ${wanted}\\n`), wanted);
});

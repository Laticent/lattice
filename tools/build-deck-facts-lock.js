#!/usr/bin/env node
/**
 * build-deck-facts-lock — the deck facts lockfile: every fact name, locked for good.
 *
 * WHY: a deck-facts name never changes meaning (engineering/decisions/2026-12-12-lente-deck-facts.md §3 rule 1, §3.3).
 * lib/core/deck-facts.lock.json lists every name in lib/core/deck-facts.mjs `CATALOG` with its tier, type and `since`.
 * This step refuses a catalog that dropped a locked name, or changed one's tier or type, unless the row is retired
 * (`retired`, `use`); a retirement keeps the lock's row and records it. A plain build adds a new name to the lock;
 * `--check` (build:check, pre-push and CI) fails on one the lock lacks, so a new name lands with its lock row. A new
 * name's `since` must be the current `CATALOG_VERSION`, and the version never goes down.
 *
 * Usage: node tools/build-deck-facts-lock.js [--check]
 */
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const LOCK = path.join(ROOT, 'lib/core/deck-facts.lock.json');

/**
 * What the catalog did to the names the lockfile holds. A name keeps its meaning and its `since` forever; a name is
 * retired only in a new catalog version, at that version, and points at a name the catalog has (the #4141 checker: a
 * changed `since`, a retirement at an old version, and a `use` that names nothing all passed before).
 * @param {Record<string, { tier: string, type: string, since: number, retired?: number }>} prev
 * @param {Map<string, any>} rows
 * @param {{ version: number } | null} lock
 * @param {number} version the catalog's CATALOG_VERSION
 */
function lockedNameErrors(prev, rows, lock, version) {
  const errors = [];
  for (const [name, was] of Object.entries(prev)) {
    const row = rows.get(name);
    if (!row) errors.push(`"${name}" is locked and the catalog no longer has it: keep the row and retire it (retired, use) instead of removing it`);
    else errors.push(...rowErrors(name, row, was, lock, version, rows));
  }
  return errors;
}

/** One locked row's breaks of the rules above. */
function rowErrors(name, row, was, lock, version, rows) {
  const errors = [];
  if (row.since !== was.since) errors.push(`"${name}" changed its since from ${was.since} to ${row.since}: a name keeps the version it arrived in`);
  if (row.retired === undefined) {
    if (row.tier !== was.tier || row.type !== was.type) errors.push(`"${name}" changed from ${was.tier}/${was.type} to ${row.tier}/${row.type}: a change of meaning is a new name, and this row is retired`);
    return errors;
  }
  if (was.retired === undefined && (row.retired !== version || !lock || version <= lock.version)) errors.push(`"${name}" is retired at ${row.retired}: retire a name in a new CATALOG_VERSION, at that version (${lock ? lock.version + 1 : 1} or later)`);
  if (!row.use || !rows.has(row.use)) errors.push(`"${name}" is retired with use "${row.use ?? ''}", which names no row of the catalog`);
  return errors;
}

/** One name's lock entry: a retired name keeps the meaning it was locked with, and every name keeps its first `since`. */
function lockEntry(row, was) {
  const kept = was && row.retired !== undefined;
  const entry = { tier: kept ? was.tier : row.tier, type: kept ? was.type : row.type, since: was ? was.since : row.since };
  return row.retired === undefined ? entry : { ...entry, retired: row.retired, use: row.use ?? '' };
}

/**
 * The next lock for a catalog, and every refusal. Pure, so the tests drive it with a catalog of their own.
 * @param {{ version: number, names: Record<string, { tier: string, type: string, since: number, retired?: number, use?: string }> } | null} lock
 * @param {{ CATALOG: readonly any[], CATALOG_VERSION: number }} cat
 */
function nextLock(lock, cat) {
  const prev = lock?.names ?? {};
  const errors = lockedNameErrors(prev, new Map(cat.CATALOG.map((r) => [r.name, r])), lock, cat.CATALOG_VERSION);
  if (lock && cat.CATALOG_VERSION < lock.version) errors.unshift(`CATALOG_VERSION went down, from ${lock.version} to ${cat.CATALOG_VERSION}: a catalog version never goes down`);
  const added = [];
  const names = {};
  for (const row of cat.CATALOG) {
    const was = prev[row.name];
    if (!was) {
      if (row.since !== cat.CATALOG_VERSION) errors.push(`"${row.name}" is new, so its since must be the current CATALOG_VERSION (${cat.CATALOG_VERSION}), not ${row.since}`);
      added.push(row.name);
    }
    names[row.name] = lockEntry(row, was);
  }
  return { lock: { version: cat.CATALOG_VERSION, names }, errors, added };
}

async function main() {
  const check = process.argv.includes('--check');
  const cat = await import(pathToFileURL(path.join(ROOT, 'lib/core/deck-facts.mjs')).href);
  const lock = fs.existsSync(LOCK) ? JSON.parse(fs.readFileSync(LOCK, 'utf8')) : null;
  const r = nextLock(lock, cat);
  if (check && r.added.length) r.errors.push(`the catalog has ${r.added.map((n) => `"${n}"`).join(', ')} and the lockfile lacks it: run npm run build and commit lib/core/deck-facts.lock.json`);
  const text = `${JSON.stringify(r.lock, null, 2)}\n`;
  if (check && !r.errors.length && (!lock || fs.readFileSync(LOCK, 'utf8') !== text)) r.errors.push('lib/core/deck-facts.lock.json is stale: run npm run build');
  if (r.errors.length) {
    for (const e of r.errors) console.error(`deck-facts lock: ${e}`);
    process.exit(1);
  }
  if (!check) fs.writeFileSync(LOCK, text);
  console.log(`deck-facts lock: ${Object.keys(r.lock.names).length} names, catalog ${cat.CATALOG_VERSION}${check ? ' (checked)' : ''}`);
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { nextLock };

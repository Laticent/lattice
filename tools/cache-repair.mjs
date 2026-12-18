#!/usr/bin/env node
/**
 * Delete every Actions cache entry in a misfit key family, so the warmer can save a fresh set
 * (.github/workflows/apt-cache-warm.yml, the `repair` job; owner, 2026-11-29, #3656 slice A12).
 *
 * WHY EVERY ENTRY OF THE FAMILY. actions/cache never saves over an exact hit, so an entry that restores as a hit
 * and still has to repair from Ubuntu's mirror repairs on every run until the runner image moves. Deleting only
 * that entry is not enough: the restore key then falls back to the older entry that seeded it, and the next save
 * copies the misfit again. So every key that starts with `<base>-` goes, and the warmer's next run misses and
 * downloads a set that fits.
 *
 * A FRESH MISFIT IS NOT REPAIRED (found on #3659's own runs, 2026-11-29). When a family's newest entry is younger than
 * FRESH_MS, a set saved from scratch already fails to fit, so the misfit comes from how the set is built, not from a stale
 * entry, and deleting it only starts a delete, re-save, misfit loop on every scheduled run. Such a family is left alone
 * and reported as `structural`, and the CLI exits 1: the run goes red, as it did before self-repair, naming the cause.
 *
 * SCOPE GUARD. A base must be an apt or Playwright family the warmer owns (`apt-` or `playwright-`, then at least
 * one more character), and a key is deleted only when it starts with exactly `<base>-`. CodeQL, node and every other
 * family are out of reach by construction.
 *
 * CODEQL'S TRAP CACHE (`--prune-codeql`, #3656 slice A11, the owner's "caps CodeQL's cache"). CodeQL's default setup
 * saves a TRAP cache entry on every push to main and never prunes it: 11 entries, 3.97 GB of the 10 GB limit. It restores
 * by the prefix `codeql-trap-1-<cli version>-<language>-`, which picks the newest entry under that prefix, so every older
 * one is dead weight. This mode keeps the newest entry per language on main and deletes the rest (an older CLI version's
 * entries are unreadable to the CLI that replaced it). A key
 * must parse as `codeql-trap-1-<version>-<language>-<40-hex commit>` (TRAP_KEY); one that does not is kept, never
 * deleted on a guess. Entries on any other ref are left alone. `--dry-run` names what it would delete.
 *
 * Usage: node tools/cache-repair.mjs <base>... [--fresh-ok]    (GH_TOKEN or GITHUB_TOKEN, GITHUB_REPOSITORY)
 *        (--fresh-ok skips the fresh-misfit guard; only the warmer's self-test passes it, on its own throwaway family)
 *        node tools/cache-repair.mjs --prune-codeql [--dry-run]
 *   exit 0 every listed entry deleted (or none found) · 1 a delete failed · 2 bad input · 3 the list could not be read
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

// 24 hours: longer than the warmer's real gap between runs (scheduled every 30 minutes, but runs observed 5 to 9 hours
// apart on 2026-11-29), so the run after a fresh save sees it as fresh; and well under a runner-image cycle (about a week),
// so a misfit seeded from an older image's entry is still repaired, a day later. It BOUNDS a structural misfit, it does not
// end it: once main's entry passes 24 hours, the next run deletes it and a fresh save misfits again, so such a family is
// deleted about once a day (and red the rest of the time) until its cause is fixed.
export const FRESH_MS = 24 * 60 * 60 * 1000;
export const OWNED_BASE = /^(apt|playwright)-[A-Za-z0-9._-]+$/;

export const TRAP_KEY = /^codeql-trap-1-(\d+(?:\.\d+)+)-([a-z][a-z0-9+#-]*?)-([0-9a-f]{40})$/;

/**
 * Split main's CodeQL TRAP entries into the newest of each language, which stay, and the older ones,
 * which go. A key that does not parse, and any entry off main, stays. Pure.
 */
export function trapPrune(entries) {
  const keep = [];
  const drop = [];
  const unparsed = [];
  const groups = new Map();
  for (const e of entries) {
    if (typeof e.key !== 'string' || !e.key.startsWith('codeql-trap-1-')) continue;
    if (e.ref !== 'refs/heads/main') { keep.push(e); continue; }
    const m = TRAP_KEY.exec(e.key);
    if (!m) { unparsed.push(e); continue; }
    const g = m[2];
    groups.set(g, [...(groups.get(g) || []), e]);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || b.id - a.id);
    keep.push(list[0]);
    drop.push(...list.slice(1));
  }
  return { keep: [...keep, ...unparsed], drop, unparsed };
}

/** Prune main's CodeQL TRAP cache (see the header). Returns { deleted, failed, plan }. */
export async function pruneCodeql(api, { dryRun = false, log = () => {} } = {}) {
  const entries = [];
  try {
    for (let page = 1; page <= 10; page++) {
      const body = await api('GET', `actions/caches?key=codeql-trap-1-&ref=${encodeURIComponent('refs/heads/main')}&per_page=100&page=${page}`);
      entries.push(...(body.actions_caches || []));
      if ((body.actions_caches || []).length < 100) break;
      if (page === 10) throw new Error('more than 1000 CodeQL TRAP entries');
    }
  } catch (err) {
    throw Object.assign(new Error(`could not list codeql-trap-1-: ${err.message}`), { code: 3 });
  }
  const plan = trapPrune(entries);
  for (const e of plan.keep) log(`  keep   ${e.key} (${e.ref}, ${e.created_at})${plan.unparsed.includes(e) ? ' [does not parse: kept]' : ''}`);
  const deleted = [];
  const failed = [];
  for (const e of plan.drop) {
    if (dryRun) { log(`  would delete ${e.key} (${e.created_at})`); continue; }
    try {
      await api('DELETE', `actions/caches/${e.id}`);
      deleted.push(e.key);
      log(`  deleted ${e.key} (${e.created_at})`);
    } catch (err) {
      failed.push(e.key);
      log(`  FAILED to delete ${e.key}: ${err.message}`);
    }
  }
  return { deleted, failed, plan };
}

/** The keys of `entries` that belong to `base`'s family: exactly `<base>-…`. Pure. */
export function familyOf(base, entries) {
  const prefix = `${base}-`;
  return entries.filter((e) => typeof e.key === 'string' && e.key.startsWith(prefix));
}

/**
 * Delete every entry of each base's family. `api(method, path)` calls the REST API under /repos/<repo>/ and
 * resolves to the parsed body; it throws on a non-2xx answer. Returns { deleted, failed, errors }.
 */
export async function repair(bases, api, log = () => {}, now = Date.now(), { freshOk = false, dryRun = false } = {}) {
  const deleted = [];
  const failed = [];
  const structural = [];
  // Phase 1, nothing deleted yet: validate every base and list every family, so a bad base or a list that fails
  // stops the run before any family loses its entries.
  for (const base of bases) {
    if (!OWNED_BASE.test(base)) throw Object.assign(new Error(`refusing to touch "${base}": not an apt- or playwright- family`), { code: 2 });
  }
  const families = [];
  for (const base of bases) {
    let entries = [];
    try {
      for (let page = 1; page <= 10; page++) {
        const body = await api('GET', `actions/caches?key=${encodeURIComponent(`${base}-`)}&per_page=100&page=${page}`);
        entries.push(...(body.actions_caches || []));
        if ((body.actions_caches || []).length < 100) break;
        if (page === 10) throw new Error(`more than 1000 entries under ${base}-`);
      }
    } catch (err) {
      throw Object.assign(new Error(`could not list ${base}-: ${err.message}`), { code: 3 });
    }
    families.push({ base, entries: familyOf(base, entries) });
  }
  // Phase 2: delete, family by family.
  for (const { base, entries } of families) {
    log(`${base}-: ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`);
    // Freshness is judged from main's entries only: a pull request's own fresh copy says nothing about main's set.
    const newest = entries
      .filter((e) => e.ref === 'refs/heads/main')
      .map((e) => Date.parse(e.created_at))
      .filter(Number.isFinite)
      .sort((x, y) => y - x)[0];
    if (!freshOk && newest !== undefined && now - newest < FRESH_MS) {
      structural.push(base);
      log(`  NOT deleting: main's newest entry was saved ${Math.round((now - newest) / 60000)} min ago and already does not fit, so a fresh save misfits too`);
      continue;
    }
    for (const e of entries) {
      if (dryRun) { log(`  would delete ${e.key} (${e.ref})`); continue; }
      try {
        await api('DELETE', `actions/caches/${e.id}`);
        deleted.push(e.key);
        log(`  deleted ${e.key} (${e.ref})`);
      } catch (err) {
        failed.push(e.key);
        log(`  FAILED to delete ${e.key}: ${err.message}`);
      }
    }
  }
  return { deleted, failed, structural };
}

function restApi(repo, token) {
  return async (method, path) => {
    const r = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'lattice-cache-repair' },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`${method} ${path}: ${r.status}`);
    return r.status === 204 ? {} : r.json();
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const prune = args.includes('--prune-codeql');
  const dryRun = args.includes('--dry-run');
  // The warmer's self-test only: it saves its throwaway entries seconds before repairing them.
  const freshOk = args.includes('--fresh-ok');
  const bases = [...new Set(args.filter((a) => !a.startsWith('--')).map((b) => b.trim()).filter(Boolean))];
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if ((prune ? bases.length : !bases.length) || !token || !repo) {
    console.error('usage: GH_TOKEN=… GITHUB_REPOSITORY=owner/repo node tools/cache-repair.mjs <base>... | --prune-codeql [--dry-run]');
    process.exit(2);
  }
  let count = 0;
  try {
    const log = (l) => console.log(l);
    const { deleted, failed, structural = [] } = prune
      ? await pruneCodeql(restApi(repo, token), { dryRun, log })
      : await repair(bases, restApi(repo, token), log, Date.now(), { freshOk, dryRun });
    count = deleted.length;
    console.log(`deleted ${deleted.length}, failed ${failed.length}`);
    if (structural.length) {
      console.error(`::error::a freshly saved set already misfits under ${structural.map((b) => `${b}-`).join(', ')}: the set is built wrong, so deleting it cannot help (engineering/gotchas/ci.md; the set-building fix was #3671, dpkg -i --auto-deconfigure in apt-cached.sh)`);
      process.exitCode = 1;
    }
    if (failed.length) {
      console.error(`::error::could not delete ${failed.length} cache entr${failed.length === 1 ? 'y' : 'ies'}: ${failed.join(', ')}`);
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(`::error::${err.message}`);
    process.exitCode = err.code || 3;
  } finally {
    // Written on every path, so the warmer dispatches a fresh run after any real delete, even one followed by a failure.
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `deleted=${count}\n`);
  }
}

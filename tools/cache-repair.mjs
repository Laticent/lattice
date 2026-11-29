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
 * SCOPE GUARD. A base must be an apt or Playwright family the warmer owns (`apt-` or `playwright-`, then at least
 * one more character), and a key is deleted only when it starts with exactly `<base>-`. CodeQL, node and every other
 * family are out of reach by construction.
 *
 * Usage: node tools/cache-repair.mjs <base>...    (GH_TOKEN or GITHUB_TOKEN, GITHUB_REPOSITORY)
 *   exit 0 every listed entry deleted (or none found) · 1 a delete failed · 2 bad input · 3 the list could not be read
 */
import { pathToFileURL } from 'node:url';

export const OWNED_BASE = /^(apt|playwright)-[A-Za-z0-9._-]+$/;

/** The keys of `entries` that belong to `base`'s family: exactly `<base>-…`. Pure. */
export function familyOf(base, entries) {
  const prefix = `${base}-`;
  return entries.filter((e) => typeof e.key === 'string' && e.key.startsWith(prefix));
}

/**
 * Delete every entry of each base's family. `api(method, path)` calls the REST API under /repos/<repo>/ and
 * resolves to the parsed body; it throws on a non-2xx answer. Returns { deleted, failed, errors }.
 */
export async function repair(bases, api, log = () => {}) {
  const deleted = [];
  const failed = [];
  for (const base of bases) {
    if (!OWNED_BASE.test(base)) throw Object.assign(new Error(`refusing to touch "${base}": not an apt- or playwright- family`), { code: 2 });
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
    entries = familyOf(base, entries);
    log(`${base}-: ${entries.length} entr${entries.length === 1 ? 'y' : 'ies'}`);
    for (const e of entries) {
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
  return { deleted, failed };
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
  const bases = [...new Set(process.argv.slice(2).map((b) => b.trim()).filter(Boolean))];
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!bases.length || !token || !repo) {
    console.error('usage: GH_TOKEN=… GITHUB_REPOSITORY=owner/repo node tools/cache-repair.mjs <base>...');
    process.exit(2);
  }
  try {
    const { deleted, failed } = await repair(bases, restApi(repo, token), (l) => console.log(l));
    console.log(`deleted ${deleted.length}, failed ${failed.length}`);
    if (failed.length) {
      console.error(`::error::could not delete ${failed.length} cache entr${failed.length === 1 ? 'y' : 'ies'}: ${failed.join(', ')}`);
      process.exit(1);
    }
  } catch (err) {
    console.error(`::error::${err.message}`);
    process.exit(err.code || 3);
  }
}

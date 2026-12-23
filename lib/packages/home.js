/**
 * The CLI's package store: `~/.lattice/packages/<type>/<name>/`
 * (engineering/decisions/2026-09-23-portable-packages.md §6, owner decision §9 Q3).
 *
 * User-global on purpose: install once, use in every deck. Two overrides, so CI and tests
 * never touch a real home directory:
 *
 *   LATTICE_HOME=<dir>     the store is <dir>/packages
 *   --packages <dir>       for one run, the store IS <dir>
 *
 * Every folder here is a package exactly as the repo and the Studio's zip hold it, so a
 * Studio export unzipped into it works, and `lattice packages export` zips one back out.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { TYPES } = require('./kinds.js');
const { readPackage } = require('./read.js');
const { LEGACY_TYPES, upgradeManifestText, upgradePackageFiles } = require('./legacy.js');

/** The store root: `--packages` wins, then `$LATTICE_HOME/packages`, then `~/.lattice/packages`. */
function packagesRoot({ flag, env = process.env } = {}) {
  if (flag) return path.resolve(flag);
  const home = env.LATTICE_HOME ? path.resolve(env.LATTICE_HOME) : path.join(os.homedir(), '.lattice');
  return path.join(home, 'packages');
}

/** The stores whose old-and-new folder clash was already reported, so it is said once per run, not per read. */
const reportedClash = new Set();
/** The old folders that could not be moved (a read-only store), reported once a run; they are read where they are. */
const reportedStuck = new Set();

/**
 * The store as it was saved before the vocabulary rename, converted once (engineering/decisions/
 * 2026-12-16-vocabulary-rename.md §6.3): a colors package was type `theme`, kept under `<root>/theme/`, and is type
 * `palette` now. The first read of a store moves `theme/` to `palette/` and rewrites each moved manifest's `"type"`
 * (lib/packages/legacy.js `upgradeManifestText`); every later read finds nothing to do. When the store already has a
 * `palette/` folder as well, nothing is overwritten: `palette/` is kept, `theme/` is left where it is, and the clash is
 * reported (once a run) with the folder to merge by hand. Every reader and writer below calls this first.
 * A store Lattice cannot write (read-only, say) is not an error for a reader: the move is reported once, the old folder
 * is read where it is (`typeDir`), and every manifest is converted as it is read (`readStored`), wherever it sits.
 * @param {string} root
 * @returns {{ moved: string[], clash: string[], stuck: string[] }} the old folders moved, the ones left because the new
 *   one exists, and the ones that could not be moved
 */
function migrateStore(root) {
  const out = { moved: [], clash: [], stuck: [] };
  for (const [from, to] of Object.entries(LEGACY_TYPES)) {
    const old = path.join(root, from);
    const now = path.join(root, to);
    if (!fs.existsSync(old)) continue;
    if (fs.existsSync(now)) {
      out.clash.push(from);
      if (!reportedClash.has(old)) {
        reportedClash.add(old);
        console.error(`lattice packages: ${old} is the store's old folder for ${to} packages, and ${now} exists too, so nothing was moved. Move each package from ${from}/ into ${to}/, then delete ${from}/.`);
      }
      continue;
    }
    try {
      fs.renameSync(old, now);
    } catch (e) {
      out.stuck.push(from);
      if (!reportedStuck.has(old)) {
        reportedStuck.add(old);
        console.error(`lattice packages: could not move ${old} to ${now} (${e.code || e.message}), so its packages are read where they are. Move the folder by hand, or run Lattice where the store can be written.`);
      }
      continue;
    }
    out.moved.push(from);
    for (const e of fs.readdirSync(now, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const manifest = path.join(now, e.name, `${e.name}.manifest.json`);
      if (!fs.existsSync(manifest)) continue;
      const text = fs.readFileSync(manifest, 'utf8');
      const next = upgradeManifestText(text);
      // A manifest left unwritten still reads as the new type: `readStored` converts it on every read.
      if (next !== text) {
        try {
          fs.writeFileSync(manifest, next);
        } catch { /* converted on read */ }
      }
    }
  }
  return out;
}

/**
 * The folder a type's packages are read from: `<root>/<type>/`, or, when only an old folder for that type exists
 * (one `migrateStore` could not move), that old folder.
 */
function typeDir(root, type) {
  const now = path.join(root, type);
  if (fs.existsSync(now)) return now;
  const old = Object.keys(LEGACY_TYPES).find((from) => LEGACY_TYPES[from] === type && fs.existsSync(path.join(root, from)));
  return old ? path.join(root, old) : now;
}

/** An installed package folder's files, an old manifest `"type"` converted (lib/packages/legacy.js), wherever it sits:
 *  a package moved into `palette/` by hand, or a store whose rewrite never ran, still reads as its new type. */
const readStored = (dir) => upgradePackageFiles(readFolder(dir));

/** A package folder's files as `name → text`. Package files are text; an asset is read as bytes. */
function readFolder(dir) {
  const files = {};
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isFile()) continue;
    const p = path.join(dir, e.name);
    files[e.name] = /\.(css|md|json|svg|js|txt)$/i.test(e.name) ? fs.readFileSync(p, 'utf8') : fs.readFileSync(p);
  }
  return files;
}

/**
 * Every installed package, read strictly (a folder someone hand-edited into a bad state is
 * reported, not skipped), sorted by type then name.
 * @returns {Array<{ type: string, name: string, dir: string, ok: boolean, errors: string[] }>}
 */
function listInstalled(root) {
  migrateStore(root);
  const out = [];
  for (const type of TYPES) {
    const base = typeDir(root, type);
    if (!fs.existsSync(base)) continue;
    for (const e of fs.readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue;
      const dir = path.join(base, e.name);
      const r = readPackage(readStored(dir), { type, folder: e.name, strict: true });
      out.push({ type, name: r.ok ? r.pkg.name : e.name, dir, ok: r.ok, errors: r.errors, pkg: r.pkg });
    }
  }
  return out;
}

/** One installed package that reads cleanly, or null. */
function findInstalled(root, type, name) {
  migrateStore(root);
  const dir = path.join(typeDir(root, type), name);
  if (!fs.existsSync(path.join(dir, `${name}.manifest.json`))) return null;
  const r = readPackage(readStored(dir), { type, folder: name, strict: true });
  return r.ok ? { dir, pkg: r.pkg } : null;
}

/**
 * `listInstalled` over several stores searched in order: a package in an earlier store hides one of the same type and
 * name in a later one. The CLI searches a `.lattice` input's own packages before the user's store this way
 * (lib/export/lattice-input.js), so the file's copy is used for that render and nothing is linked or copied.
 * Each entry carries the `root` it came from.
 * @param {string[]} roots
 */
function listInstalledIn(roots) {
  const seen = new Set();
  const out = [];
  for (const root of roots) {
    for (const p of listInstalled(root)) {
      const key = `${p.type}/${p.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...p, root });
    }
  }
  return out;
}

/**
 * `findInstalled` over several stores, in order: the FIRST store that holds a folder of that type and name answers,
 * as `listInstalledIn` does. A folder there that does not read cleanly is returned as `{ ok: false, errors, root }`
 * and never falls through to a later store, so a caller can refuse it with its reason: a `.lattice`'s broken palette
 * must not quietly render as the user's own palette of the same name, which is not what the deck's author used.
 */
function findInstalledIn(roots, type, name) {
  for (const root of roots) {
    migrateStore(root);
    const dir = path.join(typeDir(root, type), name);
    if (!fs.existsSync(dir)) continue;
    const found = findInstalled(root, type, name);
    if (found) return { ...found, root, ok: true };
    const r = fs.existsSync(path.join(dir, `${name}.manifest.json`)) ? readPackage(readStored(dir), { type, folder: name, strict: true }) : { errors: [`it has no ${name}.manifest.json`] };
    return { dir, root, ok: false, errors: r.errors?.length ? r.errors : ['it does not read as a package'] };
  }
  return null;
}

/**
 * Is this zip entry name one an honest archive never holds? A `..` segment, an absolute path, a
 * drive letter, a backslash, or a NUL. A `.` segment is allowed: it names the same folder, and
 * some packers write `./name` (the inversion lens on #617's first cut, which refused them). JSZip resolves `..` out of a name as it LOADS
 * (`../../x` arrives as `x`, the raw name kept in `unsafeOriginalName`) but leaves an absolute
 * name absolute, so the caller passes the RAW name and the import refuses the whole archive
 * rather than installing a cleaned-up guess at it (#617).
 * @param {string} name the entry's name as written in the archive
 * @returns {boolean}
 */
function unsafeEntryName(name) {
  const s = String(name);
  if (!s || s.includes('\\') || s.includes('\0') || s.startsWith('/') || /^[A-Za-z]:/.test(s)) return true;
  return s.split('/').some((seg) => seg === '..');
}

/** One path segment the store may create: no separator, not `.`/`..`, not empty. */
const safeSegment = (s) => typeof s === 'string' && s !== '' && s !== '.' && s !== '..' && s === path.basename(s) && !s.includes('\\') && !s.includes('\0');

/**
 * Write a package's files into the store, replacing any earlier copy. Returns the folder.
 * The ONE place the store writes, so every importer (the CLI today, the desktop app later)
 * goes through it and its path checks; none adds path logic of its own (threat model §8).
 */
function install(root, type, name, files) {
  // `type` and `name` come from a manifest the spine already validated, and each file name has
  // no directory part. All three are checked again here, because a caller that skipped the spine
  // would otherwise join `../../x` straight into a path.
  if (!TYPES.includes(type)) throw new Error(`refusing to write a package of type ${JSON.stringify(type)}`);
  if (!safeSegment(name)) throw new Error(`refusing to write a package named ${JSON.stringify(name)}`);
  migrateStore(root);
  // `typeDir`: while an old folder could not be moved, the package goes beside its siblings there. A new folder
  // made beside it would turn every package left in the old one into a clash.
  const dir = path.join(typeDir(root, type), name);
  // Write beside the target, then swap it in: a write that fails part-way leaves the
  // earlier copy in place instead of a half-written folder.
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const staging = fs.mkdtempSync(path.join(path.dirname(dir), `.${name}-`));
  try {
    for (const [file, body] of Object.entries(files)) {
      // A file name comes from a package the spine already read, so it has no directory part —
      // checked again here because this is the one place the store writes.
      if (!safeSegment(file)) throw new Error(`refusing to write ${JSON.stringify(file)}`);
      fs.writeFileSync(path.join(staging, file), body);
    }
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(staging, dir);
  } catch (e) {
    fs.rmSync(staging, { recursive: true, force: true });
    throw e;
  }
  return dir;
}

/** Remove an installed package. Returns whether there was one. */
function uninstall(root, type, name) {
  // A recursive delete: the same checks as `install`, so `../..` can never name a folder above the store.
  if (!TYPES.includes(type) || !safeSegment(name)) throw new Error(`refusing to remove ${JSON.stringify(`${type}/${name}`)}`);
  migrateStore(root);
  // `typeDir`: a package in an old folder that could not be moved is still the installed one, so it is the one removed.
  const dir = path.join(typeDir(root, type), name);
  if (!fs.existsSync(dir)) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

module.exports = { packagesRoot, migrateStore, readFolder, listInstalled, findInstalled, listInstalledIn, findInstalledIn, install, uninstall, unsafeEntryName };

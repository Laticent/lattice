/**
 * The CLI's home folder: `$FEYBON_HOME`, else `~/.feybon`. It holds the package store (`packages/`, home.js), the
 * owner's code-package approvals (`trust.json`, trust.js) and the npm plugin cache (`npm-plugins/`,
 * npm-plugin-loader.js). All three resolve it here.
 *
 * THE ONE-TIME MOVE (#4223, S7 of the rename). Before the product took its name, the home was the hidden folder named
 * after the former name. The approvals and the packages installed from a local folder are the owner's saved data, and
 * neither can be fetched again, so the first resolve in a run, with `FEYBON_HOME` unset, moves that folder to
 * `~/.feybon`:
 *   - only the old folder: rename it to `~/.feybon`, and say so once;
 *   - both folders: keep `~/.feybon`, leave the old one untouched, and say so once, naming both;
 *   - the rename fails: throw, rather than start an empty home beside the saved one. If another run moved it first
 *     (the old folder is gone and `~/.feybon` is there), that is a move, not a failure;
 *   - an old path that is not a folder (a stray file, a dangling link) is not a home: it is left alone.
 * Tab completion must not move or print anything, so it reads through `readHome`, which finds the old folder in place.
 * With `FEYBON_HOME` set, nothing moves: that folder is the home. The desktop app's vault move
 * (desktop/src-tauri/src/name_move.rs) has the same shape.
 *
 * S8 deletes this move. `OLD_NAME` is the one place in lib/ that spells the former name; the rename gate allows that
 * literal only (tools/rename-feybon.map.json).
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const OLD_NAME = 'lattice';
const NEW_DIR = '.feybon';

/** The home folders whose move is settled this run, so a run moves or reports once, not on every resolve. */
const settled = new Set();

/** A folder, following links; a missing path, a file or a dangling link is not. */
function isFolder(p, fsImpl = fs) {
  try {
    return fsImpl.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Move the former home to `~/.feybon`, once. Exported for the tests, which pass a temp `homedir` and may stub `fsImpl`.
 * @param {{ homedir?: string, fsImpl?: typeof fs, warn?: (msg: string) => void }} [opts]
 * @returns {{ result: 'none' | 'moved' | 'both', old: string, now: string }}
 */
function moveFormerHome({ homedir = os.homedir(), fsImpl = fs, warn = (msg) => console.error(msg) } = {}) {
  const old = path.join(homedir, `.${OLD_NAME}`);
  const now = path.join(homedir, NEW_DIR);
  if (!isFolder(old, fsImpl)) return { result: 'none', old, now };
  if (fsImpl.existsSync(now)) {
    warn(`feybon: ${old} is the home folder from before the rename, and ${now} exists too, so nothing was moved. ` +
      `Copy what you need from ${old} into ${now}, then delete ${old}.`);
    return { result: 'both', old, now };
  }
  try {
    fsImpl.renameSync(old, now);
  } catch (err) {
    // Another run started at the same moment and moved it first: the data is in `now`, which is all that matters.
    if (!fsImpl.existsSync(old) && isFolder(now, fsImpl)) return { result: 'moved', old, now };
    throw new Error(`feybon: could not move ${old} to ${now} (${err.message}). Move it by hand, ` +
      `or set FEYBON_HOME=${old} to keep using it where it is.`);
  }
  warn(`feybon: moved ${old} to ${now}. Your approvals and installed packages came with it.`);
  return { result: 'moved', old, now };
}

/**
 * The home folder, after the one-time move.
 * @param {{ env?: NodeJS.ProcessEnv, homedir?: string }} [opts]
 * @returns {string}
 */
function homeDir({ env = process.env, homedir = os.homedir(), fsImpl = fs } = {}) {
  if (env.FEYBON_HOME) return path.resolve(env.FEYBON_HOME);
  if (!settled.has(homedir)) {
    moveFormerHome({ homedir, fsImpl }); // throws on a failed rename, so the next resolve tries again rather than run empty
    settled.add(homedir);
  }
  return path.join(homedir, NEW_DIR);
}

/**
 * The home folder for a reader that must not move or print anything (Tab completion): `~/.feybon`, or the old folder
 * where it is while no run has moved it yet.
 * @param {{ env?: NodeJS.ProcessEnv, homedir?: string, fsImpl?: typeof fs }} [opts]
 * @returns {string}
 */
function readHome({ env = process.env, homedir = os.homedir(), fsImpl = fs } = {}) {
  if (env.FEYBON_HOME) return path.resolve(env.FEYBON_HOME);
  const now = path.join(homedir, NEW_DIR);
  const old = path.join(homedir, `.${OLD_NAME}`);
  return !isFolder(now, fsImpl) && isFolder(old, fsImpl) ? old : now;
}

module.exports = { OLD_NAME, homeDir, moveFormerHome, readHome };

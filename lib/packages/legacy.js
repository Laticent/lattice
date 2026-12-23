/**
 * Old package data, read once in the new words (engineering/decisions/2026-12-16-vocabulary-rename.md §6.3).
 *
 * A colors package was type `theme` until the vocabulary rename, and is type `palette` now. Packages saved before it
 * still say `theme`: in the CLI's package store (`~/.lattice/packages/theme/`), in a zip the Studio exported, and in a
 * `.lattice` file (`packages/theme/<name>/`). The owner's rule: stored data is converted once, the first time it is read,
 * and nothing else reads the old word. So these helpers run only where saved data comes IN (the store's first read, a
 * zip import, a `.lattice` read); the spine itself (`read.js`, `kinds.js`) knows `palette` only and refuses `theme`
 * with a message that names `palette`.
 *
 * Pure and fs-free, so the Studio bundles it with the rest of the spine. The store's folder move is in home.js.
 */

const { MANIFEST_ROLE } = require('./kinds.js');

/** Each old package type, and the type it is now. */
const LEGACY_TYPES = Object.freeze({ theme: 'palette' });

/** The type `type` reads as now: the new name of an old type, else `type` unchanged. */
function upgradeType(type) {
  return typeof type === 'string' && Object.hasOwn(LEGACY_TYPES, type) ? LEGACY_TYPES[type] : type;
}

const isManifest = (file) => file === MANIFEST_ROLE || file.endsWith(`.${MANIFEST_ROLE}`);

/**
 * The manifest text with an old `"type"` rewritten to the new one, every other byte kept, or `text` itself when the
 * manifest says no old type (or is not JSON, which the spine then refuses on its own terms).
 * @param {string} text
 * @returns {string}
 */
function upgradeManifestText(text) {
  if (typeof text !== 'string') return text;
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    return text;
  }
  if (!manifest || typeof manifest !== 'object' || !Object.hasOwn(LEGACY_TYPES, manifest.type)) return text;
  const to = LEGACY_TYPES[manifest.type];
  // Only the top-level "type" member changes, found by its place in the text, never a nested one that happens to say
  // the same; a parse of the result must say the new type, or the old text stands for the spine to refuse (a manifest
  // with two top-level "type" keys, say).
  const at = topLevelValueSpan(text, 'type');
  if (!at) return text;
  const out = `${text.slice(0, at[0])}${JSON.stringify(to)}${text.slice(at[1])}`;
  try {
    return JSON.parse(out).type === to ? out : text;
  } catch {
    return text;
  }
}

/**
 * Where the LAST top-level member `key` of a JSON object's text has its string value, as `[start, end]` (the quotes
 * included), or null when it has none or the value is not a string. The last, as `JSON.parse` keeps the last of a
 * repeated key. `text` must already parse: this walks strings and depth only.
 * @param {string} text
 * @param {string} key
 * @returns {[number, number] | null}
 */
function topLevelValueSpan(text, key) {
  let depth = 0;
  let found = null;
  let expectKey = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      const start = i;
      i = j;
      if (depth !== 1 || !expectKey) continue;
      expectKey = false;
      if (JSON.parse(text.slice(start, j + 1)) !== key) continue;
      // Past the colon and any blanks to the value.
      let k = j + 1;
      while (k < text.length && ' \t\n\r:'.includes(text[k])) k++;
      if (text[k] !== '"') { found = null; continue; }
      let e = k + 1;
      while (e < text.length && text[e] !== '"') e += text[e] === '\\' ? 2 : 1;
      found = [k, e + 1];
      i = e;
    } else if (c === '{' || c === '[') {
      depth++;
      if (c === '{' && depth === 1) expectKey = true;
    } else if (c === '}' || c === ']') depth--;
    else if (c === ',' && depth === 1) expectKey = true;
  }
  return found;
}

/**
 * A package's files with an old manifest type rewritten (`upgradeManifestText`). The same object when nothing changed.
 * @param {Record<string, string|Uint8Array>} files
 * @returns {Record<string, string|Uint8Array>}
 */
function upgradePackageFiles(files) {
  let out = files;
  for (const [file, body] of Object.entries(files || {})) {
    if (!isManifest(file) || typeof body !== 'string') continue;
    const next = upgradeManifestText(body);
    if (next !== body) out = { ...out, [file]: next };
  }
  return out;
}

/**
 * A path under a `.lattice` file's `packages/` (`<type>/<name>/<file>`) with an old type folder renamed, and the
 * manifest text upgraded when the path is a manifest. Anything else is returned unchanged.
 * @param {string} p
 * @param {string} text
 * @returns {[string, string]}
 */
function upgradePackagePath(p, text) {
  const segs = String(p).split('/');
  if (segs.length !== 3 || !Object.hasOwn(LEGACY_TYPES, segs[0])) return [p, text];
  const moved = [LEGACY_TYPES[segs[0]], segs[1], segs[2]].join('/');
  return [moved, isManifest(segs[2]) ? upgradeManifestText(text) : text];
}

module.exports = { LEGACY_TYPES, upgradeType, upgradeManifestText, upgradePackageFiles, upgradePackagePath };

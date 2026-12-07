/**
 * The plugin contract version a plugin is written for, and whether this Lattice can run it (spec/LPM-1.0.md §4.1, §13).
 *
 * A manifest's `api` is `1` (the contract, any minor) or `"1.N"` (the oldest minor whose constructs the plugin uses).
 * Lattice implements `API_MAJOR`.`API_MINOR`. A plugin of another major, or of a newer minor, is refused with words
 * that say a newer Lattice is needed, so an author does not read "unknown field" for a field a later minor added.
 * Shared by the build's resolver (lib/plugins/resolve.js) and both doors (code-shape.mjs `refusePluginCode`).
 * Pure: no imports.
 */

/** The contract this Lattice implements: LPM 1.0. */
export const API_MAJOR = 1;
export const API_MINOR = 0;

/** `"1.N"`: a whole minor, no leading zero, at most four digits. */
const MINOR_RE = /^([1-9][0-9]*)\.(0|[1-9][0-9]{0,3})$/;

/**
 * Why a manifest's `api` cannot run here, or null.
 * @param {unknown} api
 * @returns {string|null}
 */
export function apiRefusal(api) {
  if (api === API_MAJOR) return null;
  // A later major, written the way this one is (`2`): a newer Lattice, not a malformed value (spec §13).
  if (Number.isInteger(api) && api > API_MAJOR) return `it is written for api ${api}, and this Lattice implements api ${API_MAJOR}.${API_MINOR}: it needs a newer Lattice`;
  const m = typeof api === 'string' ? MINOR_RE.exec(api) : null;
  if (!m) return `its api is ${JSON.stringify(api)}; a plugin names the contract as ${API_MAJOR} or "${API_MAJOR}.N"`;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  if (major === API_MAJOR && minor <= API_MINOR) return null;
  return `it is written for api ${api}, and this Lattice implements api ${API_MAJOR}.${API_MINOR}: it needs a newer Lattice`;
}

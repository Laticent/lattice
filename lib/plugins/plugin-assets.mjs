/**
 * lib/plugins/plugin-assets.mjs — the stylesheets and fonts a plugin's output needs in a DOCUMENT (the manifest's `assets`,
 * spec/LPM.md §12 0.15-draft), at their address beside the runtime: where docs/scripts/sync-playground-assets.mjs stages
 * them (each at its vendor path less `vendor/`) and where every browser surface reads them. A page hands its runtime URL and
 * the markup it is about to show; this answers which plugin needs what, so no page threads a plugin's URL by hand
 * (engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §3.2; the `studioNamesPlugin` ratchet).
 *
 * The data is STUDIO_ASSETS (lib/plugins/assets.generated.mjs), projected from the manifests; the sha256 pins in each
 * manifest's `vendor` block stay the integrity check of the files themselves.
 */
import { STUDIO_ASSETS } from './assets.generated.mjs';

/** The directory beside the runtime: its URL less the file name, query and fragment. */
const besideRuntime = (runtimeUrl) => {
  const s = String(runtimeUrl);
  const cut = [s.indexOf('?'), s.indexOf('#')].filter((i) => i >= 0);
  const path = cut.length ? s.slice(0, Math.min(...cut)) : s;
  return path.slice(0, path.lastIndexOf('/') + 1);
};

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Does this markup hold the plugin's output? A `class` attribute whose class list holds one of its `marks`, or a class that
 * extends one with a hyphen (`katex` and `katex-display` both mark the math plugin; `xkatex` and `my-katex` do not).
 * @param {string} html
 * @param {readonly string[]} marks
 */
export function holdsMarks(html, marks) {
  if (!html || !marks.length) return false;
  const re = new RegExp(`class=["'][^"']*(?<![\\w-])(?:${marks.map(escapeRe).join('|')})(?![\\w])`);
  return re.test(String(html));
}

/**
 * The plugins whose document assets this markup needs, in registry order.
 * @param {string} html
 * @returns {string[]}
 */
export function pluginAssetsUsed(html) {
  return STUDIO_ASSETS.filter((a) => a.when === 'used' && holdsMarks(html, a.marks)).map((a) => a.plugin);
}

/**
 * Every plugin's document assets beside a runtime, or only those a document needs.
 * @param {string} runtimeUrl   the runtime's own URL (absolute or root-relative)
 * @param {string | readonly string[]} [need]  the markup about to be shown, or the plugin names it uses (a deck's
 *                              `pluginAssetsUsed`, kept across section patches); omitted, every plugin's assets (a warm-up,
 *                              a policy that must cover any deck)
 * @returns {{ plugin: string, styleUrls: string[], fontBase: string | null }[]} [] without a runtime URL
 */
export function pluginAssets(runtimeUrl, need) {
  if (!runtimeUrl) return [];
  const dir = besideRuntime(runtimeUrl);
  const used = need === undefined ? null : Array.isArray(need) ? need : pluginAssetsUsed(String(need));
  return STUDIO_ASSETS.filter((a) => !used || used.includes(a.plugin)).map((a) => ({
    plugin: a.plugin,
    styleUrls: a.styles.map((s) => dir + s),
    fontBase: a.fonts ? dir + a.fonts : null,
  }));
}

/** The stylesheet URLs alone (a policy's font origins, a warm-up's fetch list, an export's inlining). */
export function pluginStyleUrls(runtimeUrl, need) {
  return pluginAssets(runtimeUrl, need).flatMap((a) => a.styleUrls);
}

/**
 * `<link rel="stylesheet">` for each stylesheet a document needs, attribute-escaped — for a frame builder's `<head>`.
 * @param {string} runtimeUrl
 * @param {string | readonly string[]} need  markup, or plugin names (see `pluginAssets`)
 * @returns {string} '' when none is needed or no runtime URL is known
 */
export function pluginStyleLinks(runtimeUrl, need) {
  return pluginStyleUrls(runtimeUrl, need).map((u) => `<link rel="stylesheet" href="${u.replace(/[&"<>]/g, (c) => `&#${c.charCodeAt(0)};`)}">`).join('');
}

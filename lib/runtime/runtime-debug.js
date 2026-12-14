/**
 * lib/runtime/runtime-debug.js — may the runtime write its diagnostic lines to the console?
 *
 * The runtime boots in every document that shows a slide: each Studio preview render, each
 * tile, each capture frame. A line it writes on every boot is written dozens of times a session,
 * so a line that reports no problem stays quiet unless someone asks for it. A line that reports a
 * real problem (a diagram that lost its renderer, a theme that never resolved) is not gated here.
 *
 * Ask for the diagnostic lines in any of three ways (the first one found wins):
 *   1. `localStorage.setItem('lattice-runtime-debug', '1')` on the page's origin, then reload.
 *      The Studio's preview frames are same-origin `srcdoc` documents, so they read the page's
 *      storage: one line in the Studio's console turns them on for every frame.
 *   2. `<html data-lattice-runtime-debug>` on the document the runtime boots in.
 *   3. `window.LATTICE_RUNTIME_DEBUG = true` before the runtime's `<script>` runs.
 *
 * `vscodeWebview` answers the one host where the bootstrap breadcrumb is the diagnostic itself:
 * a VS Code Markdown or Marp preview (desktop, code-server, vscode.dev), where "no breadcrumb" is how a user learns the runtime's
 * `<script>` never ran (CSP block, 404, or an HTML filter). There it stays on with no flag.
 *
 * Never throws: a storage access can throw (a sandboxed frame, a blocked-cookies profile).
 */
const STORAGE_KEY = 'lattice-runtime-debug';
const ATTR = 'data-lattice-runtime-debug';

/**
 * @param {any} [win] the window to read (defaults to the global one)
 * @returns {boolean}
 */
function runtimeDebug(win = typeof window !== 'undefined' ? window : undefined) {
  if (!win) return false;
  try {
    if (win.LATTICE_RUNTIME_DEBUG === true) return true;
  } catch (_) { /* a hostile getter: treat as off */ }
  try {
    if (win.document?.documentElement?.hasAttribute(ATTR)) return true;
  } catch (_) { /* no document */ }
  try {
    const v = win.localStorage?.getItem(STORAGE_KEY);
    if (v === '1' || v === 'true') return true;
  } catch (_) { /* storage blocked */ }
  return false;
}

/**
 * @param {any} [win]
 * @returns {boolean} the runtime is booting inside a VS Code webview (the Markdown or Marp preview)
 */
function vscodeWebview(win = typeof window !== 'undefined' ? window : undefined) {
  try {
    const loc = win?.location;
    if (!loc) return false;
    // Desktop VS Code serves webviews from `vscode-webview:`; code-server and vscode.dev serve the same
    // webview host page over https, under `…/webview/browser/pre/`.
    return loc.protocol === 'vscode-webview:' || /\/webview\/browser\/pre\//.test(loc.pathname || '');
  } catch (_) {
    return false;
  }
}

module.exports = { runtimeDebug, vscodeWebview, RUNTIME_DEBUG_KEY: STORAGE_KEY, RUNTIME_DEBUG_ATTR: ATTR };

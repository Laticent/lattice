/**
 * lib/export/lens-handover.js — ONE FILE, EVERY READER VIEW (#1854; engineering/decisions/2026-12-11-lente-deck-state-machine.md
 * §5.1, §9.4).
 *
 * `lattice deck.md deck.html --player --lenses all` renders each reader-eligible lens as its own player (Lente's
 * `handOver`: each lens materialized, so positions in a lens are that lens's own, and each passes the #2053 check on its
 * own export), then this wraps them in one file: a view picker over a frame that holds one player at a time. The
 * players travel as JSON in the file and the picker swaps the frame's document, so switching needs no network.
 *
 * THE FRAME IS SANDBOXED (`allow-scripts`, no same-origin): each player runs its own script with its own CSP, and none
 * can reach this page or another lens. Only reader-eligible lenses are in the file at all; a lens the author has not
 * approved, or that drifted, is left out by `handOver` and never reachable by editing the DOM. What is in the file is
 * readable by whoever holds it: it hides, it does not withhold (§5.1), which the CLI says when it writes the file.
 *
 * The page's own colors are the reader's system colors (`Canvas`, `CanvasText`): it carries no palette of its own.
 * Pure: strings in, a string out.
 */



const { sanitizeStyleText } = require('../core/sanitize-style-text.js');

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** JSON that is safe inside a `<script>` element: no `<` can open a tag or close the element. */
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/** The page's own sheet: a constant, passed through the one style sanitizer all the same (HARD RULE #22). */
const SHELL_CSS = sanitizeStyleText(`:root{color-scheme:light dark}
html,body{margin:0;height:100%;background:Canvas;color:CanvasText;font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif}
body{display:flex;flex-direction:column}
.lh-bar{display:flex;align-items:center;gap:10px;min-height:44px;padding:0 14px;border-bottom:1px solid color-mix(in srgb,CanvasText 14%,transparent);flex:none}
.lh-bar label{font-weight:600;color:color-mix(in srgb,CanvasText 62%,transparent)}
.lh-bar select{font:inherit;font-weight:600;color:CanvasText;background:Canvas;border:1px solid color-mix(in srgb,CanvasText 22%,transparent);border-radius:999px;padding:5px 12px;min-height:32px}
.lh-bar select:focus-visible{outline:2px solid Highlight;outline-offset:2px}
.lh-frame{flex:1;border:0;width:100%;min-height:0}
`);

/**
 * The hand-over file.
 * @param {{ title: string, lang?: string, lenses: Array<{ id: string, label: string, html: string }> }} o
 *   each lens's finished player document, in picker order (the first opens)
 * @returns {string}
 */
function handOverHtml({ title, lang = 'en', lenses }) {
  if (!lenses.length) throw new TypeError('handOverHtml: no lens to hand over');
  const options = lenses.map((l, i) => `<option value="${i}">${escapeHtml(l.label)}</option>`).join('');
  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${SHELL_CSS}</style></head><body>
<header class="lh-bar"><label for="lh-lens">View</label><select id="lh-lens">${options}</select></header>
<iframe class="lh-frame" id="lh-frame" title="${escapeHtml(lenses[0].label)}" sandbox="allow-scripts" allow="fullscreen"></iframe>
<script type="application/json" id="lh-docs">${scriptJson(lenses.map((l) => l.html))}</script>
<script>
(function(){var docs=JSON.parse(document.getElementById('lh-docs').textContent);var pick=document.getElementById('lh-lens');var frame=document.getElementById('lh-frame');
function show(i){frame.title=pick.options[i].text;frame.srcdoc=docs[i];}
pick.addEventListener('change',function(){show(Number(pick.value));frame.focus();});show(0);})();
</script>
</body></html>
`;
}

module.exports = { handOverHtml };

/**
 * lib/export/lens-handover.js — ONE FILE, EVERY READER VIEW (#1854; engineering/decisions/2026-12-11-lente-deck-state-machine.md
 * §5.1, §9.4).
 *
 * `lattice deck.md deck.html --player --lenses all` renders each reader-eligible lens as its own player (Lente's
 * `handOver`: each lens materialized, so positions in a lens are that lens's own, and each passes the #2053 check on its
 * own export), then this wraps them in one file: a frame that holds one player at a time, its View menu in the
 * player's own bar. The players travel as JSON in the file and a pick swaps the frame's document, so switching needs
 * no network.
 *
 * THE FRAME IS SANDBOXED (`allow-scripts`, no same-origin): each player runs its own script with its own CSP, and none
 * can reach this page or another lens. Only reader-eligible lenses are in the file at all; a lens the author has not
 * approved, or that drifted, is left out by `handOver` and never reachable by editing the DOM. What is in the file is
 * readable by whoever holds it: it hides, it does not withhold (§5.1), which the CLI says when it writes the file.
 *
 * THE PICKER LIVES IN THE PLAYER'S OWN BAR (#4063). This page draws nothing of its own: the frame fills it. After each
 * load it posts the frame its list of views (`lattice:lens-views`), and the player draws a View menu in its bar; a
 * pick comes back as `lattice:lens-pick` and this page swaps the frame's document. Each side reads only the other's
 * window (`event.source`), and this page talks only to a document it loaded itself: if the reader follows a link that
 * takes the frame to another site, that site gets no list and its picks are ignored. The viewer's
 * light/dark choice rides the pick and goes back with the next list, so it carries across views. The protocol is in
 * lib/export/README.md, "The --lenses hand-over".
 * Pure: strings in, a string out.
 */

const { sanitizeStyleText } = require('../core/sanitize-style-text.js');

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** JSON that is safe inside a `<script>` element: no `<` can open a tag or close the element. */
const scriptJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/** The page's own sheet: a constant, passed through the one style sanitizer all the same (HARD RULE #22). */
const SHELL_CSS = sanitizeStyleText(`html,body{margin:0;height:100%;overflow:hidden}
.lh-frame{display:block;border:0;width:100%;height:100%}
`);

/**
 * The hand-over file.
 * @param {{ title: string, lang?: string, lenses: Array<{ id: string, label: string, html: string }> }} o
 *   each lens's finished player document, in picker order (the first opens)
 * @returns {string}
 */
function handOverHtml({ title, lang = 'en', lenses }) {
  if (!lenses.length) throw new TypeError('handOverHtml: no lens to hand over');
  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${SHELL_CSS}</style></head><body>
<iframe class="lh-frame" id="lh-frame" title="${escapeHtml(lenses[0].label)}" sandbox="allow-scripts" allow="fullscreen"></iframe>
<script type="application/json" id="lh-docs">${scriptJson(lenses.map((l) => l.html))}</script>
<script type="application/json" id="lh-views">${scriptJson(lenses.map((l) => l.label))}</script>
<script type="application/json" id="lh-ids">${scriptJson(lenses.map((l) => l.id))}</script>
<script>
(function(){var docs=JSON.parse(document.getElementById('lh-docs').textContent),views=JSON.parse(document.getElementById('lh-views').textContent),ids=JSON.parse(document.getElementById('lh-ids').textContent);
var frame=document.getElementById('lh-frame'),cur=0,scheme=null,refocus=false,pending=false,ours=false;
function show(i){cur=i;pending=true;ours=false;frame.title=views[i];frame.srcdoc=docs[i];}
frame.addEventListener('load',function(){ours=pending;pending=false;var w=frame.contentWindow;if(!ours||!w)return;
w.postMessage({type:'lattice:lens-views',views:views,ids:ids,current:cur,scheme:scheme,focus:refocus},'*');refocus=false;});
addEventListener('message',function(e){if(!ours||e.source!==frame.contentWindow)return;var d=e.data;
if(!d||d.type!=='lattice:lens-pick')return;var i=d.index;if(i!==(i|0)||i<0||i>=docs.length)return;
if(d.scheme==='dark'||d.scheme==='light')scheme=d.scheme;if(i===cur)return;refocus=true;show(i);frame.focus();});
show(0);})();
</script>
</body></html>
`;
}

module.exports = { handOverHtml };

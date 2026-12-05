/* Mermaid nested clusters — mark a flowchart or class cluster that sits inside another, so the stylesheet can
 * give it the deeper rung's edge.
 *
 * WHY GEOMETRY. Mermaid draws nested `subgraph`s (and class-diagram `namespace`s) as FLAT siblings in one
 * `g.clusters` group, outer and inner side by side, so a selector cannot tell depth. Every containment rung is a
 * wash of the heading ink over what is under it (mermaid.global.css), and one wash in, the first rung's edge
 * (`--muted-mark`) no longer clears 3:1, so a nested box must paint `--mermaid-subcontainer-edge`
 * (mermaid.styles.css § CONTAINMENT EDGES BY DEPTH). A cluster whose drawn box lies inside another cluster's box is
 * nested; this marks it `data-lattice-nested`.
 *
 * BOTH PATHS. The live preview calls it on the drawn SVG (mermaid.hydrate.js), and the PDF path's render page
 * calls it before it serializes (shared/render-worker.js). It is CLOSURE-FREE because the render page receives it
 * as text (`toString()`), the way the motion tagger reaches the player export. Kanban columns (`g.cluster` with a
 * `section-N` class) are category columns, not containers, and are left alone. A box with no layout yet (zero
 * size) proves nothing and is skipped.
 */
function tagNestedClusters(svg) {
  if (!svg || typeof svg.querySelectorAll !== 'function') return 0;
  const groups = svg.querySelectorAll('g.cluster:not([class*="section-"])');
  const boxes = [];
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    let rect = null;
    for (let c = g.firstElementChild; c; c = c.nextElementSibling) if (c.tagName && c.tagName.toLowerCase() === 'rect') { rect = c; break; }
    if (!rect || typeof rect.getBoundingClientRect !== 'function') continue;
    const b = rect.getBoundingClientRect();
    if (!(b.width > 0 && b.height > 0)) continue;
    boxes.push({ g, b });
  }
  const EPS = 0.5;
  let tagged = 0;
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i].b;
    for (let j = 0; j < boxes.length; j++) {
      if (i === j) continue;
      const o = boxes[j].b;
      const inside = o.left <= a.left + EPS && o.top <= a.top + EPS && o.right >= a.right - EPS && o.bottom >= a.bottom - EPS;
      if (inside && o.width * o.height > a.width * a.height) {
        boxes[i].g.setAttribute('data-lattice-nested', '');
        tagged++;
        break;
      }
    }
  }
  return tagged;
}

module.exports = { tagNestedClusters };

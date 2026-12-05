/**
 * Unit: tagNestedClusters marks a flowchart or class cluster whose box lies inside another cluster's box.
 *
 * Mermaid draws nested subgraphs as flat siblings, so depth comes from geometry. A nested box must paint the
 * deeper rung's edge (mermaid.styles.css § CONTAINMENT EDGES BY DEPTH); an untagged one keeps an edge that
 * fails 3:1 two washes deep (containment-contrast.test.js).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tagNestedClusters } = require('../../../lib/plugins/mermaid/shared/nested-clusters');

/** A fake `g.cluster` with one child rect laid out at [left, top, right, bottom]. */
function cluster(box, cls = 'cluster') {
  const [left, top, right, bottom] = box;
  const rect = { tagName: 'rect', nextElementSibling: null, getBoundingClientRect: () => ({ left, top, right, bottom, width: right - left, height: bottom - top }) };
  const attrs = {};
  return { cls, firstElementChild: rect, setAttribute: (k, v) => { attrs[k] = v; }, attrs };
}
function svgOf(clusters) {
  return { querySelectorAll: (sel) => {
    assert.equal(sel, 'g.cluster:not([class*="section-"])');
    return clusters.filter((c) => !/section-/.test(c.cls));
  } };
}

test('a box inside another is nested; the outer box and a side-by-side sibling are not', () => {
  const outer = cluster([0, 0, 600, 300]);
  const inner = cluster([40, 40, 300, 260]);
  const sibling = cluster([700, 0, 900, 300]);
  assert.equal(tagNestedClusters(svgOf([outer, inner, sibling])), 1);
  assert.ok('data-lattice-nested' in inner.attrs);
  assert.ok(!('data-lattice-nested' in outer.attrs));
  assert.ok(!('data-lattice-nested' in sibling.attrs));
});

test('order does not matter, depth three is tagged too, and an unlaid box or a kanban column is left alone', () => {
  const a = cluster([0, 0, 600, 300]);
  const b = cluster([20, 20, 500, 280]);
  const c = cluster([40, 40, 300, 260]);
  const unlaid = cluster([0, 0, 0, 0]);
  const column = cluster([50, 50, 100, 100], 'cluster undefined section-1');
  assert.equal(tagNestedClusters(svgOf([c, b, a, unlaid, column])), 2);
  assert.ok('data-lattice-nested' in b.attrs && 'data-lattice-nested' in c.attrs);
  assert.ok(!('data-lattice-nested' in a.attrs) && !('data-lattice-nested' in unlaid.attrs) && !('data-lattice-nested' in column.attrs));
});

test('it is closure-free, so the render page can take it as text', () => {
  // biome-ignore lint/security/noGlobalEval: the render page receives exactly this text; evaluating it is the check.
  const revived = eval(`(${tagNestedClusters.toString()})`);
  const outer = cluster([0, 0, 600, 300]);
  const inner = cluster([40, 40, 300, 260]);
  assert.equal(revived(svgOf([outer, inner])), 1);
});

test('two boxes drawn on the same spot are not nested in each other', () => {
  const a = cluster([0, 0, 600, 300]);
  const b = cluster([0, 0, 600, 300]);
  assert.equal(tagNestedClusters(svgOf([a, b])), 0);
});

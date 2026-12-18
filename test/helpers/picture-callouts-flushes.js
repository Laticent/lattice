/**
 * How many times one way of placing a page's picture callouts makes the browser lay the page out.
 *
 * Each read of a laid-out box (offsetWidth/Height, getBoundingClientRect, getComputedStyle) that follows a write to the
 * document (an attribute, a style, a node added or removed) forces a layout. `PICTURE_CALLOUTS_FLUSHES_SRC` wraps
 * those accessors for one call, counts, and restores them. It runs in the page: `page.evaluate(`(${SRC})('all')`)`.
 *
 *   all   one `placeAll(document)`, the page's own pass
 *   one   `placeList` on the first list
 *   each  `placeList` on every list in turn: the shape before placement was phased
 *
 * An integer no machine can move, so the bench gates on it (test/benchmark/engine-bench.mjs `--callouts`) and the
 * integration test bounds it (test/integration/export/picture-callouts-replace.test.js).
 */
const PICTURE_CALLOUTS_FLUSHES_SRC = `function (how) {
  var dirty = true; // the first read of a pass always lays out
  var flushes = 0;
  var undo = [];
  function wrap(proto, name, kind) {
    var d = Object.getOwnPropertyDescriptor(proto, name);
    var mark = kind === 'read' ? function () { if (dirty) { flushes++; dirty = false; } } : function () { dirty = true; };
    var next = Object.assign({}, d);
    if (d.get && kind !== 'write') next.get = function () { mark(); return d.get.call(this); };
    if (d.set && kind === 'write') next.set = function (v) { mark(); d.set.call(this, v); };
    if (typeof d.value === 'function') next.value = function () { mark(); return d.value.apply(this, arguments); };
    Object.defineProperty(proto, name, next);
    undo.push(function () { Object.defineProperty(proto, name, d); });
  }
  ['offsetWidth', 'offsetHeight'].forEach(function (n) { wrap(HTMLElement.prototype, n, 'read'); });
  wrap(Element.prototype, 'getBoundingClientRect', 'read');
  wrap(window, 'getComputedStyle', 'read');
  ['setAttribute', 'removeAttribute', 'remove', 'after'].forEach(function (n) { wrap(Element.prototype, n, 'write'); });
  wrap(Element.prototype, 'innerHTML', 'write');
  ['setProperty', 'removeProperty'].forEach(function (n) { wrap(CSSStyleDeclaration.prototype, n, 'write'); });
  // \`el.style.left = …\` sets a property of the element's own declaration, which no prototype can wrap; so any reach for
  // an element's \`style\` counts as a write. The placer reaches for it only to write, so the count bounds from above.
  wrap(HTMLElement.prototype, 'style', 'write-on-get');
  var P = globalThis.__latticePictureCallouts;
  var lists = Array.prototype.slice.call(document.querySelectorAll('ol.picture-callouts'));
  try {
    if (how === 'all') P.placeAll(document);
    else if (how === 'one') P.placeList(lists[0]);
    else lists.forEach(function (l) { P.placeList(l); });
  } finally {
    undo.reverse().forEach(function (u) { u(); });
  }
  return flushes;
}`;

module.exports = { PICTURE_CALLOUTS_FLUSHES_SRC };

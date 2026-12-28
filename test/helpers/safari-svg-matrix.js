/**
 * `getScreenCTM()` as iOS Safari 26.5 answers it: without the CSS scale of the outer <svg> or of the HTML around it, so only the
 * drawing's own 0,0 point is where it is drawn. A copy of what the iPhone Simulator said on 2026-12-28 (#4665), not Safari itself.
 * Run it in a page (`page.evaluate(likeSafari)`); it handles scaled and moved boxes only. That Safari
 * leaves out the `scale` property as it does `transform: scale()` is assumed here.
 */
function likeSafari() {
  const real = SVGGraphicsElement.prototype.getScreenCTM;
  SVGGraphicsElement.prototype.getScreenCTM = function () {
    const m = real.call(this);
    if (!m) return m;
    let svg = this.ownerSVGElement || this;
    while (svg.ownerSVGElement) svg = svg.ownerSVGElement;
    let k = 1;
    for (let e = svg; e; e = e.parentElement) {
      const { display, transform, scale } = getComputedStyle(e);
      if (display === 'inline' && e !== svg) continue; // not drawn with it
      k *= new DOMMatrix(transform).a * (Number.parseFloat(scale) || 1);
    }
    const o = real.call(svg);
    return { a: m.a / k, b: m.b / k, c: m.c / k, d: m.d / k, e: o.e + (m.e - o.e) / k, f: o.f + (m.f - o.f) / k };
  };
}

module.exports = { likeSafari };

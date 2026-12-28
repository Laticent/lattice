/**
 * lib/core/svg-screen-matrix.mjs — where an SVG element is really drawn, in every browser.
 *
 * Safari leaves the CSS transforms of the outer <svg>, and of the HTML around it, out of `getScreenCTM()` (read in iOS Safari
 * 26.5): only the drawing's own 0,0 point is in the right place. So a chart fitted to its slide by a CSS `scale()` on an HTML
 * box (Trama's `applyFit`) came out of an iPhone's PDF at its unfitted size (#4665). Code that turns SVG units into screen
 * pixels asks here instead: the PDF reader and its text layer, Calco's SVG pictures, and the chart reveal's taps.
 *
 * Every browser but Safari gets its own matrix back, untouched. So does Safari where a box around the <svg> is rotated, skewed
 * or stretched unevenly: that case is not repaired.
 */

/** Asked of the browser once, never of its name: does an <svg> in a box scaled by 2 get the same matrix as one in a plain box?
 *  Undefined, and asked again next time, where nothing is laid out to measure. */
let dropsCssScale;
function measureDropsCssScale(el) {
	const doc = el.ownerDocument;
	const [one, two] = [1, 2].map((k) => {
		const box = doc.createElement('div');
		box.style.cssText = `position:absolute;top:0;left:0;width:10px;height:10px;transform:scale(${k})`;
		const svg = doc.createElementNS(el.namespaceURI, 'svg');
		svg.style.cssText = 'display:block;width:10px;height:10px;transform:none';
		box.append(svg);
		doc.body.append(box);
		const got = { drawn: svg.getBoundingClientRect().width, said: svg.getScreenCTM?.()?.a };
		box.remove();
		return got;
	});
	return one.drawn > 0 && one.said > 0 ? two.said / one.said < 1.5 : undefined;
}

/** The scale `svg` is drawn at by its own CSS transform and those of the HTML boxes around it, or null where they do more than
 *  scale and move it. */
function cssScaleOf(svg) {
	const win = svg.ownerDocument.defaultView;
	let k = 1;
	for (let e = svg; e; e = e.parentElement) {
		const t = win.getComputedStyle(e).transform;
		if (!t || t === 'none') continue;
		const m = new win.DOMMatrix(t);
		if (!m.is2D || Math.abs(m.b) > 1e-6 || Math.abs(m.c) > 1e-6 || Math.abs(m.a - m.d) > 1e-6) return null;
		k *= m.a;
	}
	return k;
}

/** `el.getScreenCTM()`, with the scale put back where the browser leaves it out. Null where the element has no matrix. */
export function screenMatrix(el) {
	const M = el.getScreenCTM?.();
	if (!M) return null;
	dropsCssScale ??= measureDropsCssScale(el);
	if (!dropsCssScale) return M;
	let svg = el.ownerSVGElement || el;
	while (svg.ownerSVGElement) svg = svg.ownerSVGElement;
	const k = cssScaleOf(svg);
	if (!k || k === 1) return M;
	// Safari has the drawing's 0,0 point right, so everything scales out from there.
	const { e: x, f: y } = svg.getScreenCTM();
	return { a: M.a * k, b: M.b * k, c: M.c * k, d: M.d * k, e: x + (M.e - x) * k, f: y + (M.f - y) * k };
}

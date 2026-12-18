/**
 * A component's OWN rendered surfaces, as live DOM: its manifest `sample`, its `stressDoc.sample`
 * and its gallery deck, each at both canvas orientations. Shared by the Guide's two manifest
 * censuses (guide-handles, guide-units), which check a declaration against what the component
 * itself renders, never against some deck in `examples/`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const { componentDir } = require('../../lib/components');
const engine = require('../../lib/engine');

/** The same deck asked for the portrait canvas.
 *
 *  AT BOTH ORIENTATIONS, because anatomy is orientation-dependent and the handle census was wrong
 *  about that once. `journey` renders `.journey-vstage` only on the portrait board
 *  (`journey.transform.js` reads the slide's `data-orientation`), so a landscape-only pass
 *  reported its declaration unverifiable and it was dropped — costing 9 corpus cues for a row
 *  that was correct. A component's parts are whatever it renders on a canvas it supports. */
function asPortrait(src) {
	if (!src.startsWith('---')) return `---\nsize: portrait\n---\n\n${src}`;
	const end = src.indexOf('\n---', 3);
	if (end === -1) return `---\nsize: portrait\n---\n\n${src}`;
	return `${src.slice(0, end)}\nsize: portrait${src.slice(end)}`;
}

/** Every surface the component itself ships, at both canvas orientations. */
function ownedSurfaces(m) {
	const out = [m.sample, m.stressDoc?.sample].filter(Boolean);
	const gallery = path.join(componentDir(m), `${m.name}.gallery.md`);
	if (fs.existsSync(gallery)) out.push(fs.readFileSync(gallery, 'utf8'));
	return [...out, ...out.map(asPortrait)];
}

/** Every `<section>` of this component across its own surfaces, as live DOM. */
function ownSections(m) {
	const out = [];
	for (const src of ownedSurfaces(m)) {
		let html;
		try {
			({ html } = engine.render(src));
		} catch {
			continue; // a surface that will not render is the gallery contract's problem, not this one
		}
		const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`);
		for (const sec of dom.window.document.querySelectorAll('section')) {
			if (sec.classList.contains(m.name)) out.push(sec);
		}
	}
	return out;
}

module.exports = { asPortrait, ownedSurfaces, ownSections };

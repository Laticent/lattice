#!/usr/bin/env node
/**
 * tools/audit-svg-baselines.mjs — how far an SVG chart label drifts between WebKit
 * and Chromium, measured element for element on a real export.
 *
 * WHY THIS EXISTS. `dominant-baseline` on a `<text>` does NOT reach a positioned
 * `<tspan>` in WebKit: it resolves the tspan's own `auto` to `alphabetic` instead
 * of to the parent's dominant baseline, which is what BOTH SVG 1.1 (10.9.2) and
 * SVG 2 require. `y` becomes the glyph baseline and the label paints high —
 * 0.35em for `central`, 0.72em for `hanging`, measured. Chromium follows the
 * spec, so every gate in this repo — all of which render through headless
 * Chromium — is blind to it (`engineering/gotchas/studio-playground.md`).
 * Issue #2297 measured 107 of 256 gallery labels drifting past this tool's
 * default 3px tolerance on a 1280x720 slide. The distribution is bimodal — every
 * offender was over 4.3px and every clean label under 2.4px — so the same 107
 * come back at any threshold between them, and the count does not hinge on where
 * the tolerance sits.
 *
 * WHAT IT MEASURES. One deck, rendered once by the real CLI, loaded in both
 * engines. For every `<text>` inside an `<svg>`, how far the vertical center of
 * its painted box sits from the label's own anchor (its `x`/`y`, located by
 * measuring a throwaway rect in the same parent), expressed in SLIDE px (the
 * section's own 720-unit space, so the two engines' page scales cancel). The
 * reported number is WebKit minus Chromium: negative means WebKit paints it
 * higher than its anchor. Every label past the tolerance is listed by name.
 *
 * WHAT IT NO LONGER MEASURES (dropped 2026-10-25, #2405, logged here per HARD
 * RULE #25). Until then the number was the center's position on the SLIDE, which
 * also counted a label the two engines LAID OUT in different places: WebKit's
 * text metrics send the state-chart router to a different layout, and "reject"
 * really does sit 7.64px lower on the slide in WebKit. That is engine-dependent
 * layout, not a baseline that misses its glyphs, and it filed #2405 every night.
 * Nothing in the repo reports cross-engine LAYOUT drift now; if that is ever
 * wanted, it is a separate measurement with its own tolerance.
 *
 * WHAT IT IS NOT. Not a gate, and not a CI arm — CI runs no WebKit, and adding one
 * is a CI-contract decision (#2297 "The gap this leaves open"). This is the
 * on-demand instrument that says whether the drift is back.
 *
 * Prerequisite: `npx playwright install webkit && npx playwright install-deps webkit`
 * — neither ships in the sandbox by default. Chromium is preinstalled.
 *
 * Usage
 *   node tools/audit-svg-baselines.mjs
 *   node tools/audit-svg-baselines.mjs --deck lib/components/chart/chart.gallery.md
 *   node tools/audit-svg-baselines.mjs --html .scratch/gal.html --tolerance 2
 *   node tools/audit-svg-baselines.mjs --json .scratch/drift.json
 *
 * Flags
 *   --deck <path>        deck to render (default lib/components/chart/chart.gallery.md)
 *   --theme <name>       theme for the render (default indaco)
 *   --html <path>        skip the render; measure this export instead
 *   --tolerance <px>     slide-px drift that counts as a failure (default 3)
 *   --json <path>        write the per-element table
 *
 * Exit 1 when a label drifts past the tolerance, 2 when the two engines produced
 * different DOMs, 3 when any label could not be compared (a skip is not a pass),
 * and 64 on a usage error.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium, webkit } = await import(join(ROOT, 'docs/node_modules/@playwright/test/index.mjs'));

function flag(name, fallback) {
	const i = process.argv.indexOf(`--${name}`);
	if (i === -1) return fallback;
	const v = process.argv[i + 1];
	// A flag with nothing after it is a usage error, not a `true`. Silently
	// coerced, `--tolerance` at the end of the line became Number(true) === 1 —
	// a tighter gate than anyone asked for, reported as if it were the default.
	if (v === undefined || v.startsWith('--')) {
		console.error(`--${name} needs a value`);
		process.exit(64);
	}
	return v;
}
const DECK = String(flag('deck', 'lib/components/chart/chart.gallery.md'));
const THEME = String(flag('theme', 'indaco'));
const TOLERANCE = Number(flag('tolerance', 3));
const JSON_OUT = flag('json', null);

let html = flag('html', null);
if (!html) {
	const out = join(ROOT, '.scratch/svg-baselines');
	mkdirSync(out, { recursive: true });
	html = join(out, 'deck.html');
	execFileSync('node', [join(ROOT, 'dist/lattice.js'), join(ROOT, DECK), html, THEME],
		{ cwd: ROOT, stdio: 'pipe', env: { ...process.env, LATTICE_CSS_TRIM: 'off' } }); // TRIM=off: it is measured
}

// Runs INSIDE the page. Every `<text>` under an `<svg>`, in document order, with
// the one number that isolates the BASELINE: how far the painted box's center sits
// from the label's own anchor point (its `y`), as a fraction of its slide,
// multiplied back up to the 720px slide height.
//
// Relative to the anchor, not to the slide. This used to be the center's position
// on the slide, which also moves whenever the two engines LAY THE CHART OUT
// differently, and a chart that places labels from measured text does exactly that:
// WebKit's state-chart router put "reject" at y=86.5 where Chromium put it at 81.4,
// and #2405 reported that layout difference as baseline drift (7.64px) every night.
// Measured from each label's own anchor, both engines read 0.00 on every state-chart
// edge label, while a tspan that drops `dominant-baseline` (the defect this audit
// exists for, 2026-09-22-webkit-tspan-baseline.md) still reads high in WebKit only.
//
// The anchor is found by MEASURING a throwaway 0.01px rect placed at the label's
// (x, y) in the same parent, so it shares every transform. getScreenCTM() is not used
// because WebKit's ignores the slide's CSS scale (off by 3-39px on this deck). The
// loop is synchronous, so the probe is gone before any observer can see it.
const probe = () => {
	const first = (v) => parseFloat(String(v ?? '').trim().split(/[\s,]+/)[0]) || 0;
	const anchorTop = (t, tsp) => {
		const y = first(t.getAttribute('y') ?? tsp?.getAttribute('y'));
		const x = first(t.getAttribute('x') ?? tsp?.getAttribute('x'));
		const pr = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
		pr.setAttribute('x', String(x));
		pr.setAttribute('y', String(y));
		pr.setAttribute('width', '0.01');
		pr.setAttribute('height', '0.01');
		// A label placed by its OWN transform must carry it to the probe, or the probe sits
		// where the label would be without it.
		if (t.hasAttribute('transform')) pr.setAttribute('transform', t.getAttribute('transform'));
		t.parentNode.insertBefore(pr, t);
		const top = pr.getBoundingClientRect().top;
		pr.remove();
		return top;
	};
	const rows = [];
	for (const t of document.querySelectorAll('svg text')) {
		const sec = t.closest('section');
		const r = t.getBoundingClientRect();
		const sr = sec ? sec.getBoundingClientRect() : null;
		if (!sr?.height || !r.height) continue;
		const cs = getComputedStyle(t);
		const tsp = t.querySelector('tspan');
		const computed = cs.dominantBaseline || 'auto';
		const attr = t.getAttribute('dominant-baseline');
		// Where the PAINTED baseline came from, which is the whole point of the
		// audit — and the reason this compares the attribute's VALUE to the
		// computed one rather than just asking whether an attribute exists. A
		// presentation attribute loses to any CSS rule, so `wc-key-label` carries
		// `middle` on the element while the stylesheet paints `central`: reporting
		// that row as `attr` names a declaration that did not win, and points a
		// reader at the wrong file.
		const src = attr == null
			? (computed !== 'auto' ? 'css' : 'none')
			: (attr === computed ? 'attr' : 'attr-lost');
		const tspanAttr = tsp ? tsp.getAttribute('dominant-baseline') : null;
		rows.push({
			cls: t.getAttribute('class') || '',
			// The text itself keeps the two engines' element lists aligned: a label
			// the browser wrapped differently must not be compared to its neighbor.
			txt: (t.textContent || '').trim().slice(0, 40),
			baseline: computed,
			src,
			tspanDb: tsp ? (tspanAttr != null ? 'attr'
				: (getComputedStyle(tsp).dominantBaseline || 'auto') !== 'auto' ? 'css' : 'none') : null,
			cy: ((r.top + r.height / 2) - anchorTop(t, tsp)) / sr.height * 720,
		});
	}
	return rows;
};

async function measure(engine) {
	const b = await engine.launch();
	const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
	// pathToFileURL, not 'file://' + path: a relative `--html` (the usage example below) became
	// `file://.scratch/x.html`, which no browser opens (ERR_INVALID_URL).
	await p.goto(pathToFileURL(resolve(html)).href, { waitUntil: 'load' });
	// The export's own runtime lays slides out after load; give it a frame budget
	// rather than a fixed sleep, then one more settle for font swap-in.
	await p.evaluate(() => document.fonts?.ready);
	await p.waitForTimeout(1500);
	const rows = await p.evaluate(probe);
	await b.close();
	return rows;
}

const [cr, wk] = [await measure(chromium), await measure(webkit)];

if (cr.length !== wk.length) {
	console.error(`element counts differ: chromium ${cr.length}, webkit ${wk.length} — ` +
		'the two engines did not produce the same DOM, so no comparison is meaningful.');
	process.exit(2);
}

const rows = [];
let skipped = 0;
for (let i = 0; i < cr.length; i++) {
	if (cr[i].cls !== wk[i].cls || cr[i].txt !== wk[i].txt) { skipped++; continue; }
	rows.push({ ...cr[i], shift: wk[i].cy - cr[i].cy, wkTspanDb: wk[i].tspanDb });
}

// Group the way the defect groups: one row per (class, baseline, where it came
// from), because the fix is per emitter and an emitter owns a class.
const groups = new Map();
for (const r of rows) {
	const k = `${r.cls}\u0000${r.baseline}\u0000${r.src}`;
	if (!groups.has(k)) groups.set(k, []);
	groups.get(k).push(r.shift);
}
const table = [...groups.entries()].map(([k, shifts]) => {
	const [cls, baseline, src] = k.split('\u0000');
	const mean = shifts.reduce((a, b) => a + b, 0) / shifts.length;
	return { cls, baseline, src, n: shifts.length, mean, worst: shifts.reduce((a, b) => Math.abs(b) > Math.abs(a) ? b : a, 0) };
}).sort((a, b) => Math.abs(b.mean) - Math.abs(a.mean));

const over = rows.filter((r) => Math.abs(r.shift) > TOLERANCE);
console.log(`\n${rows.length} <text> nodes compared (${skipped} skipped: the engines disagreed about the label)`);
console.log(`tolerance ${TOLERANCE}px of a 1280x720 slide — negative = WebKit paints it HIGHER\n`);
console.log('    n      mean     worst  baseline   from  class');
for (const g of table) {
	const mark = Math.abs(g.mean) > TOLERANCE ? '!' : ' ';
	console.log(`${mark} ${String(g.n).padStart(4)}  ${g.mean.toFixed(2).padStart(8)}  ${g.worst.toFixed(2).padStart(8)}  ${g.baseline.padEnd(10)} ${g.src.padEnd(5)} ${g.cls}`);
}
console.log(`\n${over.length} of ${rows.length} labels drift more than ${TOLERANCE}px.`);
// NAME the offenders. The table groups by emitter and marks a group only when its MEAN is past
// tolerance, so two bad labels in a group of twenty were counted here and named nowhere: #2405
// read "2 of 365 labels drift" every night with no way to tell which two. One line per label,
// worst first, printed right under the verdict so the nightly's `tail` keeps them.
for (const r of [...over].sort((a, b) => Math.abs(b.shift) - Math.abs(a.shift))) {
	console.log(`  over ${r.shift.toFixed(2).padStart(7)}  ${r.baseline.padEnd(10)} ${r.src.padEnd(9)} ${r.cls || '(no class)'}  "${r.txt}"`);
}

if (JSON_OUT) {
	writeFileSync(JSON_OUT, JSON.stringify({ deck: DECK, theme: THEME, tolerance: TOLERANCE, table, rows, skipped }, null, 2));
	console.log(`wrote ${JSON_OUT}`);
}

// A skip is not a pass. A label the two engines wrapped differently is dropped
// from the comparison, and a run that dropped everything would otherwise print
// "0 of 0 ... drift" and exit 0 — a green that means nothing was measured. That
// is not hypothetical: state-chart re-wraps its labels from MEASURED DOM at
// runtime, so engine-dependent line breaking is exactly the shape that skews the
// lists, and it would turn "the drift is back" into a clean exit.
if (!rows.length) {
	console.error('\nNOTHING WAS COMPARED — every label was skipped. This is a failure, not a pass.');
	process.exit(3);
}
if (skipped) {
	console.error(`\n${skipped} label(s) were skipped and NOT measured; the count above is not the whole deck.`);
	process.exit(3);
}
process.exit(over.length ? 1 : 0);

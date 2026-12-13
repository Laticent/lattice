// Optimized prototype: one browser (pre-launched, as the export's), walk only the kept slides on the full side,
// read only the reader-visible properties, and block scripts/fonts/images (both sides alike).
const path = require('path');
const puppeteer = require(path.join(process.cwd(), 'node_modules/puppeteer'));
const [full, cut, mapArg, block] = process.argv.slice(2);
const map = JSON.parse(mapArg);
function walk(idx) {
	const secs = [...document.querySelectorAll('section[data-lattice-slide]')];
	const pick = idx ? idx.map((i) => secs[i]) : secs;
	return pick.map((s) => {
		const out = [];
		for (const el of [s, ...s.querySelectorAll('*')]) {
			const cs = getComputedStyle(el);
			const r = el.getBoundingClientRect();
			out.push(`${cs.display}|${cs.visibility}|${cs.opacity}|${Math.round(r.width)}x${Math.round(r.height)}|${getComputedStyle(el, '::before').content}|${getComputedStyle(el, '::after').content}`);
		}
		return out;
	});
}
(async () => {
	const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
	const t1 = Date.now();
	const pages = await Promise.all([browser.newPage(), browser.newPage()]);
	if (block) for (const p of pages) { await p.setJavaScriptEnabled(false); }
	await Promise.all([pages[0].goto('file://' + full, { waitUntil: 'domcontentloaded' }), pages[1].goto('file://' + cut, { waitUntil: 'domcontentloaded' })]);
	const t2 = Date.now();
	const [fa, fb] = await Promise.all([pages[0].evaluate(walk, map), pages[1].evaluate(walk, null)]);
	const t3 = Date.now();
	let diffs = 0;
	fb.forEach((e, i) => e.forEach((v, j) => { if (fa[i]?.[j] !== v) diffs++; }));
	await browser.close();
	console.log(JSON.stringify({ loadBothMs: t2 - t1, walkMs: t3 - t2, incrementalMs: t3 - t1, diffs }));
})();

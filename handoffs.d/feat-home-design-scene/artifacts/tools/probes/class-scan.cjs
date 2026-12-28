// Which built pages carry a class this branch's stylesheet diff adds, changes or removes?
// usage: node class-scan.cjs <dist> [<dist2>]
const fs = require('fs'), path = require('path');
const CLASSES = ['ds-frame', 'ds-stage', 'ds-pick', 'ds-opt', 'ds-layer', 'ds-off', 'ds-failed', 'live-frame-tools', 'st-footdoors', 'wt-still'];
const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (e.name.endsWith('.html')) out.push(p); } return out; };
for (const dist of process.argv.slice(2)) {
	const files = walk(dist);
	const hits = {};
	let landing = 0;
	for (const f of files) {
		const html = fs.readFileSync(f, 'utf8');
		if (/href="[^"]*\/landing\.[^"]+\.css"/.test(html)) landing++;
		const classes = new Set();
		for (const m of html.matchAll(/class="([^"]*)"/g)) for (const c of m[1].split(/\s+/)) classes.add(c);
		for (const c of CLASSES) if (classes.has(c)) (hits[c] ??= []).push('/' + path.relative(dist, f).replace(/index\.html$/, ''));
	}
	console.log(`${dist}: ${files.length} pages, ${landing} link landing.css`);
	for (const c of CLASSES) console.log(`  .${c}: ${(hits[c] ?? []).length} page(s) ${(hits[c] ?? []).slice(0, 4).join(' ')}`);
}

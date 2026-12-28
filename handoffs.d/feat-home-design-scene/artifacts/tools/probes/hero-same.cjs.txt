// Is each scene's server HTML the same in two built home pages? usage: node hero-same.cjs <a/index.html> <b/index.html>
const { createRequire } = require('node:module');
const req = createRequire('/home/user/feybon/docs/');
const { JSDOM } = req('jsdom');
const fs = require('node:fs');
const crypto = require('node:crypto');
const [a, b] = process.argv.slice(2).map((p) => new JSDOM(fs.readFileSync(p, 'utf8')).window.document);
const h = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);
// Hashed file names and island ids differ between builds; mask them.
const norm = (s) => s.replace(/\/_astro\/([\w-]+)\.[\w-]{8}\.(js|css)/g, '/_astro/$1.HASH.$2').replace(/uid="[^"]+"/g, 'uid=""').replace(/\/playground\/v\/[0-9a-f]+\//g, '/playground/v/HASH/');
const pick = (doc) => {
	const out = {};
	const hero = doc.querySelector('#wt-hero')?.closest('section') ?? doc.querySelector('main section');
	out['hero section'] = hero?.outerHTML ?? '';
	out['#wt-hero'] = doc.querySelector('#wt-hero')?.outerHTML ?? '';
	for (const s of doc.querySelectorAll('.st-scene')) out['scene: ' + (s.querySelector('h2')?.textContent ?? '?').slice(0, 40)] = s.outerHTML;
	out['footer'] = doc.querySelector('footer')?.outerHTML ?? '';
	return out;
};
const A = pick(a), B = pick(b);
for (const k of new Set([...Object.keys(A), ...Object.keys(B)])) {
	const x = norm(A[k] ?? ''), y = norm(B[k] ?? '');
	console.log((x === y ? 'SAME ' : 'DIFF ') + k.padEnd(52), String(x.length).padStart(6), String(y.length).padStart(6), h(x), h(y));
}

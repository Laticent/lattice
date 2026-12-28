// The venue scene's server HTML on main and on the branch: what differs?
const { createRequire } = require('node:module');
const req = createRequire('/home/user/feybon/docs/');
const { JSDOM } = req('jsdom');
const fs = require('node:fs');
const scene = (p) => {
	const d = new JSDOM(fs.readFileSync(p, 'utf8')).window.document;
	const s = [...d.querySelectorAll('.st-scene')].find((x) => x.textContent.includes('Find out tonight'));
	return s.outerHTML;
};
const a = scene('/home/user/feybon-main/docs/dist/index.html'), b = scene('/home/user/feybon-s2/docs/dist/index.html');
const tok = (s) => s.split(/(?=<)|(?<=>)|\s+(?=[a-z-]+=")/);
const A = tok(a), B = tok(b);
const sa = new Set(A), sb = new Set(B);
console.log('only on main:'); for (const t of A) if (!sb.has(t)) console.log('  ', t.slice(0, 300));
console.log('only on branch:'); for (const t of B) if (!sa.has(t)) console.log('  ', t.slice(0, 300));

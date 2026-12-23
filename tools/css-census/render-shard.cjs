// Render a shard of the corpus in several shapes/modes; record which selector arms ever match
// and every class / attribute / tag token seen. Run by run.sh. Usage: node render-shard.cjs <arms.json> <decks.txt> <shard> <of> <out.json>
const fs = require('node:fs');
const ROOT = require('node:path').resolve(__dirname, '../..');
const { JSDOM } = require(ROOT + '/node_modules/jsdom');
const latticeEngine = require(ROOT + '/lib/engine');
const [armsFile, decksFile, shard, of, outFile] = process.argv.slice(2);
const arms = JSON.parse(fs.readFileSync(armsFile, 'utf8')); // [{q}] normalized query strings, index = arm id
const decks = fs.readFileSync(decksFile, 'utf8').trim().split('\n').filter((_, i) => i % +of === +shard);
const engine = latticeEngine.createEngine({});
engine.addThemes([
  { name: 'lattice', css: fs.readFileSync(ROOT + '/dist/lattice-min.css', 'utf8') },
  { name: 'indaco', css: fs.readFileSync(ROOT + '/dist/palettes-min/indaco-min.css', 'utf8') },
]);
// variants: as authored, then forced shapes, then dark
const VARIANTS = [null, { size: 'square' }, { size: 'portrait' }, { size: 'story' }, { size: 'mobile' }, { size: 'standard' }, { size: 'card' }, { 'color-mode': 'dark' }];
function applyFm(md, kv) {
  if (!kv) return md;
  const [k, v] = Object.entries(kv)[0];
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md);
  if (!m) return `---\n${k}: ${v}\n---\n${md}`;
  let fm = m[1];
  const re = new RegExp(`^${k}\\s*:.*$`, 'm');
  fm = re.test(fm) ? fm.replace(re, `${k}: ${v}`) : `${fm}\n${k}: ${v}`;
  return md.replace(m[0], `---\n${fm}\n---`);
}
const live = new Set(arms.map((_, i) => i));
// required tokens: classes/attrs outside :not/:is/:where/:has (those hold alternatives or negations)
function strip(q){let o='',lvl=0;for(let i=0;i<q.length;i++){const ch=q[i];if(lvl===0){const m=/^:(not|is|where|has|nth-[a-z-]+)\(/.exec(q.slice(i));if(m){lvl=1;i+=m[0].length-1;continue}o+=ch}else{if(ch==='(')lvl++;else if(ch===')')lvl--;}}return o}
const req = arms.map((a) => { if (/\\/.test(a.q)) return { c: [], a: [] }; const s = strip(a.q); return { c: [...s.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((m) => m[1]), a: [...s.matchAll(/\[([A-Za-z0-9_:-]+)/g)].map((m) => m[1].toLowerCase()) }; });
const unparse = new Set();
const tokens = { c: new Set(), a: new Set(), t: new Set() };
let rendered = 0, failed = 0;
const firstHit = {}; // arm -> deck (variant)
for (const deck of decks) {
  let src;
  try { src = fs.readFileSync(ROOT + '/' + deck, 'utf8'); } catch { continue; }
  for (const v of VARIANTS) {
    let html;
    try { html = engine.render(applyFm(src, v), 'indaco').html; } catch { failed++; continue; }
    rendered++;
    const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`); const doc = dom.window.document;
    const dc = new Set(), da = new Set();
    for (const el of doc.querySelectorAll('*')) {
      tokens.t.add(el.localName);
      for (const c of el.classList) { tokens.c.add(c); dc.add(c); }
      for (const a of el.getAttributeNames()) { tokens.a.add(a); da.add(a); }
    }
    for (const i of live) {
      if (!req[i].c.every((x) => dc.has(x)) || !req[i].a.every((x) => da.has(x))) continue;
      try {
        if (doc.querySelector(arms[i].q)) { live.delete(i); firstHit[i] = deck + (v ? ' ' + JSON.stringify(v) : ''); }
      } catch { unparse.add(i); live.delete(i); }
    }
    dom.window.close();
  }
}
{ const d0 = new JSDOM("<!doctype html><html><body></body></html>").window.document; for (const i of [...live]) { try { d0.querySelector(arms[i].q); } catch { unparse.add(i); live.delete(i); } } }
fs.writeFileSync(outFile, JSON.stringify({ rendered, failed, unmatched: [...live], unparse: [...unparse], tokens: { c: [...tokens.c], a: [...tokens.a], t: [...tokens.t] } }));
console.log(`shard ${shard}: ${decks.length} decks, ${rendered} renders, ${failed} failed, ${live.size} arms unmatched`);

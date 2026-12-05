// Classify never-matched selector arms by what could produce their missing tokens.
// Usage: node tools/css-census/classify.cjs <census dir>: writes classified.json, prints a summary. Run by run.sh.
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const ROOT = require('node:path').resolve(__dirname, '../..');
const C = process.argv[2];
const arms = JSON.parse(fs.readFileSync(`${C}/arms.json`, 'utf8'));
const shards = fs.readdirSync(C).filter((f) => /^shard\d+\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(`${C}/${f}`, 'utf8')));
const unmatchedAll = new Set(shards[0]?.unmatched ?? []);
for (const s of shards.slice(1)) {
  const keep = new Set(s.unmatched);
  for (const x of unmatchedAll) if (!keep.has(x)) unmatchedAll.delete(x);
}
const unparse = new Set(shards.flatMap((s) => s.unparse));
const seen = { c: new Set(shards.flatMap((s) => s.tokens.c)), a: new Set(shards.flatMap((s) => s.tokens.a)), t: new Set(shards.flatMap((s) => s.tokens.t)) };
const renders = shards.reduce((s, x) => s + x.rendered, 0);

// --- producer corpora
const list = (cmd) => execSync(cmd, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).trim().split('\n').filter(Boolean);
const codeFiles = list(`git ls-files 'lib/**' 'docs/src/**' 'packages/**' 'kit/**' lattice.js | grep -E '\\.(js|mjs|cjs|ts|tsx|astro|jsx|json)$' | grep -v -E '\\.manifest\\.json$|/fixtures?/|\\.test\\.'`);
const docFiles = list(`git ls-files | grep -E '(\\.docs\\.md|\\.manifest\\.json)$|^design/.*\\.md$|^lib/.*README\\.md$'`);
const read = (f) => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { return ''; } };
const code = codeFiles.map((f) => ({ f, t: read(f) }));
const docs = docFiles.map((f) => ({ f, t: read(f) }));
const { buildLatticeIndex } = require(ROOT + '/tools/style-needs-lattice.js');
const rt = buildLatticeIndex({ verified: false }).runtime;
const runtime = new Set([...rt.c, ...rt.a].map((x) => x.toLowerCase()));

const wordRe = (tok) => new RegExp(`(^|[^A-Za-z0-9_-])${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9_-])`);
const cache = new Map();
function producers(tok, kind) {
  const key = kind + ':' + tok;
  if (cache.has(key)) return cache.get(key);
  const re = wordRe(tok);
  const r = { runtime: runtime.has(tok.toLowerCase()), code: [], template: [], docs: [] };
  for (const { f, t } of code) if (t.includes(tok) && re.test(t)) r.code.push(f);
  if (!r.code.length) {
    // built from a template: some hyphen prefix of the token followed by ${ or ' + / " +
    const pre = []; let i = tok.indexOf('-');
    while (i > 0) { pre.push(tok.slice(0, i + 1)); i = tok.indexOf('-', i + 1); }
    for (const p of pre.reverse()) {
      const pats = [`${p}\${`, `'${p}' +`, `"${p}" +`, `\`${p}\${`, `'${p}'+`, `"${p}"+`];
      const hit = code.filter(({ t }) => pats.some((q) => t.includes(q))).map(({ f }) => f);
      if (hit.length) { r.template = hit.map((f) => `${f} (${p}…)`); break; }
    }
  }
  for (const { f, t } of docs) if (t.includes(tok) && re.test(t)) r.docs.push(f);
  cache.set(key, r);
  return r;
}
function strip(q) { let o = '', lvl = 0; for (let i = 0; i < q.length; i++) { const ch = q[i]; if (lvl === 0) { const m = /^:(not|is|where|has|nth-[a-z-]+)\(/.exec(q.slice(i)); if (m) { lvl = 1; i += m[0].length - 1; continue; } o += ch; } else { if (ch === '(') lvl++; else if (ch === ')') lvl--; } } return o; }
// alternatives inside :is()/:where(): the arm needs at least one; treat a wrapper as missing only if NONE of its classes is seen
function wrapperGroups(q) {
  const g = []; const re = /:(is|where)\(/g; let m;
  while ((m = re.exec(q))) { let lvl = 1, j = m.index + m[0].length; const s = j; while (j < q.length && lvl) { if (q[j] === '(') lvl++; else if (q[j] === ')') lvl--; j++; } g.push(q.slice(s, j - 1)); }
  return g;
}

const out = [];
for (const i of unmatchedAll) {
  const a = arms[i];
  const s = strip(a.q);
  const req = [
    ...[...s.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((m) => ['c', m[1]]),
    ...[...s.matchAll(/\[([A-Za-z0-9_:-]+)/g)].map((m) => ['a', m[1].toLowerCase()]),
  ];
  // a wrapper whose every class is unseen also contributes its classes as missing
  for (const grp of wrapperGroups(a.q)) {
    const cls = [...grp.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((m) => m[1]);
    if (cls.length && !cls.some((c) => seen.c.has(c))) for (const c of cls) req.push(['c', c]);
  }
  const missing = req.filter(([k, t]) => !seen[k].has(t)).map(([k, t]) => [k, t]);
  let cat, detail = [];
  if (/^&/.test(a.ctx)) cat = 'nested';
  else if (!missing.length) {
    const host = /\b(html|:root|body)\b/.test(a.q.split(/[ >+~]/)[0]);
    cat = host ? 'host-level' : 'combination';
  } else {
    const ps = missing.map(([k, t]) => ({ t, p: producers(t, k) }));
    detail = ps.map(({ t, p }) => ({ t, runtime: p.runtime, code: p.code.slice(0, 3), template: p.template.slice(0, 2), docs: p.docs.slice(0, 3) }));
    const orphan = ps.filter(({ p }) => !p.runtime && !p.code.length && !p.template.length && !p.docs.length);
    const docOnly = ps.filter(({ p }) => !p.runtime && !p.code.length && !p.template.length && p.docs.length);
    cat = orphan.length ? 'no-producer' : docOnly.length ? 'documented-only' : 'code-produced';
  }
  out.push({ i, src: a.src, arm: a.arm, ctx: a.ctx, bytes: a.bytes, cat, missing: missing.map(([, t]) => t), detail });
}
fs.writeFileSync(`${C}/classified.json`, JSON.stringify(out, null, 1));
const total = arms.reduce((s, a) => s + a.bytes, 0);
console.log(`renders ${renders}; arms ${arms.length} (${(total / 1024).toFixed(0)} KB); never matched ${unmatchedAll.size}; unparseable ${unparse.size}`);
const by = {};
for (const o of out) { by[o.cat] ??= { n: 0, b: 0 }; by[o.cat].n++; by[o.cat].b += o.bytes; }
for (const [k, v] of Object.entries(by).sort((a, b) => b[1].b - a[1].b)) console.log(`  ${k.padEnd(16)} ${String(v.n).padStart(5)} arms  ${(v.b / 1024).toFixed(1).padStart(6)} KB`);

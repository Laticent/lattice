// Split dist/lattice.css (the reading copy, with /* === source === */ markers) into selector arms with their source
// file and at-rule context, normalized for querySelector. Writes arms.json.
const fs = require('node:fs');
const ROOT = require('node:path').resolve(__dirname, '../..');
const postcss = require(ROOT + '/node_modules/postcss');
const css = fs.readFileSync(ROOT + '/dist/lattice.css', 'utf8');
const parts = css.split(/\/\* === (.*?) === \*\//);
const out = [];
const DYN = /:(hover|focus|focus-visible|focus-within|active|visited|link|any-link|target|target-within|fullscreen|popover-open|modal|placeholder-shown|autofill|user-invalid|user-valid|playing|paused|open|closed|current|past|future|defined|-webkit-[a-z-]+|-moz-[a-z-]+)(?![a-z-])(\([^()]*\))?/g;
const PSEUDO_EL = /::?(before|after|marker|placeholder|selection|backdrop|first-line|first-letter|file-selector-button|cue|part\([^)]*\)|slotted\([^)]*\)|highlight\([^)]*\)|view-transition[a-z-]*(\([^)]*\))?|-webkit-[a-z-]+|-moz-[a-z-]+)/g; // rename-vocabulary: keep, the ::backdrop pseudo-element
function splitTop(sel) {
  const r = []; let lvl = 0, cur = '';
  for (const ch of sel) {
    if (ch === '(' || ch === '[') lvl++;
    else if (ch === ')' || ch === ']') lvl--;
    if (ch === ',' && lvl === 0) { r.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) r.push(cur.trim());
  return r;
}
for (let i = 1; i < parts.length; i += 2) {
  const src = parts[i];
  let root;
  try { root = postcss.parse(parts[i + 1]); } catch (e) { console.error('parse fail', src, e.message); continue; }
  root.walkRules((rule) => {
    let p = rule.parent, ctx = [], skip = false;
    while (p && p.type !== 'root') {
      if (p.type === 'atrule') { if (/keyframes|font-face|page/.test(p.name)) skip = true; ctx.unshift(`@${p.name} ${p.params}`.trim()); }
      else if (p.type === 'rule') ctx.unshift('&' + p.selector); // nested (should not ship)
      p = p.parent;
    }
    if (skip) return;
    const decls = rule.nodes.filter((n) => n.type === 'decl').map((d) => `${d.prop}:${d.value}${d.important ? '!important' : ''}`).join(';');
    for (const arm of splitTop(rule.selector)) {
      let q = arm.replace(PSEUDO_EL, '').replace(DYN, '').replace(/:not\(\s*\)/g, '').replace(/:is\(\s*\)|:where\(\s*\)/g, '*').trim();
      if (!q || /[>+~]$/.test(q)) q = (q || '*') + ' *';
      out.push({ src, arm, q, ctx: ctx.join(' '), line: rule.source?.start?.line, bytes: arm.length + decls.length + 2, decls: decls.slice(0, 300) });
    }
  });
}
fs.writeFileSync(process.argv[2], JSON.stringify(out));
console.log('arms', out.length, 'sources', new Set(out.map((o) => o.src)).size);

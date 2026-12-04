
import fs from 'node:fs';

const recs = JSON.parse(fs.readFileSync('/workspace/audit/data/crawl-a.json', 'utf8')).filter((r) => r.vp === 'd1440' && !r.error);
const fams = [...new Set(recs.map((r) => r.family))];
for (const fam of fams) {
  const rs = recs.filter((r) => r.family === fam);
  console.log('\n=== ' + fam + ' (' + rs.length + ') ===');
  // most common h2s
  const count = {};
  for (const r of rs) for (const h of new Set(r.h2s)) count[h] = (count[h] || 0) + 1;
  const top = Object.entries(count).sort((a, b) => b[1] - a[1]).slice(0, 14);
  console.log('  common H2:', top.map(([h, n]) => h.slice(0, 34) + ' ×' + n).join(' | '));
  // first and last h2 patterns
  const firsts = {}, lasts = {};
  for (const r of rs) { const f = r.h2s[0] || '(none)'; const l = r.h2s[r.h2s.length - 1] || '(none)'; firsts[f] = (firsts[f] || 0) + 1; lasts[l] = (lasts[l] || 0) + 1; }
  console.log('  last H2:', Object.entries(lasts).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([h, n]) => h.slice(0, 40) + ' ×' + n).join(' | '));
  console.log('  h2 count median:', rs.map((r) => r.h2s.length).sort((a, b) => a - b)[Math.floor(rs.length / 2)], ' words median:', rs.map((r) => r.words).sort((a, b) => a - b)[Math.floor(rs.length / 2)], ' max:', Math.max(...rs.map((r) => r.words)));
  // actions
  const act = {};
  for (const r of rs) for (const [a, _n] of Object.entries(r.actions)) act[a] = (act[a] || 0) + 1;
  console.log('  actions on ≥25% pages:', Object.entries(act).filter(([, n]) => n >= Math.max(2, rs.length * 0.25)).sort((a, b) => b[1] - a[1]).slice(0, 24).map(([a, n]) => a + ' ×' + n).join(' | '));
  console.log('  nav current:', JSON.stringify([...new Set(rs.map((r) => r.navCurrent.join('+') || '(none)'))]));
  console.log('  first-paragraph lengths (chars) median:', rs.map((r) => r.firstP.length).sort((a, b) => a - b)[Math.floor(rs.length / 2)], ' ext links median:', rs.map((r) => r.nExt).sort((a, b) => a - b)[Math.floor(rs.length / 2)], ' github links total:', rs.reduce((a, r) => a + r.nGithub, 0));
}

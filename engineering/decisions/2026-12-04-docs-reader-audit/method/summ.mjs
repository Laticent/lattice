
import fs from 'node:fs';

const files = process.argv.slice(2);
let recs = [];
for (const f of files) if (fs.existsSync(f)) recs = recs.concat(JSON.parse(fs.readFileSync(f, 'utf8')));
const vps = [...new Set(recs.map((r) => r.vp))];
const fams = [...new Set(recs.map((r) => r.family))];
const pct = (n, d) => d ? Math.round((n / d) * 100) + '%' : '-';
const med = (a) => { a = a.filter((x) => x != null).sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : null; };
console.log('records', recs.length, 'errors', recs.filter((r) => r.error).length, 'vps', vps.join(','));
for (const vp of vps) {
  console.log('\n================ ' + vp + ' ================');
  console.log(['family', 'n', 'ovf>2', 'hdr', 'side', 'toc', 'pager', 'crumbs', 'foot', 'nextH2', 'h1px', 'ppx', 'colW', 'cplMed', 'screens', 'frames', 'tiny<12', 'scrollers', 't<44', 't<24'].join('\t'));
  for (const fam of fams) {
    const rs = recs.filter((r) => r.vp === vp && r.family === fam && !r.error);
    if (!rs.length) continue;
    const c = (fn) => rs.filter(fn).length;
    console.log([fam.padEnd(16), rs.length, c((r) => r.overflow > 2), pct(c((r) => r.hasHeader), rs.length), pct(c((r) => r.hasSidebar), rs.length), pct(c((r) => r.hasToc), rs.length), pct(c((r) => r.hasPager), rs.length), pct(c((r) => r.hasCrumbs), rs.length), pct(c((r) => r.hasFooter), rs.length), pct(c((r) => r.nextHeading), rs.length),
      med(rs.map((r) => r.typo?.h1?.fs)), med(rs.map((r) => r.typo?.p?.fs)), med(rs.map((r) => r.colW)), med(rs.map((r) => r.cpl?.median)), med(rs.map((r) => r.screens)), rs.reduce((a, r) => a + r.frames.length, 0), c((r) => r.tinyChars > 0), rs.reduce((a, r) => a + r.nScrollers, 0), rs.reduce((a, r) => a + r.targets.small44, 0) + '/' + rs.reduce((a, r) => a + r.targets.total, 0), rs.reduce((a, r) => a + r.targets.small24, 0)].join('\t'));
  }
  const ov = recs.filter((r) => r.vp === vp && r.overflow > 2);
  console.log('-- overflow pages (' + ov.length + '):');
  for (const r of ov) console.log('   ', r.path, '+' + r.overflow + 'px', JSON.stringify(r.offenders.slice(0, 2)));
  const errs = recs.filter((r) => r.vp === vp && (r.error || (r.errors?.length)));
  console.log('-- pages with console errors/failed (' + errs.length + '):');
  for (const r of errs.slice(0, 12)) console.log('   ', r.path, r.error || JSON.stringify(r.errors.slice(0, 2)));
}


import fs from 'node:fs';

const vp = process.argv[2] || 'm390';
const recs = JSON.parse(fs.readFileSync(process.argv[3] || '/workspace/audit/data/crawl-a.json', 'utf8')).filter((r) => r.vp === vp && !r.error);
const fams = [...new Set(recs.map((r) => r.family))];
for (const fam of fams) {
  const rs = recs.filter((r) => r.family === fam);
  console.log('\n=== ' + fam + ' @' + vp + ' (' + rs.length + ') ===');
  const small = {}; const tiny = {}; const scr = {}; const frames = {};
  for (const r of rs) {
    for (const e of r.targets.ex) { if (Math.min(e.w, e.h) >= 24) continue; const k = e.sel.replace(/#[\w-]+/, '') + ' "' + e.text.replace(/\d+/g, 'N').slice(0, 18) + '" ' + e.w + 'x' + e.h + (e.inMain ? ' [main]' : ' [chrome]'); small[k] = (small[k] || 0) + 1; }
    for (const t of r.tiny) { const k = t.fs + 'px ' + t.sel + ' "' + t.text.slice(0, 22) + '"'; tiny[k] = (tiny[k] || 0) + 1; }
    for (const s of r.scrollers) { const k = s.kind + ' ' + s.sel.slice(0, 50) + (s.focusable ? ' (focusable)' : ' (NOT focusable)'); scr[k] = (scr[k] || 0) + 1; }
    for (const f of r.frames) { const k = f.kind + ' ' + f.w + 'px'; frames[k] = (frames[k] || 0) + 1; }
  }
  const top = (o, n = 6) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => '    ' + v + '× ' + k).join('\n');
  console.log('  targets <24px (examples):\n' + top(small, 7));
  console.log('  text <12px:\n' + top(tiny, 6));
  console.log('  inner scrollers:\n' + top(scr, 5));
  console.log('  slide frames:\n' + top(frames, 5));
  console.log('  topChrome px median:', rs.map((r) => r.topChrome).sort((a, b) => a - b)[Math.floor(rs.length / 2)], ' h1 bottom median:', rs.map((r) => r.firstH1Bottom).sort((a, b) => a - b)[Math.floor(rs.length / 2)]);
}

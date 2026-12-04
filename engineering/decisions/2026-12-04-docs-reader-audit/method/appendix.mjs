
import fs from 'node:fs';

const A = JSON.parse(fs.readFileSync('/workspace/audit/data/crawl-a.json', 'utf8'));
const Bd = JSON.parse(fs.readFileSync('/workspace/audit/data/crawl-b.json', 'utf8'));
const W = JSON.parse(fs.readFileSync('/workspace/audit/data/crawl-wk.json', 'utf8'));
const probes = JSON.parse(fs.readFileSync('/workspace/audit/data/probes.json', 'utf8'));
const read = JSON.parse(fs.readFileSync('/workspace/audit/data/readability.json', 'utf8'));
let out = '';
// B1 overflow
const vps = [['d1920', '1920 × 1080'], ['d1440', '1440 × 900'], ['d1280', '1280 × 800'], ['t1024', '1024 × 768'], ['t820', '820 × 1180'], ['m390', '390 × 844'], ['m320', '320 × 568']];
out += '| Window | Engine | Pages loaded | Pages wider than the window | Which |\n|---|---|---:|---:|---|\n';
for (const [vp, label] of vps) {
  const rs = [...A, ...Bd].filter((r) => r.vp === vp);
  const ov = rs.filter((r) => r.overflow > 2);
  out += '| ' + label + ' | Chromium | ' + rs.length + ' | ' + ov.length + ' | ' + (ov.map((r) => '`' + r.path + '` (' + r.overflow + ' px)').join(', ') || '') + ' |\n';
}
for (const [vp, label] of [['t820', '820 × 1180'], ['m390', '390 × 844']]) {
  const rs = W.filter((r) => r.vp === vp); const ov = rs.filter((r) => r.overflow > 2);
  out += '| ' + label + ' | WebKit | ' + rs.length + ' | ' + ov.length + ' | ' + (ov.map((r) => '`' + r.path + '`').join(', ') || '') + ' |\n';
}
out += '\n@@B3\n';
out += '| Page | Frame | Window | Slide width | Scale | Smallest text | Most text | Largest text |\n|---|---|---:|---:|---:|---:|---:|---:|\n';
for (const r of probes.legibility) {
  if (r.none) continue;
  const frame = r.path.startsWith('/components/') || r.path.startsWith('/plugins/') ? 'Specimen' : 'CraftLab';
  out += '| `' + r.path + '` | ' + frame + ' | ' + r.vw + ' | ' + r.frameW + ' px | ' + r.scale.toFixed(2) + ' | ' + r.minPx + ' px | ' + r.medianPx + ' px | ' + r.maxPx + ' px |\n';
}
out += '\n@@B5\n';
const groups = { 'Cheat sheets and reference': (r) => r.family === 'docs-reference', 'Plugin demos': (r) => r.family === 'plugin-demo', 'Inline guides': (r) => r.family === 'docs-inline', 'FAQ and Privacy': (r) => r.family === 'docs-faq', 'Typography': (r) => r.family === 'docs-typography', 'Craft': (r) => r.family === 'docs-craft', 'Plugin Learn pages': (r) => r.family === 'plugin-learn', 'Guides': (r) => r.family === 'docs-guides', 'Hubs': (r) => r.family === 'hub', 'Introduction (four pages)': (r) => r.family === 'docs-intro', 'Library Learn pages': (r) => r.family === 'library-learn', 'Layout pages': (r) => r.family === 'component', 'Specifications': (r) => r.family === 'docs-spec', 'The model': (r) => r.family === 'docs-model', 'Getting started': (r) => r.family === 'docs-start' };
const med = (a) => { a = a.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
out += '| Group | Pages | Grade (median) | Range | Words per sentence |\n|---|---:|---:|---|---:|\n';
const rows = [];
for (const [k, f] of Object.entries(groups)) { const rs = read.filter(f); if (!rs.length) continue; rows.push([k, rs.length, med(rs.map((r) => r.fk)), Math.min(...rs.map((r) => r.fk)) + ' to ' + Math.max(...rs.map((r) => r.fk)), med(rs.map((r) => r.asl))]); }
rows.sort((a, b) => a[2] - b[2]);
for (const r of rows) out += '| ' + r.join(' | ') + ' |\n';
fs.writeFileSync('/workspace/audit/out/appendix-tables.md', out);
console.log(out);

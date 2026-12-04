
import fs from 'node:fs';

const A = JSON.parse(fs.readFileSync('/workspace/audit/data/crawl-a.json', 'utf8'));
const B = JSON.parse(fs.readFileSync('/workspace/audit/data/crawl-b.json', 'utf8'));
const show = Object.fromEntries(JSON.parse(fs.readFileSync('/workspace/audit/data/showtell.json', 'utf8')).map((r) => [r.path, r.show]));
const by = (arr, vp) => Object.fromEntries(arr.filter((r) => r.vp === vp).map((r) => [r.path, r]));
const d1440 = by(A, 'd1440'), m390 = by(A, 'm390'), m320 = by(B, 'm320');
const closeRe = /^(next|where to go next|what to read next|learn more|go deeper|related|more plugins|still stuck)$/i;
const shellOf = (f) => f.startsWith('docs-') ? 'Docs (Starlight)' : f === 'component' || f === 'components-index' ? 'Layouts' : f === 'library-demo' ? 'Library demo (stands alone)' : f === 'marketing' ? 'Features / Comparison' : 'Catalog';
function plan(p, f) {
  const P = (path, kind, change) => ({ path, kind, change });
  if (p === '/overview/') return P('Front door', 'hub', 'Rewrite: ask what the reader came to do; name the Studio');
  if (p === '/introduction/') return P('Why Lattice', 'story', 'Refresh: add the Studio; derive the layout count');
  if (p === '/principles/' || p === '/story/') return P('Why Lattice', 'story', 'Keep; add the opening and the close');
  if (p === '/getting-started/') return P('Write in Markdown', 'start', 'Split: the browser start moves to Make a deck; one install story; show the first slide');
  if (p === '/guides/authoring/') return P('Write in Markdown', 'guide', 'Split: Studio how-tos move to Make a deck; the rest becomes "How a deck is written"');
  if (p === '/guides/deck-settings/') return P('Write in Markdown', 'guide', 'Keep');
  if (p === '/guides/themes/') return P('Make it yours', 'guide', 'Adapt: show the palettes side by side');
  if (p === '/guides/cli/') return P('Write in Markdown', 'guide', 'Keep');
  if (p === '/guides/code-packages/') return P('Build with code', 'guide', 'Keep; moves path');
  if (p === '/typography/') return P('Make it yours', 'guide', 'Keep; also a step on Make a deck');
  if (p.startsWith('/typography/')) return P('Make it yours', 'concept', 'Keep');
  if (/cheat-sheet/.test(p)) return P('Look it up', 'reference', 'Keep; becomes the Look up face of its concept');
  if (p === '/guides/status/upgrading/') return P('Write in Markdown', 'guide', 'Keep');
  if (p.startsWith('/guides/inline/') || p.startsWith('/guides/status/')) return P('Write in Markdown', 'guide', 'Keep; shares one tab bar with its plugin demo and Learn page');
  if (p.startsWith('/reference/')) return P('Look it up', 'reference', 'Keep');
  if (p === '/faq/') return P('Why Lattice', 'reference', 'Keep; linked from every Make a deck page');
  if (p === '/privacy/') return P('Why Lattice', 'reference', 'Adapt: one Trust page (privacy, storage, licenses, accessibility)');
  if (p === '/craft/') return P('Make it yours', 'hub', 'Adapt: lead with the look and the no-code route');
  if (p.startsWith('/craft/')) {
    const kind = /first-/.test(p) ? 'start' : /checklist|examples|glossary/.test(p) ? 'reference' : /troubleshooting/.test(p) ? 'guide' : 'concept';
    return P('Make it yours', kind, 'Keep');
  }
  if (p === '/model/form-model/') return P('Build with code', 'concept', 'Adapt: name the reader; the diagrams come before the tables');
  if (p.startsWith('/model/')) return P('Build with code', 'concept', 'Adapt: picture first, motion started by the reader, name the reader');
  if (p === '/spec/understanding-lfm/') return P('Build with code', 'concept', 'Keep; linked from Write in Markdown');
  if (p.startsWith('/spec/')) return P('Build with code', 'reference', 'Keep');
  if (f === 'components-index') return P('Look it up', 'hub', 'Adapt: a picture of each layout; enter site search');
  if (f === 'component') return P('Look it up', 'show and tell', 'Adopt the live-slide frame; enter site search');
  if (f === 'libraries-hub') return P('Build with code', 'hub', 'Keep');
  if (f === 'library-demo') return P('Build with code', 'show and tell', 'Keep: stands alone by design');
  if (f === 'library-learn') return P('Build with code', 'show and tell', 'Keep; enter site search');
  if (f === 'plugins-hub') return P('Write in Markdown', 'hub', 'Keep');
  if (f === 'plugin-demo') return P('Write in Markdown', 'show and tell', 'Adopt the live-slide frame');
  if (f === 'plugin-learn') return P('Write in Markdown', 'show and tell', 'Keep; enter site search');
  if (p === '/features/') return P('Why Lattice', 'reference', 'Refresh: it still says "No GUI"');
  if (p === '/comparison/') return P('Why Lattice', 'story', 'Keep; its buttons open the Playground, not the Studio');
  return P('?', '?', '?');
}
const rows = [];
for (const p of Object.keys(d1440).sort()) {
  const r = d1440[p]; if (r.family === 'app') continue;
  const pl = plan(p, r.family);
  const close = r.h2s.find((h) => closeRe.test(h.trim())) || '';
  rows.push({ page: p, shell: shellOf(r.family), words: r.words, phoneScreens: m390[p]?.screens ?? '', h1: (r.h1s[0] || '').replace(/"/g, "'"), shows: show[p] || '', closing: close, topBar: r.navCurrent.join(' + ') || (r.hasHeader ? '(none)' : '(no site header)'), inSearch: r.family.startsWith('docs-') ? 'yes' : 'no', overflow390: m390[p]?.overflow > 2 ? m390[p].overflow : 0, overflow320: m320[p]?.overflow > 2 ? m320[p].overflow : 0, path: pl.path, kind: pl.kind, change: pl.change });
}
const cols = ['page', 'shell', 'words', 'phoneScreens', 'h1', 'shows', 'closing', 'topBar', 'inSearch', 'overflow390', 'overflow320', 'path', 'kind', 'change'];
const head = ['page', 'shell today', 'words', 'phone screens (390)', 'H1', 'what it shows', 'closing section', 'top bar marks', 'in site search', 'sideways px at 390', 'sideways px at 320', 'proposed path', 'proposed kind', 'proposed change'];
const csv = [head.join(','), ...rows.map((r) => cols.map((c) => { const v = String(r[c] ?? ''); return /[",]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','))].join('\n');
fs.writeFileSync('/workspace/audit/out/page-census.csv', csv + '\n');
// Markdown table for the 61 Starlight pages
const docs = rows.filter((r) => r.shell.startsWith('Docs'));
const md = ['| Page | Words | Shows | Top bar marks | Proposed path | Kind | Change |', '|---|---:|---|---|---|---|---|', ...docs.map((r) => '| `' + r.page + '` | ' + r.words.toLocaleString('en-US') + ' | ' + r.shows.replace('live slide (CraftLab)', 'live lab').replace('none', 'text only') + ' | ' + r.topBar + ' | ' + r.path + ' | ' + r.kind + ' | ' + r.change + ' |')].join('\n');
fs.writeFileSync('/workspace/audit/out/appendix-a.md', md + '\n');
const tally = {}; for (const r of rows) { tally[r.path] = (tally[r.path] || 0) + 1; }
const ch = {}; for (const r of rows) { const k = r.change.split(/[:;]/)[0]; ch[k] = (ch[k] || 0) + 1; }
console.log(rows.length, 'rows', JSON.stringify(tally), JSON.stringify(ch));
console.log(md.split('\n').slice(0, 8).join('\n'));

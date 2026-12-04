
// Build the page list from the built dist: every HTML page, minus redirect stubs and engine-internal frames.
import fs from 'node:fs';
import path from 'node:path';

const DIST = '/workspace/lattice/docs/dist';
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name === '_astro' || p.includes('/playground/v')) continue; walk(p, out); }
    else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}
export function family(p) {
  if (p === '/') return 'home';
  if (p === '/studio/' || p === '/playground/') return 'app';
  if (p === '/components/') return 'components-index';
  if (p.startsWith('/components/')) return 'component';
  if (p === '/libraries/') return 'libraries-hub';
  if (/^\/libraries\/[^/]+\/learn\/$/.test(p)) return 'library-learn';
  if (/^\/libraries\/[^/]+\/$/.test(p)) return 'library-demo';
  if (p === '/plugins/') return 'plugins-hub';
  if (/^\/plugins\/[^/]+\/learn\/$/.test(p)) return 'plugin-learn';
  if (/^\/plugins\/[^/]+\/$/.test(p)) return 'plugin-demo';
  if (p === '/features/' || p === '/comparison/') return 'marketing';
  if (p.startsWith('/proto/') || p.startsWith('/vetrina-') || p === '/gift/' || p === '/offline/' || p.startsWith('/old-browser') || p === '/404.html' || p.startsWith('/_ui-proof') || p.startsWith('/agents') || p.startsWith('/lesson-voice')) return 'internal';
  if (p.startsWith('/craft/')) return 'docs-craft';
  if (p.startsWith('/spec/')) return 'docs-spec';
  if (p.startsWith('/model/')) return 'docs-model';
  if (p.startsWith('/typography/')) return 'docs-typography';
  if (p.startsWith('/reference/') || /cheat-sheet/.test(p)) return 'docs-reference';
  if (p.startsWith('/guides/status/') || p.startsWith('/guides/inline/')) return 'docs-inline';
  if (p.startsWith('/guides/')) return 'docs-guides';
  if (['/overview/', '/introduction/', '/principles/', '/story/'].includes(p)) return 'docs-intro';
  if (p === '/getting-started/') return 'docs-start';
  if (p === '/faq/' || p === '/privacy/') return 'docs-reference';
  return 'other';
}
export function listPages() {
  const files = walk(DIST);
  const pages = [];
  for (const f of files) {
    const html = fs.readFileSync(f, 'utf8');
    const p = '/' + path.relative(DIST, f).replace(/index\.html$/, '');
    const redirect = /http-equiv="refresh"/i.test(html.slice(0, 2000));
    pages.push({ path: p, family: family(p), redirect, bytes: html.length });
  }
  pages.sort((a, b) => a.path.localeCompare(b.path));
  return pages;
}
if (process.argv[1].endsWith('pages.mjs')) {
  const pages = listPages();
  const fam = {};
  for (const p of pages) { const k = p.redirect ? 'redirect' : p.family; (fam[k] ||= []).push(p.path); }
  for (const [k, v] of Object.entries(fam)) console.log(k.padEnd(18), String(v.length).padStart(4), k === 'component' || k.includes('learn') || k.includes('demo') ? '' : v.join(' '));
  fs.writeFileSync('/workspace/audit/data/pages.json', JSON.stringify(pages, null, 1));
}

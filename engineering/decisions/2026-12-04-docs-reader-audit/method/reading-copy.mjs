
// Builds a self-contained HTML reading copy of the audit: fonts and figures embedded.
// Usage: node reading-copy.mjs <in.md> <out.html>
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire('/opt/npm-tools/node_modules/');
const { marked } = require('marked');

const [,, IN, OUT] = process.argv;
const FONTS = '/workspace/lattice/docs/src/playground/fonts/';
const dir = path.dirname(IN);
let md = fs.readFileSync(IN, 'utf8');

// front matter
let status = '', summary = '';
const fm = /^---\n([\s\S]*?)\n---\n/.exec(md);
if (fm) {
  md = md.slice(fm[0].length);
  status = (/^status:\s*(.+)$/m.exec(fm[1]) || [])[1] || '';
  const s = /^summary:\s*>\s*\n((?:[ \t]+.*\n?)+)/m.exec(fm[1] + '\n');
  summary = s ? s[1].replace(/\s+/g, ' ').trim() : '';
}

const b64 = (file) => fs.readFileSync(file).toString('base64');
const mime = (f) => f.endsWith('.png') ? 'image/png' : f.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Plain text from rendered inline HTML: strip tags until none are left (one pass leaves
// `<scr<script>ipt>` behind), then escape any stray angle bracket. Entities stay as they are.
const plain = (s) => {
  let prev;
  do {
    prev = s;
    s = s.replace(/<[^>]*>/g, '');
  } while (s !== prev);
  return s.replace(/</g, '&lt;').replace(/>/g, '&gt;');
};
const slug = (s) => plain(s).toLowerCase().replace(/&[a-z]+;/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Typographer's quotes in prose only. Code spans, code blocks and HTML are left alone.
const smart = (t) => {
  let out = '';
  for (let i = 0; i < t.length; i++) {
    const c = t[i], prev = t[i - 1], next = t[i + 1];
    if (c === "'") { out += '\u2019'; continue; }
    if (c !== '"') { out += c; continue; }
    const prevOpen = prev === undefined || /[\s([]/.test(prev);
    const open = next === undefined ? prevOpen : prevOpen && /[A-Za-z0-9[(\u2026$@#/<]/.test(next);
    out += open ? '\u201C' : '\u201D';
  }
  return out;
};
const walkTokens = (token) => { if (token.type === 'text' && !token.tokens && typeof token.text === 'string') token.text = smart(token.text); };

const toc = [];
const seen = new Set();
const renderer = new marked.Renderer();
renderer.heading = function ({ tokens, depth }) {
  const inner = this.parser.parseInline(tokens);
  let id = slug(inner); let n = 2; const base = id; while (seen.has(id)) id = base + '-' + n++; seen.add(id);
  if (depth === 2 || depth === 3) toc.push({ depth, id, text: plain(inner.replace(/<em>\(.*?\)<\/em>/g, '')).trim() });
  return '<h' + depth + ' id="' + id + '">' + inner + '</h' + depth + '>\n';
};
renderer.table = function (token) {
  const cell = (c, tag) => '<' + tag + (c.align ? ' style="text-align:' + c.align + '"' : '') + '>' + this.parser.parseInline(c.tokens) + '</' + tag + '>';
  const head = '<thead><tr>' + token.header.map((c) => cell(c, 'th')).join('') + '</tr></thead>';
  const body = '<tbody>' + token.rows.map((r) => '<tr>' + r.map((c) => cell(c, 'td')).join('') + '</tr>').join('\n') + '</tbody>';
  const n = token.header.length; const wide = (n >= 6 ? ' wide' : '') + (n >= 4 ? ' many' : '');
  return '<div class="table-wrap' + wide + '" tabindex="0" role="region" aria-label="Table. Scrolls sideways on a narrow screen."><table>' + head + body + '</table></div>\n';
};
let figs = 0, _bytes = 0;
renderer.image = ({ href, text }) => {
  const file = path.join(dir, href);
  const data = b64(file); _bytes += data.length; figs++;
  text = smart(text);
  const m = /^(Figure \d+\.)\s*(.*)$/.exec(text) || [null, '', text];
  return '<figure><button class="fig-open" type="button" aria-label="Expand ' + esc(m[1] || 'figure') + '"><img alt="' + esc(text) + '" loading="lazy" src="data:' + mime(href) + ';base64,' + data + '"></button><figcaption><b>' + esc(m[1]) + '</b> ' + esc(m[2]) + ' <span class="hint">Select the figure to expand it.</span></figcaption></figure>';
};
marked.use({ gfm: true, renderer, walkTokens });
let html = marked.parse(md);
// a paragraph that only wraps a figure is not a paragraph
html = html.replace(/<p>(<figure>[\s\S]*?<\/figure>)<\/p>/g, '$1');

const h1 = (/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html) || [])[1] || 'Audit';
const tocHtml = toc.map((t) => '<li class="d' + t.depth + '"><a href="#' + t.id + '">' + t.text + '</a></li>').join('\n');

const face = (family, file, weight) => "@font-face{font-family:'" + family + "';src:url(data:font/woff2;base64," + b64(FONTS + file) + ") format('woff2');font-weight:" + weight + ';font-style:normal;font-display:swap}';
const css = [
  face('Outfit', 'outfit-300.woff2', '100 900'),
  face('Playfair Display', 'playfair-display-700.woff2', '400 900'),
  face('JetBrains Mono', 'jetbrains-mono-400.woff2', '100 800'),
  fs.readFileSync(new URL('./reading-copy.css', import.meta.url), 'utf8'),
].join('\n');

const page = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>' + plain(h1) + ' · Lattice</title>\n<style>\n' + css + '\n</style>\n</head>\n<body>\n'
  + '<a class="skip" href="#top">Skip to the audit</a>\n'
  + '<div class="shell">\n<nav class="toc" aria-label="Contents"><details open><summary>Contents</summary><ol>\n' + tocHtml + '\n</ol></details></nav>\n'
  + '<main id="top">\n<p class="kicker">Lattice · engineering/decisions · status: ' + esc(status) + '</p>\n' + html + '\n</main>\n</div>\n'
  + '<dialog id="lightbox" aria-label="Figure, expanded"><form method="dialog"><button class="close" type="submit">Close</button></form><div class="stage"><img alt=""></div><p class="cap"></p></dialog>\n'
  + '<script>\n(function(){var d=document.getElementById("lightbox");if(!d||!d.showModal)return;var img=d.querySelector("img"),cap=d.querySelector(".cap");document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest(".fig-open");if(b){var s=b.querySelector("img");img.src=s.src;img.alt=s.alt;cap.textContent=s.alt;d.showModal();}else if(e.target===d){d.close();}});\nvar t=document.querySelector(".toc details");if(t&&window.matchMedia("(max-width: 1179px)").matches)t.removeAttribute("open");})();\n</script>\n</body>\n</html>\n';
fs.writeFileSync(OUT, page);
console.log('figures', figs, 'html bytes', page.length, 'toc', toc.length, 'summary chars', summary.length);

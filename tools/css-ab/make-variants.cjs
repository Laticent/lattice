// make-variants — A/B variants of one CLI export, one per speed lever in the CSS architecture note (§2.9).
// Time them with `node tools/css-render-bench.mjs --html <files> --clock thread`; check sameness with same-style.mjs.
// Usage: node tools/css-ab/make-variants.cjs <export.html> <selectors.json|-> <outdir>
//        selectors.json comes from `node tools/css-render-bench.mjs <deck> --runs 1 --selectors 50 --json <file>`.
// A        the export round-tripped through jsdom (the baseline every variant shares serialization with)
// A-copy   identical copy of A: the noise control
// prefix   section:where(:not(section *)) -> section:where([data-lat-top]), stamped on top-level sections (same specificity)
// shape    the N costliest selectors on this deck (from a --selectors trace) removed: the upper bound of reshaping them
// stamp    chart-finish-* class removed from sections that contain no svg
// layout   section { content-visibility: auto } appended
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '../..');
const { JSDOM } = require(`${ROOT}/node_modules/jsdom`);
const postcss = require(`${ROOT}/node_modules/postcss`);
const [file, selFile, out] = process.argv.slice(2);
const base = path.basename(file, '.html');
fs.mkdirSync(out, { recursive: true });
const html = fs.readFileSync(file, 'utf8');
const load = () => new JSDOM(html);
const write = (name, dom) => fs.writeFileSync(path.join(out, `${base}.${name}.html`), dom.serialize());
const styles = (dom) => [...dom.window.document.querySelectorAll('style')];

write('A', load());
write('A-copy', load());

{
  const dom = load();
  const doc = dom.window.document;
  let n = 0;
  for (const s of doc.querySelectorAll('section')) if (!s.parentElement.closest('section')) { s.setAttribute('data-lat-top', ''); n++; }
  let r = 0;
  for (const st of styles(dom)) {
    st.textContent = st.textContent
      .replace(/section:where\(:not\(section \*\)\)/g, () => {
        r++;
        return 'section:where([data-lat-top])';
      })
      .replace(/:where\(section:not\(section \*\)\)/g, () => {
        r++;
        return ':where(section[data-lat-top])';
      });
  }
  console.log(`prefix: ${n} top-level sections stamped, ${r} prefixes rewritten`);
  write('prefix', dom);
}

if (selFile !== '-') {
  const norm = (x) => x.replace(/\s+/g, '').replace(/["']/g, '').toLowerCase();
  const top = new Set(JSON.parse(fs.readFileSync(selFile, 'utf8')).selectors.map((s) => norm(s.selector)));
  const dom = load();
  let removed = 0;
  for (const st of styles(dom)) {
    const root = postcss.parse(st.textContent);
    root.walkRules((rule) => {
      const keep = rule.selectors.filter((sel) => !top.has(norm(sel)));
      if (keep.length === rule.selectors.length) return;
      removed += rule.selectors.length - keep.length;
      if (keep.length) rule.selectors = keep;
      else rule.remove();
    });
    st.textContent = root.toString();
  }
  console.log(`shape: ${removed} of ${top.size} costliest selector arms found and removed`);
  write('shape', dom);
}

{
  const dom = load();
  let n = 0;
  for (const s of dom.window.document.querySelectorAll('section')) {
    if (s.querySelector('svg')) continue;
    for (const c of [...s.classList]) if (/^chart-finish-/.test(c)) { s.classList.remove(c); n++; }
  }
  console.log(`stamp: ${n} chart-finish classes removed from sections without an svg`);
  write('stamp', dom);
}

{
  const dom = load();
  const st = dom.window.document.createElement('style');
  st.textContent = 'section{content-visibility:auto}';
  dom.window.document.head.append(st);
  write('layout', dom);
}

/**
 * migrate — rewrite a stylesheet, or the CSS inside a deck, from old token names to new ones. The ONE implementation
 * behind `flipTheme` / `splitTheme` (lib/tokens/crosswalk.js) and lint-core's `retired-token` / `on-mark-split`
 * (`lattice lint --fix`), so the two can never disagree (token system T6, engineering/decisions/2026-11-27-token-system-1-0.md
 * §9.12).
 *
 * It reads CSS through the shared CSS tokenizer (lib/core/css-tokens.js, HARD RULE #15), never a regex over the text:
 *   - a rename touches an IDENT token only, so a comment, a string, and a name inside a longer name are never touched;
 *   - a split reads a declaration as the tokenizer sees it, from its `:` to the `;` or `}` that ends it at its own
 *     depth, so a value that spans lines, or holds `(`, `,` and `;` inside a function, is copied whole.
 * In a deck it reads only the CSS: the front matter's `style:` value, a `<style>` body and a `style` attribute (as the
 * shared markup reader finds them), each outside a code fence and outside inline code. Prose, backticks, comments and fences are never read.
 *
 * THE SPLIT. `{ from, also }` (crosswalk SPLITS: `--on-mark` → also `--on-cat`): a declaration of `--from` gets
 * `--also` beside it at the same value, so what the old name inked keeps its ink. Only where the WHOLE input (the
 * theme file, or every CSS region of the deck) declares `--also` nowhere: an author who wrote `--on-cat` anywhere has
 * made the choice, and a copy of `--on-mark` in another rule would overwrite it there.
 *
 * Linear: one tokenizer pass per region and one walk over its tokens; the deck scan walks the text once with indexOf.
 * A region the tokenizer refuses is left exactly as it was (no edit is better than a wrong one).
 *
 * Pure, fs-free.
 */
const { cssTokens, cssUnescape } = require('../core/css-tokens.js');
const { fencedLines } = require('../core/shape-glyphs.js');
const scanHtml = require('../core/html-ref-reader.js').makeScanHtml(require('../core/html-ref.generated.js'));

const TRIVIA = new Set(['ws', 'comment']);
const OPEN = new Set(['(', '[', 'function', '{']);
const CLOSE = new Set([')', ']']);

/**
 * Scan one CSS text. `rename` maps `--old` → `--new`; `splits` is `[{ from, also }]` with bare names. Returns the
 * renames (`{ at, end, old, new }`), the split sites (`{ from, also, value, insertAt, text }`: `value` with the renames
 * applied), and the split names the text declares (`declares`). Offsets are into `css`.
 */
function scanCss(css, rename, splits, dropped = new Set()) {
  let toks;
  try {
    toks = cssTokens(css);
  } catch {
    return { renames: [], sites: [], declares: new Set(), drops: [], refused: true };
  }
  const renames = [];
  const drops = [];
  const sites = [];
  const declares = new Set();
  const splitOf = new Map(splits.map((s) => [`--${s.from}`, s]));
  const alsoNames = new Set(splits.map((s) => `--${s.also}`));
  let prev = null; // the last significant token's type, for "a declaration starts here"
  let cur = null; // the open declaration: { name, colonEnd, depth, renamesFrom }
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (TRIVIA.has(t.type)) continue;
    if (t.type === 'ident') {
      const raw = css.slice(t.from, t.to);
      const name = raw.includes('\\') ? cssUnescape(raw) : raw;
      if (name.startsWith('--') && rename.has(name)) renames.push({ at: t.from, end: t.to, old: name, new: rename.get(name) });
      else if (name.startsWith('--') && dropped.has(name)) drops.push({ at: t.from, name });
      if (!cur && name.startsWith('--') && (prev === null || prev === '{' || prev === ';' || prev === '}')) {
        let j = i + 1;
        while (j < toks.length && TRIVIA.has(toks[j].type)) j++;
        if (j < toks.length && toks[j].type === ':') {
          const own = rename.get(name) || name;
          if (alsoNames.has(own)) declares.add(own.slice(2));
          cur = { name: own, colonEnd: toks[j].to, depth: 0, renamesFrom: renames.length };
          prev = ':';
          i = j;
          continue;
        }
      }
    }
    if (cur) {
      if (OPEN.has(t.type)) cur.depth++;
      else if (CLOSE.has(t.type)) cur.depth = Math.max(0, cur.depth - 1);
      else if (t.type === '}' && cur.depth > 0) cur.depth--;
      else if ((t.type === ';' || t.type === '}') && cur.depth === 0) {
        endDecl(cur, t.type === ';' ? t.from : t.from, t.type);
        cur = null;
      }
    }
    prev = t.type;
  }
  if (cur) endDecl(cur, css.length, 'eof');
  return { renames, sites, declares, drops, refused: false };

  function endDecl(d, end, how) {
    const split = splitOf.get(d.name);
    if (!split) return;
    let a = d.colonEnd;
    let b = end;
    while (a < b && /\s/.test(css[a])) a++;
    while (b > a && /\s/.test(css[b - 1])) b--;
    if (a >= b) return;
    // The value as it will read after the renames inside it.
    let value = '';
    let at = a;
    for (let k = d.renamesFrom; k < renames.length; k++) {
      const r = renames[k];
      if (r.at < a || r.end > b) continue;
      value += css.slice(at, r.at) + r.new;
      at = r.end;
    }
    value += css.slice(at, b);
    // After the `;` that ends it, or where the value ends when a `}` or the end of the text does.
    const insertAt = how === ';' ? end + 1 : b;
    const text = how === ';' ? ` --${split.also}: ${value};` : `; --${split.also}: ${value}${how === '}' ? ';' : ''}`;
    sites.push({ from: split.from, also: split.also, value, insertAt, text });
  }
}

/** The CSS regions of a deck, as `{ from, to }` offsets: front-matter `style:`, `<style>` blocks, `style="…"`. */
function deckCssRegions(md) {
  const text = String(md);
  const regions = [];
  const lines = text.split('\n');
  const starts = [];
  for (let i = 0, p = 0; i < lines.length; i++) { starts.push(p); p += lines[i].length + 1; }
  const fenced = fencedLines(text);
  // Front matter: an opening `---` line, then the block up to the next `---` line.
  let bodyFrom = 0;
  let fmEnd = -1;
  if (/^---\r?$/.test(lines[0] || '')) {
    for (let i = 1; i < lines.length; i++) if (/^---[ \t]*\r?$/.test(lines[i])) { fmEnd = i; break; }
  }
  if (fmEnd > 0) {
    bodyFrom = starts[fmEnd] + lines[fmEnd].length + 1;
    for (let i = 1; i < fmEnd; i++) {
      if (!lines[i].startsWith('style:')) continue;
      const head = lines[i].slice(6).trim();
      if (head.startsWith('|') || head.startsWith('>')) {
        let j = i + 1;
        while (j < fmEnd && (!lines[j].trim() || /^[ \t]/.test(lines[j]))) j++;
        if (j > i + 1) regions.push({ from: starts[i + 1], to: starts[j - 1] + lines[j - 1].length });
      } else if (head) {
        regions.push({ from: starts[i] + lines[i].indexOf(head), to: starts[i] + lines[i].length });
      }
      break;
    }
  }
  const lineAt = (pos) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= pos) lo = mid; else hi = mid - 1; }
    return lo;
  };
  // Inline code on a line: the spans between matching backtick runs, read once per line.
  const codeSpans = new Map();
  const spansOf = (li) => {
    if (codeSpans.has(li)) return codeSpans.get(li);
    const line = lines[li];
    const out = [];
    for (let k = line.indexOf('`'); k >= 0 && k < line.length;) {
      let n = 0;
      while (line[k + n] === '`') n++;
      const close = line.indexOf('`'.repeat(n), k + n);
      if (close < 0) break;
      out.push([k, close + n]);
      k = line.indexOf('`', close + n);
    }
    codeSpans.set(li, out);
    return out;
  };
  const inCode = (pos) => {
    const li = lineAt(pos);
    const col = pos - starts[li];
    const spans = spansOf(li);
    let lo = 0;
    let hi = spans.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (spans[mid][1] <= col) lo = mid + 1;
      else if (spans[mid][0] >= col) hi = mid - 1;
      else return true;
    }
    return false;
  };
  const live = (pos) => pos >= bodyFrom && !fenced[lineAt(pos)] && !inCode(pos);
  // `<style>` bodies and `style` attributes, read by the shared markup reader (lib/core/html-ref-reader.js, the one the
  // security spine reads with), never a private tag scan.
  for (const tag of scanHtml(text).tags) {
    if (tag.closing || tag.from < bodyFrom || !live(tag.from)) continue;
    if (tag.name === 'style' && tag.body) regions.push({ from: tag.body[0], to: tag.body[1] });
    for (const at of tag.attrs || []) if (at.name === 'style' && at.vTo > at.vFrom) regions.push({ from: at.vFrom, to: at.vTo });
  }
  return regions.sort((a, b) => a.from - b.from);
}

/**
 * Migrate a CSS text (`kind: 'css'`) or a deck (`kind: 'deck'`). `pairs` is `[{ old, new }]` with bare names; `splits`
 * is crosswalk SPLITS; `dropped` names tokens with no successor, which are only reported; `rename` / `split` switch
 * either half off. Returns `{ text, renames, splits, dropped }`, each with its offset (`at`) in the ORIGINAL text.
 */
function migrate(text, { kind = 'css', pairs = [], splits = [], dropped = [], rename = true, split = true } = {}) {
  const src = String(text ?? '');
  const map = new Map(rename ? pairs.map((p) => [`--${p.old}`, `--${p.new}`]) : []);
  const regions = kind === 'css' ? [{ from: 0, to: src.length }] : deckCssRegions(src);
  const gone = new Set(dropped.map((d) => `--${d}`));
  const scans = regions.map((r) => ({ r, s: scanCss(src.slice(r.from, r.to), map, split ? splits : [], gone) }));
  const declared = new Set(scans.flatMap(({ s }) => [...s.declares]));
  const edits = [];
  const renames = [];
  const splitSites = [];
  const drops = scans.flatMap(({ r, s }) => s.drops.map((d) => ({ at: r.from + d.at, name: d.name })));
  for (const { r, s } of scans) {
    for (const x of s.renames) {
      renames.push({ at: r.from + x.at, old: x.old, new: x.new });
      edits.push({ from: r.from + x.at, to: r.from + x.end, text: x.new });
    }
    for (const x of s.sites) {
      if (declared.has(x.also)) continue;
      splitSites.push({ at: r.from + x.insertAt, from: x.from, also: x.also, value: x.value });
      edits.push({ from: r.from + x.insertAt, to: r.from + x.insertAt, text: x.text });
    }
  }
  edits.sort((a, b) => a.from - b.from || a.to - b.to);
  let out = '';
  let at = 0;
  for (const e of edits) { out += src.slice(at, e.from) + e.text; at = e.to; }
  out += src.slice(at);
  return { text: out, renames, splits: splitSites, dropped: drops };
}

module.exports = { migrate, scanCss, deckCssRegions };

/**
 * The math plugin's services (contributes.services), for host code that reads a typeset formula without knowing
 * which library drew it (spec/FPM.md §3.5; engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §4).
 *
 *   plainText(html)   the words a marked span says, as one string, or null when the span is a failed typeset.
 *
 * The host marks every formula this plugin draws with `data-feybon-inline="math"` and hands this service the marked
 * element's inner HTML. Fit, trim, read-aloud and the relationship chips read a formula through it, so no code outside
 * this folder knows KaTeX's class names or the shape of its error render.
 *
 * WHAT IT READS. KaTeX writes a formula twice: a visual half (one `<span>` per glyph box, padded with U+200B) and a
 * MathML mirror (`<math>`), which carries the same symbols as Unicode: `<mi>σ</mi>`, `<mo>⊤</mo>`. The mirror is
 * both what the reader sees and what a screen reader announces, so it is the answer, joined WITHOUT a separator
 * (MathML tokens are character-level, so a space between them reads `X^\top X` as "X ⊤ X"). The `<annotation>` is
 * dropped first: it is the author's TeX source, and a backslash command is not a label. Two shapes are honestly
 * imperfect and kept: an accent reads base-then-mark (`\hat\beta` → `β^`) and a subscript loses its level (`y_i` →
 * `yi`); both are pinned in test/unit/core/relationship.test.js.
 *
 * A FAILED TYPESET IS NOT TEXT. KaTeX renders a parse error as a `katex-error` span holding the source, and an
 * undefined control sequence as the source in the error ink inside the mirror. Every copy of a failed render is the
 * author's source, so this answers null and the caller lets the surrounding prose speak.
 *
 * Only the mirror has no annotation and no `<math>` when a caller set `output: 'html'`, which no shipping path does;
 * then the visual half's text is the answer, which degrades rather than vanishes.
 *
 * Linear in the input on purpose: index scans and one tag strip, no backtracking pattern, because the input is the
 * rendered deck (HARD RULE #22's threat model; relationship.js measured four regex defects on this path).
 */
// U+2061..U+2064 are MathML content KaTeX writes (`\log x` is `log⁡x`), and invisible; U+200B is the visual half's padding.
const INVISIBLE = /[\u2061-\u2064\u200b]/g;
// The error ink: math.render.js hands KaTeX `errorColor: 'var(--warn)'`; KaTeX's own default is #cc0000.
const ERROR_INK = /mathcolor="(?:var\(--warn\)|#cc0000)"/;

/** Every tag removed, linearly: a `<` up to the next `>`. */
const stripTags = (html) => {
  let out = '';
  let at = 0;
  for (let lt = html.indexOf('<'); lt >= 0; lt = html.indexOf('<', at)) {
    out += html.slice(at, lt);
    const gt = html.indexOf('>', lt + 1);
    if (gt < 0) return out;
    at = gt + 1;
  }
  return out + html.slice(at);
};

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (text) => text.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]{2,5}));/gi, (m, d, h, n) => {
  if (n) return Object.hasOwn(ENTITIES, n.toLowerCase()) ? ENTITIES[n.toLowerCase()] : m;
  const cp = d ? Number(d) : Number.parseInt(h, 16);
  return cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff) ? m : String.fromCodePoint(cp);
});

/**
 * Where the tag that opens at `at` ends: its `>`, skipping a quoted attribute value, as an HTML parser does (Chromium
 * reads `<math title="a>b">` as one tag). -1 when it never closes. Linear.
 */
function tagEnd(html, at) {
  for (let i = at + 1; i < html.length; i++) {
    const c = html[i];
    if (c === '>') return i;
    if ((c === '"' || c === "'") && html[i - 1] === '=') {
      const close = html.indexOf(c, i + 1);
      if (close < 0) return -1;
      i = close;
    }
  }
  return -1;
}

/** Each `<name …>…</name>` in order (no nesting of the same name inside, as KaTeX writes it): its bounds and open tag. */
function* elements(html, name) {
  for (let open = html.indexOf(`<${name}`); open >= 0; open = html.indexOf(`<${name}`, open + 1)) {
    if (!/[\s>]/.test(html.charAt(open + name.length + 1))) continue; // `<annotation-xml` is not `<annotation`
    const start = tagEnd(html, open);
    const end = start < 0 ? -1 : html.indexOf(`</${name}>`, start);
    if (end < 0) return;
    yield { at: open, tag: html.slice(open, start + 1), start: start + 1, end, close: end + name.length + 3 };
  }
}
const first = (html, name) => elements(html, name).next().value || null;
// The source annotation, in either quoting style. SEARCHED for, not assumed first: a legal `application/mathml`
// sibling before it would otherwise leave the TeX in the text.
const isTexAnnotation = (tag) => /encoding=(["'])application\/x-tex\1/.test(tag);

/**
 * @param {string} html  one marked span's inner HTML
 * @returns {string | null}
 */
function plainText(html) {
  const s = String(html ?? '');
  // A ParseError: the classed failure has no mirror at all.
  if (s.includes('class="katex-error"')) return null;
  const math = first(s, 'math');
  if (math) {
    const body = s.slice(math.start, math.end);
    if (ERROR_INK.test(body)) return null;
    let bare = '';
    let cursor = 0;
    let tex = '';
    for (const ann of elements(body, 'annotation')) {
      if (!isTexAnnotation(ann.tag)) continue;
      bare += body.slice(cursor, ann.at);
      cursor = ann.close;
      tex ||= decode(body.slice(ann.start, ann.end)).trim();
    }
    bare += body.slice(cursor);
    const chars = decode(stripTags(bare)).replace(INVISIBLE, '').trim();
    return chars || tex || null;
  }
  const visual = decode(stripTags(s)).replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
  return visual || null;
}

const services = (_ctx) => Object.freeze({ plainText });

module.exports = { services };

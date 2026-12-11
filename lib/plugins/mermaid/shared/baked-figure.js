/**
 * lib/plugins/mermaid/shared/baked-figure.js — what a drawn Mermaid diagram carries once it is baked,
 * shared by every path that draws one (HARD RULE #1): the accessible-name floor, the sankey pass and
 * the export's drawing box. The `figure-baked` wrapper is in baked-figure-tag.mjs, kept
 * apart because the browser runtime bundles THIS file and a `--fluid` export inlines that bundle, so
 * a wrapper literal here reached every such file's text.
 *
 * THE NAME FLOOR is applied by the CLI bake (mermaid.bake.js `finishMermaidSvg`) and the browser pass
 * (mermaid.hydrate.js `renderDiagramJob`).
 *
 * Mermaid emits its root as `role="graphics-document document"` with NO name unless the author wrote
 * `accTitle:` / `accDescr:`, so an un-annotated diagram reaches a screen reader as an anonymous
 * graphics document. The floor labels it with the diagram's TYPE, read from the first meaningful line
 * of its source. It is a floor, not a description: `accTitle:` / `accDescr:` remain the right way to
 * say what a diagram MEANS, and Mermaid's own `<title>` / `aria-labelledby` is left alone wherever it
 * exists (semantic-html ADR §17.12).
 *
 * Only the CLI applied it until 2026-10-17, so the live preview and the Studio's exports shipped
 * every such diagram nameless while the CLI's named it
 * (engineering/decisions/2026-10-16-player-as-library-audit.md §11.9).
 *
 * Pure strings, no requires: the browser pass bundles it and the CLI requires it.
 */

// A human name for a Mermaid diagram's TYPE. Unknown keywords fall back to the generic "Diagram"
// rather than a wrong guess.
const MERMAID_KINDS = {
  graph: 'Flowchart', flowchart: 'Flowchart', sequencediagram: 'Sequence diagram',
  classdiagram: 'Class diagram', statediagram: 'State diagram', 'statediagram-v2': 'State diagram',
  erdiagram: 'Entity relationship diagram', journey: 'User journey diagram', gantt: 'Gantt chart',
  pie: 'Pie chart', quadrantchart: 'Quadrant chart', requirementdiagram: 'Requirement diagram',
  gitgraph: 'Git graph', mindmap: 'Mind map', timeline: 'Timeline', sankey: 'Sankey diagram',
  'sankey-beta': 'Sankey diagram', xychart: 'XY chart', 'xychart-beta': 'XY chart',
  block: 'Block diagram', 'block-beta': 'Block diagram', packet: 'Packet diagram',
  architecture: 'Architecture diagram', 'architecture-beta': 'Architecture diagram',
};

const { escapeAttr: escAttr } = require('@laticent/ordito');

// The diagram's type, from the first meaningful line of its source: `%%{init}%%` directives,
// front matter and blank lines are skipped.
function mermaidKindLabel(definition) {
  const lines = String(definition || '').split('\n');
  let inFrontMatter = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    // Mermaid YAML FRONT MATTER is a `---` fenced block, and skipping only the fence
    // lines left the loop reading `title: …` from INSIDE it — which is not a diagram
    // keyword, so every front-mattered diagram fell through to the generic "Diagram".
    // 12 of the repo's own 100 mermaid blocks use front matter, including the baseline
    // gallery's first diagram, which is the artifact §17.12 originally cited as proof
    // this worked. Track the block and skip its BODY, not just its fences.
    if (line === '---') { inFrontMatter = !inFrontMatter; continue; }
    if (inFrontMatter) continue;
    if (!line || line.startsWith('%%')) continue;
    const word = (line.split(/[\s:;{(]/)[0] || '').toLowerCase();
    if (!word) continue;
    return MERMAID_KINDS[word] || 'Diagram';
  }
  return 'Diagram';
}

// The floor applied to an SVG string: `aria-label` on the root, only when the root has no name of its
// own and the diagram carries no `<title>`.
function labelDiagramSvg(svg, definition) {
  const text = String(svg);
  if (/\saria-label(?:ledby)?=/.test(text.slice(0, text.indexOf('>') + 1)) || /<title\b/.test(text)) return text;
  return text.replace(/^(\s*<svg\b)/, `$1 aria-label="${escAttr(mermaidKindLabel(definition))}"`);
}

// A DIAGRAM'S NATURAL SIZE, IN LABELS, stamped on its root as `--mmd-labels-w` / `--mmd-labels-h`: the viewBox width
// and height divided by the font size Mermaid laid it out at (its own `#<id>{…font-size:Npx}` rule). The read article
// floors a re-hosted diagram at 12 px a label from it (lib/transformers/prose-projection.mjs `DIAGRAM_FLOOR_PX`). The
// slide does not read it: a slide's diagram fills its box (mermaid.styles.css § THE FILL; the owner chose fill over
// an upscale cap in labels, 2026-12-08). Both hosts apply it with the label floor. An svg with no id, no usable
// viewBox or no root font size, or one already stamped, comes back unchanged.
// THE STAMP IS WRITTEN AS THE BROWSER WOULD RE-WRITE IT: `name: value;`, declarations joined by one space, the CSSOM's
// serialization of a style attribute. The two hosts touch the root's style at different times: the CLI's worker sets its
// background BEFORE this stamp (shared/render-worker.js), the Studio's export AFTER it (mermaid.figure.mjs `finishRoot`),
// and a style write makes the browser re-serialize the whole attribute. Written compact, the stamp came out
// `--mmd-labels-w:50.977;` from the CLI and `--mmd-labels-w: 50.977; ` from the Studio, and the player-parity spec
// failed on every deck with a diagram (docs/e2e/player-host-parity.spec.ts). In the canonical form a re-write is a no-op.
function stampNaturalSize(svg) {
  const text = String(svg);
  const end = text.indexOf('>');
  const open = text.slice(0, end + 1);
  if (!/^\s*<svg\b/.test(open) || open.includes('--mmd-labels-w')) return text;
  const vb = /\sviewBox="\s*[-+\d.e]+[\s,]+[-+\d.e]+[\s,]+([+\d.e]+)[\s,]+([+\d.e]+)\s*"/.exec(open);
  const id = /\sid="([\w-]+)"/.exec(open);
  const font = id ? new RegExp(`#${id[1]}\\s*\\{[^}]*?font-size:\\s*([\\d.]+)px`).exec(text) : null;
  const w = vb ? Number(vb[1]) : 0;
  const h = vb ? Number(vb[2]) : 0;
  const px = font ? Number(font[1]) : 0;
  if (!(w > 0 && h > 0 && px > 0)) return text;
  const vars = `--mmd-labels-w: ${+(w / px).toFixed(3)}; --mmd-labels-h: ${+(h / px).toFixed(3)};`;
  // Ahead of the root's own declarations, one space between; an empty style takes the stamp alone.
  const stamped = /\sstyle="/.test(open)
    ? open.replace(/\sstyle="/, ` style="${vars} `).replace(` style="${vars} "`, ` style="${vars}"`)
    : open.replace(/^(\s*<svg\b)/, `$1 style="${vars}"`);
  return stamped + text.slice(end + 1);
}

// THE GANTT AXIS PASS, applied by both hosts (mermaid.bake.js, mermaid.hydrate.js) so they write the same bytes. Mermaid
// spaces a gantt's ticks by the chart's span, not by its label format, and draws each label at the diagram's size with no
// check that it fits. Two results read badly on a slide (audit deck and checker, 2026-12-08; main too):
//   - a format coarser than the ticks repeats itself: `axisFormat %b` on weekly ticks printed "Jan Jan Jan Jan Feb";
//   - labels wider than their spacing run together: `%B %Y` on monthly ticks, or a long roadmap's dates.
// So, along each axis in order, a label equal to the one before it is blanked, and then a label that would overlap the
// last one kept is blanked. The ticks and their gridlines stay; only the words thin out. Widths are estimated at 0.6 of
// the diagram's font size a character (wider than Outfit's average, so the estimate errs toward space), plus one
// character of gap. Gated on the gantt role; any other svg, or one without a root font size, comes back unchanged.
// Plain string scanning, no regex: the tick markup is d3's fixed `<g class="tick" … transform="translate(x,0)">…<text …>`.
const GANTT_CHAR_EM = 0.6;
function rootFontPx(text) {
  const idAt = text.indexOf(' id="');
  if (idAt < 0 || idAt > text.indexOf('>')) return 0;
  const id = text.slice(idAt + 5, text.indexOf('"', idAt + 5));
  const rule = text.indexOf(`#${id}{`);
  if (rule < 0) return 0;
  const body = text.slice(rule, text.indexOf('}', rule));
  const fs = body.indexOf('font-size:');
  return fs < 0 ? 0 : Number.parseFloat(body.slice(fs + 'font-size:'.length));
}
function finishGanttAxis(svg) {
  const text = String(svg);
  const open = text.slice(0, text.indexOf('>') + 1);
  if (!open.includes('aria-roledescription="gantt"')) return text;
  const px = rootFontPx(text);
  if (!(px > 0)) return text;
  const ticks = [];
  for (let at = text.indexOf('<g class="tick"'); at >= 0; at = text.indexOf('<g class="tick"', at + 1)) {
    const tag = text.slice(at, text.indexOf('>', at));
    const tr = tag.indexOf('translate(');
    const textOpen = text.indexOf('<text', at);
    const groupEnd = text.indexOf('</g>', at);
    if (tr < 0 || textOpen < 0 || textOpen > groupEnd) continue;
    const start = text.indexOf('>', textOpen) + 1;
    const end = text.indexOf('</text>', start);
    ticks.push({ x: Number.parseFloat(tag.slice(tr + 'translate('.length)), start, end, label: text.slice(start, end) });
  }
  const blank = new Set();
  let prev = null;
  let kept = null;
  for (const t of ticks) {
    if (prev && t.x < prev.x) kept = null; // a second axis starts again at the left
    const width = (t.label.length + 1) * GANTT_CHAR_EM * px;
    if (!t.label || (prev && t.label === prev.label)) blank.add(t);
    else if (kept && t.x - kept.x < (kept.width + width) / 2) blank.add(t);
    else kept = { x: t.x, width };
    prev = t;
  }
  if (!blank.size) return text;
  let out = '';
  let from = 0;
  for (const t of ticks) {
    if (!blank.has(t)) continue;
    out += text.slice(from, t.start);
    from = t.end;
  }
  return out + text.slice(from);
}

// THE SANKEY PASS, applied by both hosts (mermaid.bake.js, mermaid.hydrate.js) so they write the same bytes.
// Gated on sankey's `<g class="links"` marker: no other family draws one, so no other family's svg is touched.
//
// 1. A NODE'S LABEL ON ONE LINE. Mermaid (11.14) writes each sankey node's `<text>` as the name, a literal
// newline, and the outbound value. SVG renders that newline as a space, but the CLI's bake splices the svg
// into the deck source before markdown-it parses it, and markdown-it reads `\n\n` in it as a paragraph
// break: `<text>Wages<p>750</text>`, invalid SVG and run-together labels (since #1385;
// decisions/2026-08-05-bake-before-render-ordering.md).
//
// 2. LABELS PAINT OVER THE BANDS. Mermaid appends `g.node-labels` BEFORE `g.links`, so every band covers the
// labels it crosses, and it draws each band with an inline `mix-blend-mode: multiply` to keep that legible.
// Multiply darkens toward the canvas, so on a dark deck every band went near-black on near-black: the flows,
// the whole point of a sankey, disappeared. Moving the labels after the bands keeps every label on top, and
// lets the bands drop multiply for plain paint (mermaid.styles.css § SANKEY sets `normal`). The
// inline style is removed here because an inline declaration beats any selector short of `!important`.
//
// 3. A BAND NAMES ITS SOURCE BAR'S CATEGORY. Mermaid fills bars and bands with hard-coded Tableau-10 hexes.
// The sheet recolors bar n (paint order) by position, cat (n−1) mod 8 + 1, for the first ten bars, as on
// every diagram. Each band gets class `lattice-cat-N`, its SOURCE bar's category, found by GEOMETRY: a band's
// path starts at `M<x>,<y>` on its source's right edge, inside that bar's height. Geometry, not color, so it
// holds for every `sankey.linkColor` (`gradient`, `source`, `target` or a hex, where the band has no gradient)
// and past ten bars, where Tableau's fills repeat. A plain class, not a `data-lattice-*` attribute: it is a
// style hook only, and a bake that writes a host-looking attribute must register it
// (lib/plugins/author-markup.js `BAKE_WRITTEN`). A band from a bar past the tenth stays unclassed; the
// sheet's fallback paints it `--cat-1-pale`, so no Tableau hex reaches a slide.
//
// 4. A GAP BETWEEN BANDS. Bands from one bar are the same color and start edge to edge, so they fused into one
// block until they diverged. Every band's `stroke-width` is trimmed (`SANKEY_GAP`, below), leaving the canvas
// showing between neighbors. The pass marks the band group `links lattice-sankey` when done, so it runs once.
const ATTR = /\s([\w:-]+)="([^"]*)"/g;
const attrsOf = (tag) => Object.fromEntries([...tag.matchAll(ATTR)].map((m) => [m[1], m[2]]));
// Each `<name …>` opening tag in `text` from `from` on, as [start, end) slices; string search, no backtracking.
function* tagsNamed(text, name, from = 0, until = text.length) {
  for (let at = text.indexOf(`<${name}`, from); at !== -1 && at < until; at = text.indexOf(`<${name}`, at + 1)) {
    const end = text.indexOf('>', at);
    if (end === -1 || end > until) return;
    yield [at, end + 1];
  }
}

// The gap between neighboring bands, so a bar's outflows read as separate flows instead of one block (owner
// review, #3988): each band loses SANKEY_GAP viewBox units (Mermaid's sankey is 600 wide), or SANKEY_GAP_SHARE of
// its own width when that is less. A band of 13.3 units or more loses the full 2 units; a thinner one loses 15%,
// so small flows keep their proportions to each other and no two values collapse to one width.
const SANKEY_GAP = 2;
const SANKEY_GAP_SHARE = 0.15;
function finishSankeySvg(svg) {
  let text = String(svg);
  if (!text.includes('<g class="links"')) return text;
  text = text.replace(/(<text\b[^>]*>)([\s\S]*?)(<\/text>)/g, (_m, open, inner, close) => `${open}${inner.replace(/\s*\n\s*/g, ' ').trim()}${close}`);
  // Labels after the bands. `g.node-labels` holds only `<text>`, so its first `</g>` closes it.
  const from = text.indexOf('<g class="node-labels"');
  const shut = text.lastIndexOf('</svg>');
  if (from !== -1 && from < text.indexOf('<g class="links"')) {
    const to = text.indexOf('</g>', from) + 4;
    text = text.slice(0, from) + text.slice(to, shut) + text.slice(from, to) + text.slice(shut);
  }
  text = text.replaceAll('<g class="link" style="mix-blend-mode: multiply;">', '<g class="link">');
  const bars = [];
  for (const [at, end] of tagsNamed(text, 'g class="node"')) {
    const rect = tagsNamed(text, 'rect', end).next().value;
    if (!rect) break;
    const g = attrsOf(text.slice(at, end));
    const r = attrsOf(text.slice(rect[0], rect[1]));
    const top = Number(g.y);
    bars.push({ right: Number(g.x) + Number(r.width), top, bottom: top + Number(r.height), cat: bars.length < 10 ? (bars.length % 8) + 1 : 0 });
  }
  let out = '';
  let last = 0;
  for (const [at, end] of tagsNamed(text, 'g class="link"')) {
    const path = tagsNamed(text, 'path', end).next().value;
    const d = path ? String(attrsOf(text.slice(path[0], path[1])).d) : '';
    if (d[0] !== 'M') continue;
    const comma = d.indexOf(',');
    const x = Number.parseFloat(d.slice(1, comma));
    const y = Number.parseFloat(d.slice(comma + 1));
    const bar = bars.find((b) => Math.abs(b.right - x) < 0.01 && y >= b.top - 0.01 && y <= b.bottom + 0.01);
    if (bar?.cat) {
      out += `${text.slice(last, at)}<g class="link lattice-cat-${bar.cat}"`;
      last = at + '<g class="link"'.length;
    }
    const w = Number(attrsOf(text.slice(path[0], path[1]))['stroke-width']);
    const sw = text.indexOf(' stroke-width="', path[0]);
    if (w > 0 && sw !== -1 && sw < path[1]) {
      out += text.slice(last, sw);
      out += ` stroke-width="${+(w - Math.min(SANKEY_GAP, w * SANKEY_GAP_SHARE)).toFixed(3)}"`;
      last = text.indexOf('"', sw + 15) + 1;
    }
  }
  // The done mark: the gate above reads `<g class="links"` exactly, so a second pass returns at once.
  return (out + text.slice(last)).replace('<g class="links"', '<g class="links lattice-sankey"');
}

// A PIE'S KEY ROWS FIT ITS TEXT. Mermaid's pie renderer stacks the key on a fixed 22-unit row (an 18-unit
// swatch and 4 of spacing) whatever `pieLegendTextSize` is, so once the design voice hands it the slide's own body size
// (#3829: 42.3 px on a square deck, 47 on a story) the rows print on top of each other. This re-spaces the default
// right-hand key from the size the svg itself declares: a row of 1.2 lines, a swatch of 0.75 of the text and a gap of a
// quarter, the text centered on the swatch, and the viewBox widened by what the swatch and gap grew and, when the taller key overruns the
// pie's box, heightened evenly above and below so no row is clipped. Mermaid's own centering formula is kept (row i at
// i·pitch − pitch·n/2 about the pie's center). A key that already fits returns the svg unchanged, byte for byte; a key
// in any other layout (Mermaid's top, bottom, left or center, whose x is not right of the pie) is left alone. Both hosts apply it beside `finishSankeySvg`,
// to differently serialized strings: the CLI worker's XML serializer writes the empty swatch `<rect …/>`, Mermaid's own
// string (the Studio's) writes it `<rect …></rect>`. The row pattern reads either and writes back the form it found: it
// read only `/>`, so the Studio's key kept the 22-unit rows (player-host-parity, `a11y`).
const PIE_ROW = 22;
const PIE_SWATCH = 18;
const PIE_GAP = 4;
function spacePieLegend(svg) {
  const text = String(svg);
  if (!text.includes('aria-roledescription="pie"')) return text;
  // The key's rule, sliced first, so each pattern below reads a bounded string.
  const at = text.indexOf('.legend text{');
  const rule = at < 0 ? '' : text.slice(at, text.indexOf('}', at) + 1);
  const size = /font-size:([\d.]+)px/.exec(rule.replace(/font-size:\s+/g, 'font-size:'));
  const key = size ? Number(size[1]) : 0;
  const pitch = Math.max(PIE_ROW, Math.ceil(key * 1.2));
  const swatch = Math.max(PIE_SWATCH, Math.round(key * 0.75));
  const gap = Math.max(PIE_GAP, Math.floor(key * 0.25));
  if (pitch === PIE_ROW && swatch === PIE_SWATCH && gap === PIE_GAP) return text;
  const row = /<g class="legend" transform="translate\(([-\d.]+),\s*([-\d.]+)\)"><rect width="18" height="18"([^>]*?)(\/>|><\/rect>)<text x="22" y="14">/g;
  const rows = [...text.matchAll(row)];
  const n = rows.length;
  // Mermaid's right-hand layout only: one column right of the pie's center, each row PIE_ROW below the last, centered.
  if (!n || Number(rows[0][1]) <= 0 || rows.some((m, i) => m[1] !== rows[0][1] || Number(m[2]) !== i * PIE_ROW - (PIE_ROW * n) / 2)) return text;
  const baseline = Math.round((swatch / 2 + key * 0.35) * 10) / 10;
  let i = 0;
  let out = text.replace(row, (_m, x, _y, rest, close) => {
    const y = i++ * pitch - (pitch * n) / 2;
    return `<g class="legend" transform="translate(${x},${y})"><rect width="${swatch}" height="${swatch}"${rest}${close}<text x="${swatch + gap}" y="${baseline}">`;
  });
  const grow = swatch - PIE_SWATCH + gap - PIE_GAP;
  // The key spans -pitch·n/2 to the last row's swatch (or text) bottom about the pie's center, which Mermaid puts at
  // half the viewBox height. Past that half on either side, grow the box by the overrun at both ends.
  const half = (pitch * n) / 2;
  const reach = Math.max(half, half - pitch + Math.max(swatch, baseline + key * 0.25));
  if (grow > 0 || reach > 0) {
    // The root tag only: its viewBox width and its `max-width`.
    const end = out.indexOf('>') + 1;
    const root = out
      .slice(0, end)
      .replace(/viewBox="([^"]*)"/, (_m, box) => {
        const v = box.split(' ').map(Number);
        if (v.length !== 4) return `viewBox="${box}"`;
        const over = Math.max(0, Math.ceil(reach + PIE_GAP - v[3] / 2));
        return `viewBox="${v[0]} ${v[1] - over} ${v[2] + grow} ${v[3] + 2 * over}"`;
      })
      .replace(/max-width: ?([\d.]+)px/, (_m, w) => `max-width: ${Number(w) + grow}px`);
    out = root + out.slice(end);
  }
  return out;
}

/**
 * THE WIDTH AN EXPORT DRAWS A DIAGRAM AT, in CSS px. Mermaid sizes several families from the box it
 * draws in (a Gantt spans it; an xychart's labels are measured inside an svg scaled to it). The CLI's
 * worker (render-worker.js) draws in its page's `#container`: Puppeteer's default 800 px viewport less
 * the body's 8 px margins, which every CLI PDF and player has used. Named here so the browser pass
 * draws an export render in the same box (mermaid.hydrate.js), and the worker states it rather than
 * inheriting it. The live preview draws in the slide and is not affected.
 */
const DIAGRAM_STAGE_WIDTH = 784;

/**
 * WHERE THAT BOX SITS ON ITS PAGE, in CSS px from the top-left corner: the bare page's 8 px body margin puts the CLI worker's
 * `#container` at (8, 8). Mermaid measures an xychart's labels with `getBoundingClientRect`, in page coordinates, then divides
 * by the svg's scale, so a box at (0, 0) rounds those widths differently in the last place: the Studio's stage sat at the
 * corner, and every xychart position in its export came out a few millionths off the CLI's (player-host-parity,
 * `xychart-narration`). The browser pass's export stage takes this offset, and the worker states it as its body margin rather
 * than inheriting it.
 */
const DIAGRAM_STAGE_OFFSET = 8;

/**
 * THE TEXT STYLES A BARE PAGE GIVES THE CLI WORKER'S `#container`, for the browser pass's export stage
 * (mermaid.hydrate.js `exportStage`), which writes its own box AFTER this so those declarations win.
 * `all: initial` resets every property but `direction` (the spec leaves it out of `all`), so that one is
 * named. One shorthand rather than a list of the inherited text properties: the list cost about 250 bytes
 * gzipped in the viewer runtime, which the engine's byte budget counts, and measured the same in Chromium.
 */
const STAGE_TEXT_RESET = 'all:initial;direction:ltr;display:block;';

module.exports = { MERMAID_KINDS, mermaidKindLabel, labelDiagramSvg, stampNaturalSize, finishSankeySvg, finishGanttAxis, spacePieLegend, DIAGRAM_STAGE_WIDTH, DIAGRAM_STAGE_OFFSET, STAGE_TEXT_RESET };

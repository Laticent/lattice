// What a drawn Mermaid diagram carries once baked (lib/plugins/mermaid/shared/baked-figure.js), shared
// by the CLI bake, the browser pass and the Studio's Webpage export so the two hosts' files match byte
// for byte (engineering/decisions/2026-10-16-player-as-library-audit.md §11.9).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  mermaidKindLabel, labelDiagramSvg, finishSankeySvg, DIAGRAM_STAGE_WIDTH, DIAGRAM_STAGE_OFFSET, STAGE_TEXT_RESET,
} = require('../../../lib/plugins/mermaid/shared/baked-figure.js');
const { bakedFigureOpenTag, stampFigureIndex } = require('../../../lib/plugins/mermaid/shared/baked-figure-tag.mjs');

const ROOT = path.join(__dirname, '..', '..', '..');

test('the name floor reads the type off the first meaningful line, past directives and front matter', () => {
  assert.equal(mermaidKindLabel('pie showData\n  "a" : 1'), 'Pie chart');
  assert.equal(mermaidKindLabel('%%{init: {"theme":"base"}}%%\nflowchart LR\n  A --> B'), 'Flowchart');
  assert.equal(mermaidKindLabel('---\ntitle: Orders\n---\nsequenceDiagram\n  A->>B: hi'), 'Sequence diagram');
  assert.equal(mermaidKindLabel('notAType\n'), 'Diagram');
});

test('the floor labels a nameless root and leaves a named or titled one alone', () => {
  assert.equal(labelDiagramSvg('<svg id="x"><g/></svg>', 'pie\n'), '<svg aria-label="Pie chart" id="x"><g/></svg>');
  const named = '<svg aria-labelledby="t" id="x"><g/></svg>';
  assert.equal(labelDiagramSvg(named, 'pie\n'), named);
  const titled = '<svg id="x"><title>Mine</title></svg>';
  assert.equal(labelDiagramSvg(titled, 'pie\n'), titled);
});

test('a sankey label goes on one line; no other family is touched', () => {
  const sankey = '<svg><g class="links"></g><text x="1">Wages\n550</text></svg>';
  assert.equal(finishSankeySvg(sankey), '<svg><g class="links lattice-sankey"></g><text x="1">Wages 550</text></svg>');
  const flow = '<svg><text>a\nb</text></svg>';
  assert.equal(finishSankeySvg(flow), flow);
});

test('the figure-baked wrapper is the CLI shape, index right after the class', () => {
  assert.equal(bakedFigureOpenTag({ name: 'mermaid' }), '<div class="mermaid-svg" data-lattice-figure="mermaid">');
  assert.equal(
    bakedFigureOpenTag({ name: 'mermaid', pinned: true, idx: 2 }),
    '<div class="mermaid-svg" data-mmd-idx="2" data-lattice-figure="mermaid" data-author-theme="1">',
  );
  assert.equal(stampFigureIndex('<div class="mermaid-svg" data-lattice-figure="mermaid"><svg/></div>', 0), '<div class="mermaid-svg" data-mmd-idx="0" data-lattice-figure="mermaid"><svg/></div>');
});

// The Studio's export bakes a live figure through the plugin's `figure` role (spec/LPM.md §4.9): the CLI's wrapper, pinned when the
// author's own directive pins Mermaid's theme, and the root finished as the CLI's worker finishes it.
test('figure: the wrapper the CLI writes, and the root finished as the worker finishes it', () => {
  const { figure } = require('../../../lib/plugins/mermaid/mermaid.figure.mjs');
  assert.equal(figure.openTag({ source: 'flowchart LR\n A --> B', idx: 3 }), '<div class="mermaid-svg" data-mmd-idx="3" data-lattice-figure="mermaid">');
  assert.equal(figure.openTag({ source: "%%{init: {'theme':'forest'}}%%\nflowchart LR\n A", idx: 0 }), '<div class="mermaid-svg" data-mmd-idx="0" data-lattice-figure="mermaid" data-author-theme="1">');
  const calls = [];
  const svg = { style: {}, setAttributeNS: (...a) => calls.push(a) };
  figure.finishRoot(svg);
  assert.equal(svg.style.backgroundColor, 'transparent');
  assert.deepEqual(calls, [['http://www.w3.org/2000/xmlns/', 'xmlns:xlink', 'http://www.w3.org/1999/xlink']]);
});

// The arm that fails if one path stops sharing. Each consumer must take the piece from this module,
// not keep a copy: the browser pass for the floor, the collapse and the stage width; the CLI bake for
// all three string pieces; the worker for the width; the Studio's export for the wrapper.
test('every path takes these pieces from the one module', () => {
  const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const hydrate = read('lib/plugins/mermaid/mermaid.hydrate.js');
  assert.match(hydrate, /stampNaturalSize\(labelDiagramSvg\(finishGanttAxis\(spacePieLegend\(finishSankeySvg\(result\.svg\)\)\), source\)\)/);
  assert.match(hydrate, /width:\$\{DIAGRAM_STAGE_WIDTH\}px/);
  const bake = read('lib/plugins/mermaid/mermaid.bake.js');
  assert.match(bake, /svg = finishGanttAxis\(spacePieLegend\(finishSankeySvg\(svg\)\)\);/);
  assert.match(bake, /svg = stampNaturalSize\(labelDiagramSvg\(svg, definition\)\);/);
  assert.match(bake, /bakedFigureOpenTag\(\{ name: ctx\.name/);
  assert.doesNotMatch(bake, /const MERMAID_KINDS/, 'the kind table lives in baked-figure.js only');
  assert.match(read('lib/plugins/mermaid/shared/render-worker.js'), /body\{margin:\$\{DIAGRAM_STAGE_OFFSET\}px\}#container\{width:\$\{DIAGRAM_STAGE_WIDTH\}px\}/);
  // The Studio's export takes the wrapper through the plugin's `figure` (lib/plugins/figures.generated.mjs), never by name.
  assert.match(read('lib/plugins/mermaid/mermaid.figure.mjs'), /openTag: \(\{ source, idx \}\) => bakedFigureOpenTag\(\{ name: 'mermaid'/);
  assert.match(read('lib/plugins/figures.generated.mjs'), /import \{ figure as figure\d+ \} from '\.\/mermaid\/mermaid\.figure\.mjs';/);
  assert.match(read('docs/src/components/studio/export/deck-export.js'), /plugin\.openTag\(\{ source: pre\.textContent \|\| '', idx \}\)/);
  assert.equal(DIAGRAM_STAGE_WIDTH, 784, 'the box the CLI has always drawn in: 800 px viewport less 8 px margins');
  // Where it sits, too: an xychart measures its labels in page coordinates, so a box at the corner rounded them a few
  // millionths off the CLI's (player-host-parity, `xychart-narration`).
  assert.equal(DIAGRAM_STAGE_OFFSET, 8, 'the CLI page\'s default body margin');
});

test('the export stage starts from a bare page\'s text styles, and keeps its own box (followups.d/2739-p9)', () => {
  // `all` leaves `direction` out by spec, so it is named; `display` goes back to the stage's block box.
  assert.equal(STAGE_TEXT_RESET, 'all:initial;direction:ltr;display:block;');
  const hydrate = fs.readFileSync(path.join(ROOT, 'lib/plugins/mermaid/mermaid.hydrate.js'), 'utf8');
  assert.match(hydrate, /cssText = `\$\{STAGE_TEXT_RESET\}position:absolute;left:\$\{DIAGRAM_STAGE_OFFSET\}px;top:\$\{DIAGRAM_STAGE_OFFSET\}px;width:\$\{DIAGRAM_STAGE_WIDTH\}px;visibility:hidden;pointer-events:none;`/, 'the reset comes first, so the stage\'s own box and hiding win');
});

test.describe('spacePieLegend: a pie\'s key rows fit the text the design voice hands it (#3829)', () => {
  const { spacePieLegend } = require('../../../lib/plugins/mermaid/shared/baked-figure');
  // Mermaid 11.14's right-hand key, as it writes it: 22-unit rows, an 18-unit swatch, text at (22, 14).
  const pie = (px, n = 4, layout = (i) => `216,${i * 22 - (22 * n) / 2}`) => `<svg aria-roledescription="pie" viewBox="0 0 700 450" style="max-width: 700px;"><style>.legend text{fill:#000;font-size:${px}px;}</style>${
    Array.from({ length: n }, (_, i) => `<g class="legend" transform="translate(${layout(i)})"><rect width="18" height="18" style="fill: red;"/><text x="22" y="14">K${i}</text></g>`).join('')}</svg>`;
  const rowsOf = (svg) => [...svg.matchAll(/translate\(([-\d.]+),([-\d.]+)\)"><rect width="([\d.]+)"/g)].map((m) => ({ y: Number(m[2]), swatch: Number(m[3]) }));

  // THE TWO HOSTS SERIALIZE THE KEY DIFFERENTLY. The CLI worker's XMLSerializer writes the empty swatch `<rect …/>`; Mermaid's
  // own string, which the Studio's export passes on, writes `<rect …></rect>`. Both must be re-spaced the same, each keeping
  // its own closer: the pattern read only `/>`, so the Studio's a11y key kept the 22-unit rows (player-host-parity, `a11y`).
  test('a key in Mermaid\'s HTML form is re-spaced exactly as the XML form, each keeping its own closer', () => {
    const xml = pie(21.4, 5);
    const html = xml.replaceAll('style="fill: red;"/>', 'style="fill: red;"></rect>');
    assert.notEqual(html, xml);
    const outXml = spacePieLegend(xml);
    const outHtml = spacePieLegend(html);
    assert.notEqual(outHtml, html, 'the HTML form is re-spaced, not passed through');
    assert.equal(outHtml.replaceAll('></rect>', '/>'), outXml);
    assert.match(outXml, /style="fill: red;"\/><text/);
    assert.match(outHtml, /style="fill: red;"><\/rect><text/);
  });
  test('a key that fits Mermaid\'s row is left byte for byte', () => {
    for (const px of [14, 16, 18]) assert.equal(spacePieLegend(pie(px)), pie(px), `${px}px`);
  });
  test('a large key gets rows a line and a fifth apart, centered as Mermaid centers them, and no overlap', () => {
    const out = spacePieLegend(pie(42.3));
    const rows = rowsOf(out);
    const pitch = Math.ceil(42.3 * 1.2);
    assert.deepEqual(rows.map((r) => r.y), [0, 1, 2, 3].map((i) => i * pitch - (pitch * 4) / 2));
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i].y - rows[i - 1].y >= 42.3, 'a row is at least the text tall');
    assert.equal(rows[0].swatch, Math.round(42.3 * 0.75));
  });
  test('the viewBox and max-width widen by what the swatch and gap grew', () => {
    const out = spacePieLegend(pie(42.3));
    const grow = Math.round(42.3 * 0.75) - 18 + Math.floor(42.3 * 0.25) - 4;
    assert.match(out, new RegExp(`viewBox="0 0 ${700 + grow} 450"`));
    assert.match(out, new RegExp(`max-width: ${700 + grow}px`));
  });
  test('a long key stays inside the viewBox: the box grows evenly above and below (the checker\'s finding)', () => {
    for (const [px, n] of [[42.3, 9], [47, 8], [21.4, 18]]) {
      const out = spacePieLegend(pie(px, n));
      const [, y, , h] = /viewBox="([^"]*)"/.exec(out)[1].split(' ').map(Number);
      const rows = rowsOf(out);
      // Rows are relative to the pie's center at half of Mermaid's 450.
      assert.ok(225 + rows[0].y >= y, `${px}px × ${n}: the first row starts inside the box`);
      assert.ok(225 + rows.at(-1).y + px * 1.2 <= y + h, `${px}px × ${n}: the last row ends inside the box`);
      assert.equal(225 - y, y + h - 225, 'grown evenly, so the pie stays centered');
    }
  });
  test('another layout or another diagram is left alone', () => {
    const top = pie(42.3, 4, (i) => `0,${i * 22 + 300}`);
    assert.equal(spacePieLegend(top), top);
    // Mermaid's left and center layouts: one column on the same 22-unit rows, but left of the pie's center.
    const left = pie(42.3, 4, (i) => `-260,${i * 22 - 44}`);
    assert.equal(spacePieLegend(left), left);
    const flow = pie(42.3).replace('aria-roledescription="pie"', 'aria-roledescription="flowchart-v2"');
    assert.equal(spacePieLegend(flow), flow);
  });
});

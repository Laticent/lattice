/**
 * Unit: a Mermaid fence in a PANE lays out for the pane's box, not the host slide's.
 *
 * A 35% side pane on a 16:9 slide is a tall box. A left-to-right flowchart kept wide there
 * shrank to 11.5px labels (34.8px on a full slide); reoriented top-to-bottom it draws them at
 * 19.5px. Two paths decide the direction and both must read the pane:
 *   - the CLI bakes each fence before the engine renders, so it asks the engine
 *     (`paneOrientations`) — pinned here against the orientation `render` stamps;
 *   - the browser runtime reads the stamp off the fence's own `<lat-pane>` (`fenceJob`), lifted
 *     out of the shipped runtime rather than re-implemented.
 */
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const engine = require('../../../lib/engine');
const doors = require('../../../lib/engine/doors.js');
const { reorientMermaidForPortrait } = require('../../../lib/plugins/mermaid/shared/reorient');
const { monthlyGanttTicks } = require('../../../lib/plugins/mermaid/shared/gantt-ticks');

const REPO = path.join(__dirname, '..', '..', '..');
const FLOW = '```mermaid\nflowchart LR\n  A[Intake] --> B[Triage] --> C[Build]\n```';
const DECK = [
  '---', 'theme: indaco', '---', '',
  '## A tall pane.', '', '<!-- @meta{panes=35/65} -->', '<!-- @meta{pane=diagram} -->', '', FLOW, '',
  '<!-- @meta{pane=list} -->', '', '- One', '- Two', '',
  '---', '', '## A wide pane.', '', '<!-- @meta{panes=65/35} -->', '<!-- @meta{pane=diagram} -->', '', FLOW, '',
  '<!-- @meta{pane=list} -->', '', '- One', '',
].join('\n');

/** The orientation `render` stamps on each `<lat-pane>`, in document order (absent = landscape). */
function stamped(src) {
  return [...engine.render(src, '').html.matchAll(/<lat-pane\b[^>]*>/g)]
    .map((m) => (m[0].match(/data-orientation="([^"]+)"/) || [null, 'landscape'])[1]);
}

/** The orientation the CLI gives the fence opening on the line holding `probe`. */
function fenceOrientation(src, probe) {
  const line = src.split('\n').findIndex((l) => l.includes(probe));
  const pane = doors.paneOrientations(engine, src).find((p) => p.lines.some(([a, b]) => line >= a && line < b));
  return pane ? pane.orientation : 'deck';
}

describe('engine.paneOrientations — the CLI\'s answer before it bakes a fence', () => {
  test('matches the orientation render() stamps, on the demo deck and a tall/wide pair', () => {
    for (const src of [DECK, fs.readFileSync(path.join(REPO, 'examples/panes.md'), 'utf8'), fs.readFileSync(path.join(REPO, 'examples/panes-mermaid.md'), 'utf8')]) {
      assert.deepEqual(doors.paneOrientations(engine, src).map((p) => p.orientation), stamped(src));
    }
    assert.equal(fenceOrientation(DECK, '## A tall pane.') , 'deck', 'a masthead line is in no pane');
    const fences = DECK.split('\n').flatMap((l, i) => (l.startsWith('```mermaid') ? [i] : []));
    const at = (line) => doors.paneOrientations(engine, DECK).find((p) => p.lines.some(([a, b]) => line >= a && line < b)).orientation;
    assert.deepEqual(fences.map(at), ['portrait', 'landscape']);
  });

  test('keyed on source lines, so slides the engine adds or text that looks like a marker cannot shift it', () => {
    // The checker's cases. A `_focusSteps` slide rendered three sections from one (until 2026-11-09;
    // it is one slide now, and the case stays as a guard), and a join on slide index gave the wide
    // pane below it the tall pane's orientation; a `<!-- @meta{pane=""} -->`
    // quoted in a code sample or a list item is no marker to the carve, and a marker count read it.
    const focus = ['---', 'theme: indaco', '---', '', '<!-- @meta{focus-steps="a | b | c"} -->', '', '## Steps', '', '- a', '- b', '- c', '',
      '---', '', '## Tall.', '', '<!-- @meta{panes=35/65} -->', '<!-- @meta{pane=list} -->', '', '- x', '', '<!-- @meta{pane=list} -->', '', '- y', '',
      '---', '', '## Wide.', '', '<!-- @meta{panes=65/35} -->', '<!-- @meta{pane=diagram} -->', '', '```mermaid', 'flowchart LR', '  WIDE --> B', '```', '',
      '<!-- @meta{pane=list} -->', '', '- z', ''].join('\n');
    assert.equal(fenceOrientation(focus, 'WIDE'), 'landscape');
    const quoted = ['---', 'theme: indaco', '---', '', '## Wide.', '', '<!-- @meta{panes=65/35} -->', '<!-- @meta{pane=diagram} -->', '',
      '```md', '<!-- @meta{pane=list} -->', '```', '', '- <!-- @meta{pane=list} -->', '', '```mermaid', 'flowchart LR', '  QUOTED --> B', '```', '',
      '<!-- @meta{pane=list} -->', '', '- z', ''].join('\n');
    assert.equal(fenceOrientation(quoted, 'QUOTED'), stamped(quoted)[0]);
  });

  test('a deck with no panes, or one that splits them into slides, answers nothing', () => {
    assert.deepEqual(doors.paneOrientations(engine, '# Just a slide\n'), []);
    assert.deepEqual(doors.paneOrientations(engine, DECK.replace('theme: indaco', 'theme: indaco\nsize: 9:16')), []);
  });
});

describe('runtime fenceJob — the browser reads the pane', () => {
  const RUNTIME_SRC = fs.readFileSync(path.join(REPO, 'lib', 'plugins', 'mermaid', 'mermaid.hydrate.js'), 'utf8');
  const start = RUNTIME_SRC.indexOf('  function fenceJob(preEl) {');
  const end = RUNTIME_SRC.indexOf('\n  }\n', start) + 4;
  const fenceJob = new Function('reorientMermaidForPortrait', 'monthlyGanttTicks', `${RUNTIME_SRC.slice(start, end)}\nreturn fenceJob;`)(reorientMermaidForPortrait, monthlyGanttTicks);

  const job = (html) => {
    const doc = new JSDOM(`<!doctype html><body>${html}</body>`).window.document;
    return fenceJob(doc.querySelector('pre')).source.split('\n')[0];
  };
  const fence = '<pre><code>flowchart LR\n  A --> B</code></pre><div class="mermaid"></div>';

  test('a portrait pane on a landscape slide flows down', () => {
    assert.equal(start > 0 && end > start, true, 'fenceJob must still be in lib/plugins/mermaid/mermaid.hydrate.js');
    assert.equal(job(`<section><lat-pane data-orientation="portrait">${fence}</lat-pane></section>`), 'flowchart TB');
  });
  test('a landscape pane keeps the author\'s direction, and a bare slide reads its section', () => {
    assert.equal(job(`<section><lat-pane>${fence}</lat-pane></section>`), 'flowchart LR');
    assert.equal(job(`<section data-orientation="portrait">${fence}</section>`), 'flowchart TB');
    assert.equal(job(`<section>${fence}</section>`), 'flowchart LR');
  });
});

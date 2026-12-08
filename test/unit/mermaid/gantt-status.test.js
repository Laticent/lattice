// Mermaid gantt bars (mermaid.styles.css § GANTT): every bar takes its SECTION's pale fill and that
// category's edge, and status shows in the outline (done dashed and lighter, active heavier, critical
// thick with bold text). This test runs each selector against the class lists Mermaid 12 emits for every
// status, a linked task and a vert marker (read off real bakes, 2026-12-08), and checks it matches exactly
// the bars and labels it should.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const SHEET = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'lib/plugins/mermaid/mermaid.styles.css'), 'utf8');
const G = '[data-lattice-figure] > :is(svg, #lattice-no-id)[aria-roledescription="gantt"]';

// Mermaid's own class lists: bars (rect) and their labels (text), as a bake writes them.
const BARS = {
  plain0: 'task task0',
  done0: 'task done0',
  active0: 'task active0',
  activeCrit1: 'task activeCrit1',
  doneCrit1: 'task doneCrit1',
  crit2: 'task crit2',
  milestone1: 'task milestone  crit1',
  plain3: 'task task3',
  // A linked task (`click … href`) gets Mermaid's `clickable` after the section digit; an author class does too.
  linkedDone0: 'task done0 clickable',
  linkedPlain0: 'task task0 clickable',
  linkedCrit0: 'task crit0 clickable',
  // A `vert` marker is a line, not a bar, though it carries `task0`.
  vert0: 'task vert  task0',
};
const TEXTS = {
  plain: 'taskText taskText0  width-24.7',
  done: 'taskText taskText0  doneText0 width-33.4',
  active: 'taskText taskText0 activeText0 width-30.9',
  activeCrit: 'taskText taskText1 activeCritText1 critText1 width-22.9',
  doneCrit: 'taskText taskText1  doneCritText1 width-54.1',
  outsideCrit: 'taskTextOutsideLeft taskTextOutside1  critText1 milestoneText',
};
const doc = new JSDOM(`<svg aria-roledescription="gantt">${Object.entries(BARS).map(([id, c]) => `<rect id="${id}" class="${c}"/>`).join('')}${Object.entries(TEXTS).map(([id, c]) => `<text id="${id}" class="${c}"/>`).join('')}</svg>`).window.document;
const hits = (sel) => [...doc.querySelectorAll(sel)].map((e) => e.id);
// A rule's selector, with the id lend dropped so it matches this bare svg.
const local = (rule) => rule.replace(G, 'svg[aria-roledescription="gantt"]');
const ruleFor = (body) => {
  const m = SHEET.split('\n').find((l) => l.startsWith(G) && l.includes(body));
  assert.ok(m, `no gantt rule carries ${body}`);
  return local(m.slice(0, m.indexOf(' {')));
};

test('each bar takes its section\'s pale fill and own edge: section N is cat N+1, milestones included', () => {
  for (let n = 0; n < 4; n++) {
    const body = `{ fill: var(--cat-${n + 1}-texture, var(--cat-${n + 1}-pale)); stroke: var(--cat-${n + 1}-edge); }`;
    const sel = ruleFor(body);
    const want = Object.entries(BARS).filter(([, c]) => !c.includes('vert') && c.split(/\s+/).some((k) => /^(task|done|active|crit|doneCrit|activeCrit)\d$/.test(k) && k.endsWith(String(n)))).map(([id]) => id);
    assert.deepEqual(hits(sel), want, `section ${n}`);
  }
  assert.deepEqual(hits(ruleFor('stroke: var(--cat-2-edge)')), ['activeCrit1', 'doneCrit1', 'milestone1']);
  assert.deepEqual(hits(ruleFor('stroke: var(--cat-1-edge)')), ['plain0', 'done0', 'active0', 'linkedDone0', 'linkedPlain0', 'linkedCrit0'], 'linked bars keep their section; the vert marker is not a bar');
});

test('status is the outline: done dashed and lighter, active heavier, critical thickest', () => {
  assert.deepEqual(hits(ruleFor('{ stroke-dasharray: 5 4; fill-opacity: 0.55; }')), ['done0', 'doneCrit1', 'linkedDone0']);
  assert.deepEqual(hits(ruleFor('{ stroke-width: 2.5; }')), ['active0', 'activeCrit1']);
  assert.deepEqual(hits(ruleFor('{ stroke-width: 4; }')), ['activeCrit1', 'doneCrit1', 'crit2', 'milestone1', 'linkedCrit0']);
  // Critical comes after active in the sheet, so an active critical bar ends on the thick outline.
  assert.ok(SHEET.indexOf('{ stroke-width: 4; }') > SHEET.indexOf('{ stroke-width: 2.5; }'));
});

test('a status outline outranks the section rule, which outranks the base width', () => {
  // Position in the sheet does not decide this: a section rule with more classes than a status rule would
  // keep every bar at the base width (it did: critical bars drew at 1.5). Specificity must order them.
  // The rule as written in the sheet, id lend included, scored by a small calculator for the constructs these
  // rules use: ids, classes, attributes, types, and :is()/:not() (their most specific argument) / :where() (0).
  const written = (body) => SHEET.split('\n').find((l) => l.startsWith(G) && l.includes(body)).split(' {')[0];
  const spec = (sel) => {
    const out = [0, 0, 0];
    const add = (v) => v.forEach((x, i) => { out[i] += x; });
    let i = 0;
    while (i < sel.length) {
      const fn = /^:(is|not|where)\(/.exec(sel.slice(i));
      if (fn) {
        let depth = 1;
        let j = i + fn[0].length;
        while (depth) { if (sel[j] === '(') depth++; else if (sel[j] === ')') depth--; j++; }
        if (fn[1] !== 'where') {
          const args = []; let d = 0; let start = i + fn[0].length;
          for (let k = start; k < j - 1; k++) { if (sel[k] === '(') d++; else if (sel[k] === ')') d--; else if (sel[k] === ',' && !d) { args.push(sel.slice(start, k)); start = k + 1; } }
          args.push(sel.slice(start, j - 1));
          add(args.map((a) => spec(a.trim())).reduce((m, v) => (cmp(v, m) > 0 ? v : m), [0, 0, 0]));
        }
        i = j;
      } else if (sel[i] === '#') { out[0]++; i = skip(sel, i + 1); }
      else if (sel[i] === '.' || sel[i] === ':') { out[1]++; i = skip(sel, i + 1); }
      else if (sel[i] === '[') { out[1]++; i = sel.indexOf(']', i) + 1; }
      else if (/[a-z]/i.test(sel[i])) { out[2]++; i = skip(sel, i); }
      else i++;
    }
    return out;
  };
  const skip = (sel, i) => { while (i < sel.length && /[\w-]/.test(sel[i])) i++; return i; };
  const cmp = (a, b) => { for (let k = 0; k < 3; k++) if (a[k] !== b[k]) return a[k] - b[k]; return 0; };
  const gt = (a, b) => cmp(a, b) > 0;
  assert.deepEqual(spec(':is(svg, #x)[a] rect.t:is(.b, .c):not(.d)'), [1, 4, 1], 'the calculator itself');
  const base = spec(written('{ stroke-width: 1.5; }'));
  const section = spec(written('stroke: var(--cat-1-edge)'));
  for (const status of ['{ stroke-dasharray: 5 4; fill-opacity: 0.55; }', '{ stroke-width: 2.5; }', '{ stroke-width: 4; }']) {
    assert.ok(gt(spec(written(status)), section), `${status} must outrank the section rule`);
  }
  assert.ok(gt(section, base), 'the section rule must outrank the base width');
});

test('a status label on a bar takes the pale-tier ink; a critical label is bold; an outside label keeps the canvas ink', () => {
  assert.deepEqual(hits(ruleFor('{ fill: var(--on-cat-pale) !important; }')), ['done', 'active', 'activeCrit', 'doneCrit', 'outsideCrit']);
  assert.deepEqual(hits(ruleFor('{ font-weight: 700; }')), ['activeCrit', 'doneCrit', 'outsideCrit']);
  assert.deepEqual(hits(ruleFor('{ fill: var(--text-heading) !important; }')), ['outsideCrit']);
});

test('the id lend survives the minifier: no rule leads with the :is() that carries it', () => {
  // A leading `:is(svg, #lattice-no-id)` is expanded by the minifier into a plain `svg` arm, which Mermaid's
  // `#id .active0` rules then beat (the bars went back to status solids). Every gantt rule leads with the
  // figure wrapper instead, so the lend stays one compound.
  const rules = SHEET.split('\n').filter((l) => l.includes('[aria-roledescription="gantt"]') && l.includes(' { '));
  assert.ok(rules.length >= 10);
  for (const r of rules) if (!r.includes('svg:not')) assert.ok(r.startsWith(G), r.slice(0, 80));
});

test('a vert marker keeps the neutral diagram stroke, not Mermaid\'s navy', () => {
  // Gantt left the shared `--mermaid-stroke` outline rule, so without its own rule a `vert` line fell back to
  // Mermaid's `vertLineColor` navy, about 1.2:1 on a dark canvas.
  assert.deepEqual(hits(ruleFor('{ stroke: var(--mermaid-stroke); }')), ['vert0']);
});

test('no gantt bar keeps a status solid or the shared outline', () => {
  assert.doesNotMatch(SHEET, /--on-mark/, 'bar text no longer reads the status-solid ink');
  // The shared outline rule (`--mermaid-stroke !important`) would beat the section edge; gantt is excluded from it.
  assert.match(SHEET, /:where\(svg:not\(\[aria-roledescription="gantt"\]\)\) rect\.task \{/);
  assert.doesNotMatch(SHEET, /:is\(section, figure\) rect\.task0, :is\(section, figure\) rect\.task1/);
  for (const line of SHEET.split('\n').filter((l) => l.startsWith(G))) assert.doesNotMatch(line, /#[0-9a-f]{3,8}\b/i, 'tokens only, never a hex');
});

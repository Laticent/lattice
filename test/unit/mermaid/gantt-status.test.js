// Mermaid gantt bars (mermaid.styles.css § GANTT): every bar takes its SECTION's pale fill and that
// category's edge, and status shows in the outline (done dashed and lighter, active heavier, critical
// thick with bold text). The rules select by class STEM, so this test runs each selector against the
// class lists Mermaid 12 emits for every status (read off a real bake, 2026-12-08) and checks it matches
// exactly the bars and labels it should.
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
    const body = `{ fill: var(--cat-${n + 1}-texture, var(--cat-${n + 1}-pale)); stroke: var(--cat-${n + 1}-edge); stroke-width: 1.5; }`;
    const sel = ruleFor(body);
    const want = Object.entries(BARS).filter(([, c]) => c.endsWith(String(n))).map(([id]) => id);
    assert.deepEqual(hits(sel), want, `section ${n}`);
  }
  assert.deepEqual(hits(ruleFor('stroke: var(--cat-2-edge)')), ['activeCrit1', 'doneCrit1', 'milestone1']);
});

test('status is the outline: done dashed and lighter, active heavier, critical thickest', () => {
  assert.deepEqual(hits(ruleFor('{ stroke-dasharray: 5 4; fill-opacity: 0.55; }')), ['done0', 'doneCrit1']);
  assert.deepEqual(hits(ruleFor('{ stroke-width: 2.5; }')), ['active0', 'activeCrit1']);
  assert.deepEqual(hits(ruleFor('{ stroke-width: 4; }')), ['activeCrit1', 'doneCrit1', 'crit2', 'milestone1']);
  // Critical comes after active in the sheet, so an active critical bar ends on the thick outline.
  assert.ok(SHEET.indexOf('{ stroke-width: 4; }') > SHEET.indexOf('{ stroke-width: 2.5; }'));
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

test('no gantt bar keeps a status solid or the shared outline', () => {
  assert.doesNotMatch(SHEET, /--on-mark/, 'bar text no longer reads the status-solid ink');
  // The shared outline rule (`--mermaid-stroke !important`) would beat the section edge; gantt is excluded from it.
  assert.match(SHEET, /:where\(svg:not\(\[aria-roledescription="gantt"\]\)\) rect\.task \{/);
  assert.doesNotMatch(SHEET, /:is\(section, figure\) rect\.task0, :is\(section, figure\) rect\.task1/);
  for (const line of SHEET.split('\n').filter((l) => l.startsWith(G))) assert.doesNotMatch(line, /#[0-9a-f]{3,8}\b/i, 'tokens only, never a hex');
});

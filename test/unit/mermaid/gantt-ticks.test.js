/**
 * Unit: a gantt labeled by month gets one tick per month.
 *
 * Mermaid spaces ticks by the chart's span, so `axisFormat %b` on a three-month chart printed "Jan Jan Jan Jan Feb"
 * (audit deck, 2026-12-08). shared/gantt-ticks.js adds `tickInterval 1month` when the format is month-level and the
 * author set no interval.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { monthlyGanttTicks } = require('../../../lib/plugins/mermaid/shared/gantt-ticks.js');

const gantt = (axis, extra = '') => `gantt\n  dateFormat YYYY-MM-DD\n  axisFormat ${axis}\n${extra}  section Build\n  Engine :done, e1, 2026-01-01, 30d`;

test('a month-level format gets a monthly tick, on the line after axisFormat', () => {
  for (const axis of ['%b', '%B', '%b %Y', '%m/%Y', '%Y-%m']) {
    const out = monthlyGanttTicks(gantt(axis));
    assert.match(out, new RegExp(`  axisFormat ${axis.replace(/[/%-]/g, (c) => `\\${c}`)}\\n  tickInterval 1month\\n`), axis);
  }
});

test('a format with a day, week or time field, or an author interval, is left alone', () => {
  for (const axis of ['%b %d', '%Y-%m-%d', '%a %b', '%W', '%H:%M', '%e %b']) assert.equal(monthlyGanttTicks(gantt(axis)), gantt(axis), axis);
  const own = gantt('%b', '  tickInterval 2week\n');
  assert.equal(monthlyGanttTicks(own), own);
  const noAxis = 'gantt\n  dateFormat YYYY-MM-DD\n  section A\n  t :a1, 2026-01-01, 3d';
  assert.equal(monthlyGanttTicks(noAxis), noAxis);
});

test('other diagrams, and a directive line ahead of gantt, are handled', () => {
  assert.equal(monthlyGanttTicks('flowchart LR\n  axisFormat %b'), 'flowchart LR\n  axisFormat %b');
  assert.match(monthlyGanttTicks(`%%{init: {}}%%\n${gantt('%b')}`), /axisFormat %b\n  tickInterval 1month/);
  assert.equal(monthlyGanttTicks(undefined), undefined);
});

test('both render paths apply it, after the portrait reorientation', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', '..', '..', p), 'utf8');
  assert.match(read('lib/plugins/mermaid/mermaid.bake.js'), /monthlyGanttTicks\(reorientMermaidForPortrait\(/);
  assert.match(read('lib/plugins/mermaid/mermaid.hydrate.js'), /monthlyGanttTicks\(reorientMermaidForPortrait\(/);
});

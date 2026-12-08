/* A gantt's ticks follow its own date format.
 *
 * Mermaid picks the tick spacing from the chart's span, not from `axisFormat`, so a chart an author labels by month
 * (`axisFormat %b`) still gets a tick every week and prints "Jan Jan Jan Jan Feb" (the 25-type audit deck, on main
 * too, 2026-12-08). When the format names a month and nothing finer (no day, week, weekday or time field) and the
 * author set no `tickInterval`, this adds `tickInterval 1month`, so each month is labeled once. Every other gantt,
 * and every other diagram, comes back unchanged.
 *
 * Shared by the CLI bake (mermaid.bake.js) and the browser hydrate (mermaid.hydrate.js), the two places a definition
 * enters a render, so both paths draw the same ticks (HARD RULE #1). Pure, fs-free, no regex beyond literal line
 * matching.
 */

// d3 time-format fields finer than a month: day of month or year, week, weekday, and every time-of-day field.
const FINER_THAN_MONTH = ['%d', '%e', '%j', '%a', '%A', '%U', '%W', '%V', '%u', '%w', '%H', '%I', '%M', '%S', '%L', '%p', '%x', '%c', '%X', '%Q', '%s', '%f'];
const MONTH_FIELDS = ['%b', '%B', '%m'];

/** The trimmed lines of a definition that are not `%%` comments or directives. */
function bodyLines(def) {
  return def.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('%%'));
}

/**
 * Add `tickInterval 1month` to a gantt whose `axisFormat` is month-level and that sets no interval of its own.
 * @param {string} def  one Mermaid definition
 * @returns {string} the definition, with the interval line added after `axisFormat` when it applies
 */
function monthlyGanttTicks(def) {
  if (typeof def !== 'string') return def;
  const lines = bodyLines(def);
  if (lines[0] !== 'gantt' && !lines[0]?.startsWith('gantt ')) return def;
  if (lines.some((l) => l.startsWith('tickInterval'))) return def;
  const axis = lines.find((l) => l.startsWith('axisFormat '));
  if (!axis) return def;
  const format = axis.slice('axisFormat '.length);
  if (!MONTH_FIELDS.some((f) => format.includes(f)) || FINER_THAN_MONTH.some((f) => format.includes(f))) return def;
  const out = def.split('\n');
  const at = out.findIndex((l) => l.trim() === axis);
  const indent = out[at].slice(0, out[at].length - out[at].trimStart().length);
  out.splice(at + 1, 0, `${indent}tickInterval 1month`);
  return out.join('\n');
}

module.exports = { monthlyGanttTicks };

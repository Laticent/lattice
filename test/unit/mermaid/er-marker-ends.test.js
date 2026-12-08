/**
 * Unit: an ER relationship end draws as line notation, never as a filled wedge or a solid dot.
 *
 * Mermaid draws the crow's foot as a closed lens path and the "zero" ring as a circle with
 * `fill="white"`. Its own ER sheet sets `.marker { fill: none !important }`. mermaid.styles.css once
 * filled every `.marker path` with the line color, which turned the three prongs into a solid wedge
 * that read as an arrowhead, and left the ring white, a solid dot on a dark slide. This reads the
 * shipped stylesheet and holds:
 *   - no rule that reaches an ER marker's path sets `fill` (each fill rule on `.marker` names `:not(.er)`);
 *   - the ER ring knocks the line out with the canvas: `.marker.er circle { fill: var(--bg) }`.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CSS = path.join(__dirname, '..', '..', '..', 'lib', 'plugins', 'mermaid', 'mermaid.styles.css');

/** A selector list split on its top-level commas (not the ones inside `:is(...)`). */
function splitTopLevel(list) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of list) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

/** Every top-level rule as { selectors, body }, comments stripped. */
function rules(css) {
  const s = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  for (const m of s.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    out.push({ selectors: splitTopLevel(m[1]), body: m[2] });
  }
  return out;
}

function erMarkerFillLeaks(css) {
  const leaks = [];
  for (const r of rules(css)) {
    if (!/(^|;|\s)fill\s*:/.test(r.body)) continue;
    for (const sel of r.selectors) {
      if (/\.marker\b/.test(sel) && !/\.marker:not\(\.er\)/.test(sel) && !/\.marker\.er\b/.test(sel) && !/\.marker\.(?!er\b)[a-z]/.test(sel)) {
        leaks.push(sel);
      }
    }
  }
  return leaks;
}

function ringFill(css) {
  for (const r of rules(css)) {
    if (r.selectors.some((s) => /\.marker\.er circle$/.test(s))) {
      const m = /fill\s*:\s*([^;]+)/.exec(r.body);
      if (m) return m[1].trim();
    }
  }
  return null;
}

test('no fill rule reaches an ER marker path', () => {
  assert.deepEqual(erMarkerFillLeaks(fs.readFileSync(CSS, 'utf8')), []);
});

test('the ER zero ring knocks the line out with the canvas', () => {
  assert.equal(ringFill(fs.readFileSync(CSS, 'utf8')), 'var(--bg)');
});

test('the failing arm: the old all-markers fill rule is caught', () => {
  const old = ':is(section, figure) .marker,\n:is(section, figure) .marker path { fill: var(--mermaid-line) !important; stroke: var(--mermaid-line) !important; }';
  assert.deepEqual(erMarkerFillLeaks(old), [':is(section, figure) .marker', ':is(section, figure) .marker path']);
  assert.equal(ringFill(old), null);
});

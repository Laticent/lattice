/**
 * Unit: the `hub-spoke` chart member — lib/core/hub-spoke-model.js (the grammar, the
 * channel rule, the lint) and lib/plugins/chart-family/kinds/hub-spoke/hub-spoke.transform.js
 * (the geometry and the SVG).
 *
 * What is pinned here, and why each exists:
 *   1. THE PARSER. The prototype crashed on a hub name of four characters or fewer, and
 *      its private value parser disagreed with the family's on eight spellings. Both are
 *      asserted against the shared parser (`lib/core/chart-values.js`).
 *   2. THE PILL GRAMMAR AND THE CHANNEL RULE, which the kernel, the linter and the voice
 *      all read from one module (HARD RULE #7).
 *   3. THE LINT, through `lint-core` itself, so a rule id or its wording cannot drift from
 *      what an author sees.
 *   4. THE SOLVER'S INVARIANTS — the hub inside the stage and outside every disc, the
 *      connector floor, the hub:satellite ratio band — on the emitted geometry.
 *   5. ORIENTATION: the smallest label clears its floor on a landscape AND a portrait box.
 *   6. A SEEDED FUZZ: every slide inside the certified envelope (the one `hub-spoke-crowded`
 *      warns outside of) lays out with zero unresolved labels and zero broken floors.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const HS = require('../../../lib/core/hub-spoke-model');
const T = require('../../../lib/plugins/chart-family/kinds/hub-spoke/hub-spoke.transform');
const { findHubSpokeIssues } = require('../../../lib/authoring/lint-core');
const { narrateChart } = require('../../../lib/core/chart-narration');

const ROOT = path.join(__dirname, '../../..');

// ── helpers ──────────────────────────────────────────────────────────────────
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** The <ul> inner HTML the dispatcher hands the kernel. */
function ul(hub, sats, hubPills = []) {
  const li = (label, pills, kids) => `<li>${esc(label)}${(pills || []).map((p) => ` <code>${esc(p)}</code>`).join('')}` +
    `${kids ? `\n<ul>${kids}</ul>` : ''}</li>`;
  return li(hub, hubPills, sats.map(([label, pills, kids]) =>
    li(label, pills, kids ? kids.map(([l, p]) => li(l, p)).join('') : '')).join(''));
}
const model = (hub, sats, cls = [], hubPills = []) => T.parseHubSpoke(ul(hub, sats, hubPills), ['hub-spoke', ...cls]);
const lint = (md) => findHubSpokeIssues(`---\nmarp: true\n---\n\n${md}`);
const rules = (md) => lint(md).map((f) => f.rule);

const PMO = [['Customer onboarding'], ['Core platform migration', ['at-risk']], ['Data governance'],
  ['Vendor consolidation', ['blocked']], ['Branch network'], ['Workforce reskilling']];

// ── 1 · parser ─────────────────────────────────────────────────────────────────
describe('hub-spoke parser', () => {
  test('a hub name of 0 to 4 characters lays out (the prototype crashed on all five)', () => {
    for (const name of ['', 'A', 'AB', 'ABC', 'ABCD']) {
      const m = model(name, [['One'], ['Two'], ['Three']]);
      const { html, meta } = T.buildHubSpoke(m);
      assert.ok(html.includes('hub-spoke-hub'), `hub "${name}" drew no hub`);
      assert.ok(Number.isFinite(meta.Rh) && meta.Rh > 0, `hub "${name}" has no radius`);
    }
  });

  test('every value spelling reads through the family parser, not a private one', () => {
    const cases = [
      ['1,25M', 1250000, ''], ['20 mg', 20, 'mg'], ['$-5M', -5e6, '$'], ['($5M)', -5e6, '$'],
      ['~$18M', 18e6, '$'], ['−$1.2M', -1.2e6, '$'], ['$1.2bn', 1.2e9, '$'], ['$1.2B', 1.2e9, '$'],
      ['120 ms', 120, 'ms'], ['9 bps', 9, 'bps'], ['12 months', 12, 'months'],
    ];
    for (const [raw, num, unit] of cases) {
      const s = model('Hub', [['A', [raw]], ['B']]).spokes[0];
      assert.equal(s.value, raw, `${raw} was not read as the value`);
      assert.equal(s.num, num, `${raw} parsed to ${s.num}`);
      assert.equal(s.unit, unit, `${raw} keyed as unit "${s.unit}"`);
    }
  });

  test('$1.2bn and $1.2B are one unit, so a slide mixing them still scales', () => {
    const m = model('Hub', [['A', ['$1.2bn']], ['B', ['$1.2B']], ['C', ['$900M']]], ['sized']);
    assert.equal(HS.channelOf(m).channel, 'size');
  });

  test('a digit-bearing pill that is not a value is refused, never made a group', () => {
    for (const raw of ['$18M+', '1.2e6']) {
      const s = model('Hub', [['A', [raw]], ['B']]).spokes[0];
      assert.equal(s.value, '', `${raw} became a value`);
      assert.equal(s.group, '', `${raw} became a group`);
      assert.deepEqual(s.issues.map((i) => i.kind), ['numeric-group']);
    }
  });

  test('a digit AFTER a letter is a name: Wave 1, Q3, Tier 1, H1 and FY26 are groups', () => {
    for (const raw of ['Wave 1', 'Q3', 'Tier 1', 'H1', 'FY26']) {
      const s = model('Hub', [['A', [raw]], ['B']]).spokes[0];
      assert.equal(s.group, raw, `${raw} was not read as a group`);
      assert.deepEqual(s.issues, [], `${raw} was refused`);
    }
    // …while a pill that reaches a digit before any letter still reads as a failed figure.
    for (const raw of ['$18M+', '1.2e6', '~40%?']) {
      assert.deepEqual(model('Hub', [['A', [raw]], ['B']]).spokes[0].issues.map((i) => i.kind), ['numeric-group'], raw);
    }
    const slide = '<!-- @meta{layout=hub-spoke} -->\n\n## T.\n\n- Hub\n  - A `Wave 1`\n  - B `Wave 2`\n  - C `Q3`\n';
    assert.ok(!rules(slide).includes('hub-spoke-numeric-group'), 'the linter refused a named group');
  });

  test('ONE value per spoke; a second is linted and dropped, not made a group', () => {
    const s = model('Hub', [['A', ['$6M', '$7M']], ['B']]).spokes[0];
    assert.equal(s.value, '$6M');
    assert.equal(s.group, '');
    assert.deepEqual(s.issues, [{ kind: 'extra-value', pill: '$7M' }]);
  });

  test('a leading-digit group name (3PL) is a value by the family test — documented, not bent', () => {
    const s = model('Hub', [['A', ['3PL']], ['B']]).spokes[0];
    assert.equal(s.value, '3PL');
  });

  test('status, flow, value and group are read in any order', () => {
    const s = model('Hub', [['A', ['Retail', 'flow:in', 'at-risk', '$4M']], ['B']]).spokes[0];
    assert.deepEqual([s.status, s.dir, s.value, s.group], ['at-risk', 'in', '$4M', 'Retail']);
    assert.equal(s.alarm, true);
  });

  test('tiered: the sublist is leaves (level 3) and a leaf sublist is detail (level 4)', () => {
    const html = '<li>Org<ul><li>Payments<ul><li>Fraud <code>blocked</code><ul><li>Rule engine lag</li></ul></li></ul></li><li>Data</li></ul></li>';
    const m = T.parseHubSpoke(html, ['hub-spoke', 'tiered']);
    assert.equal(m.spokes[0].leaves[0].label, 'Fraud');
    assert.equal(m.spokes[0].leaves[0].status, 'blocked');
    assert.match(m.spokes[0].leaves[0].detail, /Rule engine lag/);
    const flat = T.parseHubSpoke(html, ['hub-spoke']);
    assert.match(flat.spokes[0].detail, /Fraud/, 'flat: the sublist is the satellite\'s detail');
  });

  test('markdown in a name is read off the rendered HTML, escaped once, never as markup', () => {
    const html = '<li>Hub<ul><li><strong>Ops</strong> &amp; IT <code>$4M</code></li><li>&lt;b&gt;x</li></ul></li>';
    const out = T.buildHubSpoke(T.parseHubSpoke(html, ['hub-spoke'])).html;
    assert.match(out, /data-label="Ops &amp; IT"/);
    assert.doesNotMatch(out, /<b>x/);
  });
});

// ── 2 · channel rule ───────────────────────────────────────────────────────────
describe('hub-spoke channel rule', () => {
  const vals = [['A', ['$30M']], ['B', ['$20M']], ['C', ['$10M']]];
  test('default: values print and nothing scales', () => {
    assert.equal(HS.channelOf(model('Hub', vals)).channel, 'none');
  });
  test('`sized` is node area; `flow-*` is connector weight; both → weight wins', () => {
    assert.equal(HS.channelOf(model('Hub', vals, ['sized'])).channel, 'size');
    assert.equal(HS.channelOf(model('Hub', vals, ['flow-out'])).channel, 'flow');
    assert.equal(HS.channelOf(model('Hub', vals, ['sized', 'flow-in'])).channel, 'flow');
  });
  test('a per-spoke flow: pill is an arrowhead only — it never turns a channel on', () => {
    const m = model('Hub', [['A', ['$30M', 'flow:in']], ['B', ['$20M']], ['C', ['$10M']]]);
    assert.equal(HS.channelOf(m).channel, 'none');
    assert.match(T.buildHubSpoke(m).html, /class="hub-spoke-arrow"[^>]*data-dir="in"/);
  });
  test('a missing, non-positive or mixed-unit value switches the channel off', () => {
    assert.equal(HS.channelOf(model('Hub', [['A', ['$3M']], ['B'], ['C', ['$1M']]], ['sized'])).why, 'missing');
    assert.equal(HS.channelOf(model('Hub', [['A', ['$3M']], ['B', ['0']], ['C', ['$1M']]], ['sized'])).why, 'nonpositive');
    assert.equal(HS.channelOf(model('Hub', [['A', ['$3M']], ['B', ['12%']], ['C', ['$1M']]], ['sized'])).why, 'units');
  });
  test('`sized` past 8 satellites is off (area ranks nothing past eight)', () => {
    const nine = Array.from({ length: 9 }, (_, i) => [`S${i}`, [`${i + 1}`]]);
    assert.equal(HS.channelOf(model('Hub', nine, ['sized'])).why, 'sized-many');
  });
  test('the undrawn 13th spoke is sliced off BEFORE the channel and the maximum', () => {
    const sats = Array.from({ length: 12 }, (_, i) => [`S${i}`, [`${i + 1}`]]);
    sats.push(['Thirteenth']);  // no value, and it would have switched the channel off
    const m = model('Hub', sats, ['flow-out']);
    const C = HS.channelOf(m);
    assert.equal(m.spokes.length, 12);
    assert.equal(C.channel, 'flow');
    assert.equal(C.vmax, 12);
    assert.doesNotMatch(T.buildHubSpoke(m).html, /Thirteenth/, 'an undrawn spoke is not narrated in the desc');
  });
  test('stepped flow classes: near-equal values share a class (tie tolerance)', () => {
    const cls = HS.flowClasses([100, 75, 75.1, 50, 10]);
    assert.equal(cls[1], cls[2], '75 and 75.1 must draw alike');
    assert.ok(cls.every((c) => c >= 1 && c <= HS.FLOW_STEPS), 'never a hairline, never past the top step');
    assert.equal(cls[0], HS.FLOW_STEPS);
  });
  test('size radii are sqrt-area with a floor, and a floored disc is stamped clamped', () => {
    const r = HS.sizeRadii([100, 25, 1], 30, 10);
    assert.equal(r[0].r, 30);
    assert.ok(Math.abs(r[1].r - 15) < 1e-9);
    assert.deepEqual([r[2].r, r[2].clamped], [10, true]);
    const m = model('Hub', [['A', ['100']], ['B', ['1']], ['C', ['50']]], ['sized']);
    assert.match(T.buildHubSpoke(m).html, /data-clamped="true"/);
  });
});

// ── 3 · lint ─────────────────────────────────────────────────────────────────
describe('hub-spoke lint (through lint-core)', () => {
  const slide = (cls, list) => `<!-- @meta{class=hub-spoke${cls ? ` ${cls}` : ''}} -->\n\n## T.\n\n${list}\n`;
  test('rule ids are flat kebab-case', () => {
    const f = lint(slide('sized', '- Hub `$10M` `at-risk`\n  - A `$6M` `$7M`\n  - B `$18M+`\n  - C `live` `pilot`\n- Extra'));
    assert.ok(f.length >= 5);
    for (const x of f) assert.match(x.rule, /^hub-spoke-[a-z]+(-[a-z]+)*$/);
  });
  test('count limits, grammar refusals, hub status, a second hub', () => {
    const r = rules(slide('sized', '- Hub `$10M` `at-risk`\n  - A `$6M` `$7M`\n  - B `$18M+`\n  - C `live` `pilot`\n- Extra'));
    for (const id of ['hub-spoke-extra-hub', 'hub-spoke-hub-status', 'hub-spoke-extra-value', 'hub-spoke-numeric-group', 'hub-spoke-extra-status']) {
      assert.ok(r.includes(id), `${id} missing: ${r.join(', ')}`);
    }
    const many = Array.from({ length: 13 }, (_, i) => `  - S${i}`).join('\n');
    assert.ok(rules(slide('', `- Hub\n${many}`)).includes('hub-spoke-too-many'));
  });
  test('two statuses on one spoke are their own finding, not a status-as-group one', () => {
    const f = lint(slide('', '- Hub\n  - A `live` `pilot`\n  - B\n  - C')).filter((x) => /status/.test(x.rule));
    assert.deepEqual(f.map((x) => x.rule), ['hub-spoke-extra-status']);
    assert.match(f[0].message, /second status `pilot`/);
  });
  test('a status word standing where the other spokes carry a group is linted (Live / Planned)', () => {
    const f = lint(slide('', '- Roadmap\n  - Search `Live`\n  - Billing `Planned`\n  - Reports `Planned`'));
    const sg = f.filter((x) => x.rule === 'hub-spoke-status-group');
    assert.equal(sg.length, 1, f.map((x) => x.rule).join(', '));
    assert.match(sg[0].message, /`live` on "Search" is a status word, not a group/);
    // A spoke with BOTH its group and a status is the grammar working, not a slip.
    assert.ok(!rules(slide('', '- Hub\n  - A `Retail` `at-risk`\n  - B `Retail`\n  - C `Wholesale`')).includes('hub-spoke-status-group'));
  });
  test('an ordered-list hub, content-column nesting and snake_case names read as the kernel reads them', () => {
    // The linter reads the list through the SAME reader as the narrator (first-list-tree.js).
    const ordered = '<!-- @meta{layout=hub-spoke} -->\n\n## T.\n\n1. Hub\n   - Alpha\n   - Beta\n   - Gamma\n';
    assert.ok(!rules(ordered).includes('hub-spoke-empty'), rules(ordered).join(', '));
    const tree = HS.markdownTree('## T.\n\n- Hub\n  - core_platform_v2 `$4M`\n  - **Ops** & [IT](x)\n');
    assert.deepEqual(tree[0].children.map((c) => [c.label, c.pills]), [['core_platform_v2', ['$4M']], ['Ops & IT', []]]);
  });
  test('a deck-wide `drawing: sketch` bills the hand face in the width estimate', () => {
    const six = ['A', 'B', 'C', 'D', 'E', 'F'].map((x) => `  - ${x}`).join('\n');
    // Capitals and the wide letters paint far wider in the hand face (M is 1.04em against
    // the mono 0.6). A mostly lowercase name no longer works here: the hand face's
    // lowercase paints about as wide as the mono face, and the estimate now knows it.
    const body = `<!-- @meta{layout=hub-spoke} -->\n\n## T.\n\n- MOMENTUM WORKFLOW MANAGEMENT OFFICE \`$48M\`\n${six}\n`;
    assert.ok(!findHubSpokeIssues(`---\nmarp: true\n---\n\n${body}`).some((f) => f.rule === 'hub-spoke-hub-overflow'), 'fits in the mono face');
    assert.ok(findHubSpokeIssues(`---\nmarp: true\ndrawing: sketch\n---\n\n${body}`).some((f) => f.rule === 'hub-spoke-hub-overflow'), 'drawing: sketch was ignored');
  });
  // Painted width ÷ font size, Shantell Sans 700 with tabular-nums, measured in Chromium
  // with SVG getComputedTextLength (followups 2396-p2). The flat 0.66em this replaced billed
  // `8%` at 79% of its paint and `$120M` at 86%; the table must never bill under these.
  const HAND_MEASURED = {
    '8%': 1.677, '8M': 1.727, '$120M': 3.827, '$4.2M': 3.477, '12,000': 3.85, '45M': 2.427,
    Legal: 2.812, Canada: 4.012, Framework: 5.9641, tb: 1.1331, 'Keel Logistics': 7.0631,
    Southeast: 5.2831, 'MOMENTUM WORKFLOW': 12.8181,
  };
  test('the hand-face estimate is never under the measured paint, and stays within 6% of it', () => {
    for (const [s, painted] of Object.entries(HAND_MEASURED)) {
      const est = HS.textWidth(s, 1, { hand: true });
      assert.ok(est >= painted, `${JSON.stringify(s)} billed ${est.toFixed(3)}em, paints ${painted}em`);
      assert.ok(est <= painted * 1.06, `${JSON.stringify(s)} billed ${est.toFixed(3)}em, ${((est / painted - 1) * 100).toFixed(1)}% over`);
    }
  });
  test('a hub name keeps its words whole when a smaller type size fits them', () => {
    const ht = HS.fitHubText('Framework', '', 36, { hand: true });
    assert.deepEqual(ht.lines, ['Framework']);
    assert.equal(ht.overflow, false);
    // A designed break (after a hyphen or slash) is not a cut: it stays at full size.
    assert.deepEqual(HS.fitHubText('know-your-customer', '$48M', 54).lines, ['know-your-', 'customer']);
    assert.equal(HS.fitHubText('know-your-customer', '$48M', 54).fsN, 11);
  });
  test('sized-floor counts clamped discs with the kernel\'s own function', () => {
    const vals = [100, 60, 4, 3, 2];
    const m = model('Hub', vals.map((v, i) => [`S${i}`, [`${v}`]]), ['sized']);
    const drawn = (T.buildHubSpoke(m).html.match(/data-clamped="true"/g) || []).length;
    assert.equal(HS.sizedDiscs(vals, HS.sizedRadiusMax(vals.length)).filter((x) => x.clamped).length, drawn);
    const f = lint(slide('sized', `- Hub\n${vals.map((v, i) => `  - S${i} \`${v}\``).join('\n')}`)).find((x) => x.rule === 'hub-spoke-sized-floor');
    assert.match(f.message, new RegExp(`^${drawn} satellites`));
  });
  test('missing-value counts the MISSING, and a zero value is its own finding', () => {
    const f = lint(slide('sized', '- Hub\n  - A `$3M`\n  - B\n  - C `$1M`'));
    const mv = f.find((x) => x.rule === 'hub-spoke-missing-value');
    assert.match(mv.message, /^1 of 3 satellites have no value, so `sized` is off/);
    const z = rules(slide('sized', '- Hub\n  - A `$3M`\n  - B `0`\n  - C `$1M`'));
    assert.ok(z.includes('hub-spoke-nonpositive-value'));
    assert.ok(!z.includes('hub-spoke-missing-value'), 'a zero is a value, not a missing one');
  });
  test('mixed units, sized past 8 (suggests bar), two channels', () => {
    assert.ok(rules(slide('sized', '- Hub\n  - A `$3M`\n  - B `12%`\n  - C `$1M`')).includes('hub-spoke-mixed-units'));
    const nine = Array.from({ length: 9 }, (_, i) => `  - S${i} \`${i + 1}\``).join('\n');
    const f = lint(slide('sized', `- Hub\n${nine}`)).find((x) => x.rule === 'hub-spoke-sized-many');
    assert.match(f.fix, /`bar`/);
    assert.ok(rules(slide('sized flow-out', '- Hub\n  - A `3`\n  - B `2`')).includes('hub-spoke-two-channels'));
  });
  test('the sum check fires only when the satellites EXCEED the hub (a subset is fine)', () => {
    assert.ok(!rules(slide('', '- Hub `$100M`\n  - A `$30M`\n  - B `$20M`')).includes('hub-spoke-sum'));
    assert.ok(rules(slide('', '- Hub `$10M`\n  - A `$30M`\n  - B `$20M`')).includes('hub-spoke-sum'));
    // flow-out: a flow:in spoke is not part of the outbound total.
    const ops = '- DC `12,000`\n  - NE `7,000`\n  - SE `5,000`\n  - Returns `400` `flow:in`';
    assert.ok(!rules(slide('flow-out', ops)).includes('hub-spoke-sum'));
  });
  test('tiered caps and tiered channel', () => {
    const br = Array.from({ length: 7 }, (_, i) => `  - B${i}\n    - L${i}a\n    - L${i}b\n    - L${i}c`).join('\n');
    const r = rules(slide('tiered sized', `- Hub\n${br}`));
    for (const id of ['hub-spoke-tiered-branches', 'hub-spoke-tiered-leaves', 'hub-spoke-tiered-channel']) assert.ok(r.includes(id), id);
  });
  test('hub overflow is an error; a crowded slide warns', () => {
    const long = 'Enterprise-wide customer relationship management modernization program office and delivery';
    const f = lint(slide('', `- ${long} \`$1,234,567,890\`\n  - A\n  - B\n  - C`)).find((x) => x.rule === 'hub-spoke-hub-overflow');
    assert.equal(f.severity, 'error');
    const twelve = Array.from({ length: 12 }, (_, i) => `  - A very long satellite name number ${i}`).join('\n');
    assert.ok(rules(slide('', `- Hub\n${twelve}`)).includes('hub-spoke-crowded'));
  });
  test('the shipped samples lint clean', () => {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'lib/plugins/chart-family/kinds/hub-spoke/hub-spoke.manifest.json'), 'utf8'));
    const samples = [m.sample, m.stressDoc.sample, ...Object.values(m.variantDocs).map((v) => v.sample)];
    for (const md of samples) assert.deepEqual(rules(md), [], md.split('\n')[0]);
  });
});

// ── 4 · solver invariants ───────────────────────────────────────────────────────
function assertGeometry(meta, label) {
  const { W, H } = meta;
  const eps = 1e-6;
  assert.ok(meta.ratio >= HS.HUB_RATIO_MIN - 0.01 && meta.ratio <= HS.HUB_RATIO_MAX + eps, `${label}: hub ratio ${meta.ratio}`);
  assert.ok(meta.Rh <= H / 2 - 2 + eps, `${label}: hub overflows the stage`);
  for (const n of meta.nodes) {
    // Every connector keeps its floor: MIN_NECK flat; hub → branch and branch → leaf tiered.
    if (meta.tier === 'flat') assert.ok(Math.hypot(n.x, n.y) - meta.Rh - n.r >= T.MIN_NECK - 0.01, `${label}: connector under the floor`);
    else if (n.tier === 'branch') assert.ok(Math.hypot(n.x, n.y) - meta.Rh - n.r >= T.TIER_NECK - 0.01, `${label}: branch connector ${(Math.hypot(n.x, n.y) - meta.Rh - n.r).toFixed(1)} under the tiered floor`);
    else assert.ok(Math.hypot(n.x - n.px, n.y - n.py) - n.r - n.pr >= T.TWIG_NECK - 0.01, `${label}: twig under the floor`);
    assert.ok(Math.hypot(n.x, n.y) > meta.Rh + n.r, `${label}: a disc sits inside the hub`);
    assert.ok(Math.abs(n.x) + n.r <= W / 2 + eps, `${label}: a disc leaves the stage`);
  }
  // No two discs (halos included) overlap — the tiered keyed layout used to draw leaf and
  // branch discs over each other and nothing noticed.
  for (let i = 0; i < meta.nodes.length; i++) {
    for (const b of meta.nodes.slice(i + 1)) {
      const a = meta.nodes[i];
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > a.r + a.halo + b.r + b.halo, `${label}: two discs overlap`);
    }
  }
  // Every label stays on the stage — measured on the rectangles themselves, not taken
  // from the placer's own hit count.
  for (const p of meta.placed) {
    const st = meta.stage;
    assert.ok(p.R.l >= st.l - eps && p.R.r <= st.r + eps && p.R.t >= st.t - eps && p.R.b <= st.b + eps,
      `${label}: label "${p.it.s.label}" leaves the stage (${p.R.l.toFixed(1)}..${p.R.r.toFixed(1)} of ${st.l}..${st.r})`);
  }
  assert.deepEqual(meta.bad, [], `${label}: solver floors broken (${meta.bad.join(', ')})`);
  assert.equal(meta.unresolved, 0, `${label}: ${meta.unresolved} labels touch something`);
}

describe('hub-spoke solver', () => {
  test('the four personas, 3 / 8 / 12 satellites, and tiered hold every invariant', () => {
    const cases = {
      pmo: model('Program office', PMO),
      cfo: model('Channel revenue', [['Atlas Distribution', ['28%']], ['Keystone Resellers', ['22%']], ['Northgate Systems', ['18%']],
        ['Brightline Retail', ['13%']], ['Summit Online', ['11%']], ['Harborview Telecom', ['8%']]], ['sized'], ['$120M']),
      ops: model('Memphis DC', [['Northeast', ['3,600']], ['Southeast', ['3,100']], ['Midwest', ['2,400']], ['Southwest', ['1,700']],
        ['West', ['1,200']], ['Returns center', ['400', 'flow:in']]], ['flow-out'], ['12,000']),
      three: model('Hub', [['North'], ['South'], ['West']]),
      eight: model('Lattice platform', Array.from({ length: 8 }, (_, i) => [`Partner number ${i + 1}`])),
      twelve: model('Lattice platform', Array.from({ length: 12 }, (_, i) => [`Partner ${i + 1}`, [`Group${'ABCD'[i % 4]}`]])),
      tiered: model('Platform org', [['Payments', [], [['Card issuing'], ['Acquiring'], ['Fraud scoring', ['at-risk']]]],
        ['Data', [], [['Warehouse'], ['Streaming']]], ['Core banking', ['blocked'], [['Ledger'], ['Accounts']]]], ['tiered']),
    };
    for (const orientation of [undefined, 'portrait', 'square']) {
      for (const [k, m] of Object.entries(cases)) assertGeometry(T.buildHubSpoke(m, { orientation }).meta, `${k}/${orientation || 'landscape'}`);
    }
  });

  test('tiered on a square deck keeps every branch clear of the hub (seed 133, the tier-sq probe)', () => {
    // Before: the branch ring was fixed at 0.52 / 0.62 of the leaf ring with no clearance
    // check, so on square a branch disc overlapped the hub (neck -3.7) and meta.bad was [].
    const probe = model('network', [['network cons', [], [['Payments Cus'], ['Southeast'], ['migration']]],
      ['Distribution', [], [['API Branch'], ['migration'], ['Ledger']]], ['Branch Retai', [], [['network migr'], ['Keystone Ret']]]], ['tiered']);
    for (const orientation of ['square', 'portrait', undefined]) assertGeometry(T.buildHubSpoke(probe, { orientation }).meta, `tier-sq/${orientation || 'landscape'}`);
    const m = fuzzCase(133, 'square');
    assert.ok(m.mods.tiered && !HS.crowding(m, 'square').length, 'seed 133 is an in-envelope tiered slide');
    assertGeometry(T.buildHubSpoke(m, { orientation: 'square' }).meta, 'seed 133/square');
  });

  test('flow-both on square never ships a bow-tie: two heads get their connector (seed 2728)', () => {
    // Before: 7 spokes at the widest flow class left 43.6 units for two 18.75-unit heads,
    // meta.bad was [neck, neck] and the lint was clean.
    const m = fuzzCase(2728, 'square');
    assert.equal(m.mods.flow, 'both');
    const { meta } = T.buildHubSpoke(m, { orientation: 'square' });
    assertGeometry(meta, 'seed 2728/square');
  });

  test('a label column never runs a label off the stage (seeds 1089, 3135)', () => {
    // Before: a wing that fell back to a label column put it outboard of every disc and
    // left the widest label 3.8 (1089) and 32.9 (3135) units past the stage edge.
    for (const seed of [1089, 3135]) {
      const m = fuzzCase(seed, 'landscape');
      assert.ok(!HS.crowding(m, 'landscape').length, `seed ${seed} is in the envelope`);
      assertGeometry(T.buildHubSpoke(m).meta, `seed ${seed}`);
    }
  });

  test('a six-branch, eighteen-leaf tiered slide stays inside its search budget', () => {
    // The worst tiered search: every attempt runs, unkeyed then keyed. It took about two
    // seconds a slide in Node (2,015 / 2,097 / 1,691 ms for these three) and now takes
    // about 50. The arrangement cache, the leaf-label cache and the `bound` cut-off are
    // what saved it, so the test counts the work each one saves, not milliseconds (HARD
    // RULE #32, F1): the ring searches and label passes the layout reports in meta.work.
    // Speed is test/benchmark/engine-bench.mjs's job. The counts are deterministic, so the
    // ceilings sit at today's (13 attempts, 10 ring searches, 19 to 21 label passes): with
    // the leaf cache gone the passes are 22 to 24, with no `bound` at all 23 (the first
    // cut-off alone, 22; the second alone changes no count on these slides, so it is not
    // guarded here), and with no arrangement cache the ring searches are 13. A search change that costs more raises
    // them here, in review.
    const teams = ['Payments', 'Lending', 'Identity', 'Data platform', 'Channels', 'Core banking'];
    const svc = ['Card issuing', 'Acquiring', 'Fraud scoring', 'Origination', 'Servicing', 'Collections', 'Login', 'KYC checks', 'Consent',
      'Warehouse', 'Streaming', 'Catalog', 'Mobile app', 'Web banking', 'Branch tools', 'Ledger', 'Accounts', 'Statements'];
    for (let k = 0; k < 3; k++) {
      const m = model('Platform organization', teams.map((t, i) => [t, [`$${40 + i * 7 + k}M`, ...(i === 2 ? ['blocked'] : [])],
        [0, 1, 2].map((j) => [svc[i * 3 + j], (i + j + k) % 5 === 0 ? ['at-risk'] : []])]), ['tiered'], [`$${640 + k}M`]);
      const { meta } = T.buildHubSpoke(m);
      assert.ok(meta.work.attempts <= 13, `slide ${k}: ${JSON.stringify(meta.work)}`);
      assert.ok(meta.work.ringSearches <= 10, `slide ${k}: ${JSON.stringify(meta.work)}`);
      assert.ok(meta.work.labelPasses <= 21, `slide ${k}: ${JSON.stringify(meta.work)}`);
      assert.deepEqual(meta.bad, [], `slide ${k}: ${meta.bad.join(',')}`);
    }
  });

  test('the tiered title and desc name the hub and the structure, not "hub and N branches"', () => {
    const m = model('Platform org', [['Payments', [], [['Card issuing'], ['Acquiring'], ['Fraud scoring', ['at-risk']]]],
      ['Data', [], [['Warehouse'], ['Streaming']]], ['Core banking', ['blocked'], [['Ledger']]]], ['tiered']);
    const html = T.buildHubSpoke(m).html;
    assert.equal(html.match(/<title>([^<]*)<\/title>/)[1], 'Platform org: 3 branches, 6 leaves');
    const desc = html.match(/<desc>([^<]*)<\/desc>/)[1];
    assert.match(desc, /^Platform org divides into 3 branches with 6 leaves in all\. Payments is the largest, with 3 leaves\. Flagged: Core banking \(blocked\), Fraud scoring \(at risk\)\./);
  });

  test('twelve spokes: the ones at 12 and 6 o\'clock label beside their discs, not by elbow leaders', () => {
    const regions = ['Northeast', 'Southeast', 'Midwest', 'Texas', 'Mountain', 'California', 'Pacific NW', 'Canada', 'Mexico', 'Brazil', 'UK and Ireland', 'Nordics'];
    const vals = ['$7.8M', '$6.5M', '$5.7M', '$4.9M', '$4.1M', '$3.8M', '$3.3M', '$3.0M', '$2.6M', '$2.4M', '$2.2M', '$1.7M'];
    const { html, meta } = T.buildHubSpoke(model('Global sales', regions.map((r, i) => [r, [vals[i]]]), [], ['$48M']));
    assertGeometry(meta, 'twelve regions');
    assert.equal((html.match(/<polyline class="chart-leader"/g) || []).length, 0, 'an elbow leader was drawn');
    assert.ok((html.match(/class="chart-leader"/g) || []).length <= 2, 'more than two leaders');
  });

  test('the hub never outgrows 3x the largest satellite, whatever its text', () => {
    const m = model('Supercalifragilistic customer onboarding platform', [['A'], ['B'], ['C'], ['D']], [], ['$1,234,567']);
    const { meta } = T.buildHubSpoke(m);
    assert.ok(meta.ratio <= HS.HUB_RATIO_MAX + 1e-6);
    assert.ok(meta.Rh <= meta.H / 2);
  });

  test('an arrowhead ends on its target and never widens its connector', () => {
    const m = model('Hub', [['A', ['30', 'flow:out']], ['B', ['20', 'flow:in']], ['C', ['10', 'flow:both']]]);
    const html = T.buildHubSpoke(m).html;
    assert.equal((html.match(/class="hub-spoke-arrow"/g) || []).length, 4);
  });

  test('in `sized`, an alarm ring sits INSIDE the disc, so a flag never reads as size', () => {
    const m = model('Hub', [['A', ['30', 'at-risk']], ['B', ['20']], ['C', ['10']]], ['sized']);
    assert.match(T.buildHubSpoke(m).html, /hub-spoke-halo hub-spoke-halo--inner/);
  });

  test('CJK and an unbroken token wrap inside the budget (width billed at a full em)', () => {
    assert.ok(HS.textWidth('東京', 10) >= 20 - 1e-9);
    const lines = HS.wrapText('https://example.com/a/very/long/path/without/spaces', 90, 10);
    for (const l of lines) assert.ok(HS.textWidth(l, 10) <= 90 + 1e-9, l);
    assert.equal(lines.join(''), 'https://example.com/a/very/long/path/without/spaces');
  });
});

// ── 5 · orientation ─────────────────────────────────────────────────────────────
describe('hub-spoke orientation', () => {
  // The chart body measured in the emulator: 1152 x 424 on the 1280 x 720 frame, and
  // 972 x 771 on a 4:5 portrait frame with a two-line title (the tightest measured).
  // Floors: landscape the pie key (19.06px); portrait the family floor 11px x --canvas-scale
  // (1.95 at 4:5, lib/engine/css.js orientationFor).
  const BOXES = [
    { orientation: undefined, w: 1152, h: 424, floor: 19 },
    { orientation: 'portrait', w: 972, h: 771, floor: 11 * 1.95 },
    { orientation: 'portrait', w: 972, h: 1330, floor: 11 * 2.19 },
    { orientation: 'square', w: 972, h: 712, floor: 11 * 1.65 },
  ];
  test('the smallest label clears its floor in landscape AND portrait', () => {
    const m = model('Program office', [...PMO.slice(0, 3), ['Branch network', ['$4M', 'Retail']], ['X', ['Ops']]]);
    for (const b of BOXES) {
      const { meta } = T.buildHubSpoke(m, { orientation: b.orientation });
      const scale = Math.min(b.w / meta.W, b.h / meta.H);
      const min = Math.min(...meta.labelSizes, 9 + (meta.W / meta.H < 2 ? 1 : 0)) * scale;
      assert.ok(min >= b.floor - 0.01, `${b.orientation || 'landscape'} ${b.w}x${b.h}: smallest label ${min.toFixed(2)}px < ${b.floor.toFixed(2)}px`);
    }
  });
  test('portrait lays out a tall figure, not a squeezed landscape one', () => {
    const land = T.buildHubSpoke(model('Hub', PMO)).meta;
    const port = T.buildHubSpoke(model('Hub', PMO), { orientation: 'portrait' }).meta;
    assert.ok(land.W / land.H > 2.5);
    assert.ok(port.W / port.H < 1.2);
  });
});

// ── 6 · seeded fuzz ───────────────────────────────────────────────────────────
function rng(seed) {
  let s = (seed * 2654435761) >>> 0;
  const next = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 2 ** 32; };
  for (let i = 0; i < 4; i++) next();
  return next;
}
const WORDS = ['Northwind', 'Data', 'Quarry', 'Analytics', 'Customer', 'onboarding', 'Core', 'platform', 'migration', 'Vendor',
  'consolidation', 'Branch', 'network', 'Workforce', 'reskilling', 'Atlas', 'Distribution', 'Keystone', 'Resellers', 'Summit',
  'Online', 'West', 'Southeast', 'Returns', 'center', 'Ledger', 'Know-your-customer', 'API', 'Identity', 'Payments', 'Retail'];
const STAT = ['at-risk', 'blocked', 'on-track', 'live', 'warn', 'fail', 'pilot'];
function fuzzCase(seed, stage) {
  const r = rng(seed);
  const tall = stage !== 'landscape';
  const name = (max) => {
    const target = 3 + Math.floor(r() * (max - 2));
    let s = '';
    while (s.length < target) s = s ? `${s} ${WORDS[Math.floor(r() * WORDS.length)]}` : WORDS[Math.floor(r() * WORDS.length)];
    return s.length > max ? s.slice(0, max).trim() : s;
  };
  const tiered = r() < 0.2;
  const n = tiered ? 2 + Math.floor(r() * (tall ? 2 : 5)) : 3 + Math.floor(r() * 10);
  const env = tiered ? (tall ? HS.TALL_TIER.name : HS.LEAF_NAME_ENVELOPE) : HS.nameEnvelope(n, stage);
  const values = r() < 0.5;
  const flow = r() < 0.3 ? ['flow-out', 'flow-in', 'flow-both'][Math.floor(r() * 3)] : '';
  const sized = !flow && values && r() < 0.4;
  const groups = !tiered && r() < 0.3 ? 1 + Math.floor(r() * 5) : 0;
  const cls = ['hub-spoke', ...(tiered ? ['tiered'] : []), ...(flow ? [flow] : []), ...(sized ? ['sized'] : [])];
  let budget = HS.LIMITS.leaves;
  const tree = [{ label: name(24), pills: values ? [`$${10 + Math.floor(r() * 900)}M`] : [], children: Array.from({ length: n }, () => {
    const pills = [];
    if (values) pills.push(`$${1 + Math.floor(r() * 90)}M`);
    if (r() < 0.25) pills.push(STAT[Math.floor(r() * STAT.length)]);
    if (groups) pills.push(`Group${String.fromCharCode(65 + Math.floor(r() * groups))}`);
    if (r() < 0.1) pills.push('flow:in');
    const leaves = tiered ? Array.from({ length: Math.min(budget, 1 + Math.floor(r() * (tall ? 3 : 4))) }, () => ({
      label: name(env), pills: [...(values && r() < 0.5 ? [`$${1 + Math.floor(r() * 9)}M`] : []), ...(r() < 0.15 ? [STAT[Math.floor(r() * 2)]] : [])], children: [],
    })) : [];
    budget -= leaves.length;
    return { label: name(tiered ? (tall ? HS.TALL_TIER.name : HS.BRANCH_NAME_ENVELOPE) : env), pills, children: leaves };
  }) }];
  return HS.buildModel(tree, cls);
}

describe('hub-spoke seeded fuzz', () => {
  // Square joins landscape and portrait: it is where tiered branches overlapped the hub
  // (seed 133) and flow-both necks lost their arrowheads, and neither was ever run here.
  for (const [stage, orientation, seeds] of [['landscape', undefined, [1, 240]], ['portrait', 'portrait', [5001, 5100]], ['square', 'square', [1, 400]]]) {
    test(`${stage}: every slide inside the certified envelope lays out clean`, () => {
      let inside = 0;
      const failures = [];
      for (let seed = seeds[0]; seed <= seeds[1]; seed++) {
        const m = fuzzCase(seed, stage);
        const C = HS.channelOf(m);
        const cap = HS.hubCeiling(m.spokes.length, { tiered: m.mods.tiered, sized: C.channel === 'size', stage });
        const { meta } = T.buildHubSpoke(m, { orientation });
        // Anywhere, in or out of the envelope: a broken floor is never shipped with a
        // clean lint — `hub-spoke-crowded` has to predict it.
        if (meta.bad.length && !HS.crowding(m, stage).length) failures.push(`seed ${seed}: ${meta.bad.join(',')} with no crowded lint`);
        if (HS.crowding(m, stage).length || HS.fitHubText(m.hub.label, m.hub.value, cap).overflow) continue;
        inside++;
        try {
          assertGeometry(meta, `seed ${seed} (${m.spokes.length}${m.mods.tiered ? ' tiered' : ''})`);
        } catch (e) {
          failures.push(e.message);
        }
      }
      assert.ok(inside > (seeds[1] - seeds[0]) * 0.5, `the fuzz exercised too few in-envelope cases (${inside})`);
      assert.deepEqual(failures, []);
    });
  }
});

// ── narration ─────────────────────────────────────────────────────────────────
describe('hub-spoke narration', () => {
  test('the hub and every drawn spoke lead a sentence; class-level flow is said', () => {
    const md = '<!-- @meta{layout=hub-spoke, class=flow-out} -->\n\n## Where the pallets go.\n\n- Memphis DC `12,000`\n  - Northeast `3,600`\n  - Returns center `400` `flow:in`\n  - West `1,200` `at-risk`\n';
    const said = narrateChart(md);
    for (const lead of ['Memphis DC,', 'Northeast,', 'Returns center,', 'West,']) assert.ok(said.includes(`. ${lead}`), `${lead} does not lead a sentence: ${said}`);
    assert.match(said, /Flow runs out from the hub\./);
    assert.match(said, /Returns center, four hundred, flowing in\./);
    assert.match(said, /West, one thousand two hundred, at risk, flowing out\./);
  });
  test('tiered: leaves (with their status) are said after their branch', () => {
    const md = '<!-- @meta{layout=hub-spoke, class=tiered} -->\n\n## T.\n\n- Org\n  - Payments\n    - Fraud `blocked`\n    - Acquiring\n  - Data\n    - Warehouse\n';
    assert.match(narrateChart(md), /Payments, with two leaves\. Fraud, blocked\. Acquiring\. Data, with one leaf\. Warehouse\./);
  });
  test('the desc narrates hub, spokes, values, statuses, flow and leaves', () => {
    const m = model('Org', [['Payments', ['$4M', 'flow:out'], [['Fraud', ['blocked']]]], ['Data']], ['tiered']);
    const html = T.buildHubSpoke(m).html;
    const desc = html.match(/<desc>([^<]*)<\/desc>/)[1];
    for (const w of ['Org', 'Payments', '$4M', 'flowing out', 'Fraud', 'blocked', 'Data']) assert.ok(desc.includes(w), `${w} missing from desc: ${desc}`);
    assert.match(html, /class="hub-spoke-leaf"[^>]*data-label="Fraud"/, 'leaves carry their identity');
  });
});

// ── palette-blindness (HARD RULE #3) ──────────────────────────────────────────────
test('the dark hub is the theme\'s secondary text color, and a group is held off the hub\'s lightness', () => {
  const css = fs.readFileSync(path.join(ROOT, 'lib/plugins/chart-family/kinds/hub-spoke/hub-spoke.styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const hub = css.match(/\.hub-spoke-hub \{([^}]*)\}/)[1];
  // Token system T5 (#3562): the dark disc reads the theme's color instead of mixing 74% of the heading ink.
  assert.match(hub, /fill: light-dark\(var\(--text-heading\), var\(--text-secondary\)\)/);
  const group = css.match(/:is\(\.hub-spoke-node, \.hub-spoke-leaf, \.chart-key-swatch\)\[data-hue\] \{([^}]*)\}/)[1];
  assert.match(group, /oklch\(from var\(--mark-body\) calc\(l - 0\.5 \* l \* l \* l \* l\) c h\)/, 'dark bound');
  assert.match(group, /oklch\(from var\(--mark-body\) calc\(l \+ 0\.5 \* \(1 - l\)/, 'light bound');
  // min() / clamp() on a channel keyword hang Chromium 131 (the export engine).
  assert.doesNotMatch(css, /from var\([^)]*\)[^;]*\b(min|max|clamp)\(/);
});

test('the kernel emits no color; the stylesheet carries no hex, margin or @layer', () => {
  const html = T.buildHubSpoke(model('Hub', PMO)).html;
  assert.doesNotMatch(html, /#[0-9a-fA-F]{3,8}\b|rgb\(|fill="(?!none)/);
  const css = fs.readFileSync(path.join(ROOT, 'lib/plugins/chart-family/kinds/hub-spoke/hub-spoke.styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(css, /\bmargin\s*:/);
  assert.doesNotMatch(css, /@layer/);
});

// ── the chart finish (#2451) ─────────────────────────────────────────────────────
// A finish reaches a mark only through the mark contract (tools/build-chart-finish-css.js).
// These pin what hub-spoke hands it: the hub nothing, a neutral satellite nothing, a group
// disc and its key swatch the contract, a status disc the status channel; and what the
// finish hands back: the status row and tone's re-point of the group property.
describe('hub-spoke under a chart finish', () => {
  const finishCss = fs.readFileSync(path.join(ROOT, 'lib/plugins/chart-family/chart-family.styles.generated.css'), 'utf8');
  const CONTRACT = /data-hue="\d"[^>]*data-paint="fill"[^>]*data-encodes="hue"|data-paint="fill"[^>]*data-encodes="hue"/;
  test('the hub carries no slot, paint or encodes, so no finish can reach it', () => {
    const html = T.buildHubSpoke(model('Hub', [['A', ['Data']], ['B', ['Ops']], ['C', ['at-risk']]])).html;
    const hub = html.match(/<path class="hub-spoke-hub"[^>]*>/)[0];
    assert.doesNotMatch(hub, /data-(hue|paint|encodes|s)=/);
  });
  test('a neutral satellite carries no contract; a group disc and its key swatch do', () => {
    const neutral = T.buildHubSpoke(model('Hub', [['A'], ['B'], ['C']])).html;
    for (const node of neutral.match(/<path class="hub-spoke-node"[^>]*>/g)) assert.doesNotMatch(node, /data-(hue|paint|encodes)=/);
    const grouped = T.buildHubSpoke(model('Hub', [['A', ['Data']], ['B', ['Ops']], ['C', ['Data']]])).html;
    for (const node of grouped.match(/<path class="hub-spoke-node"[^>]*>/g)) assert.match(node, CONTRACT);
    assert.match(grouped, /<rect class="chart-key-swatch" data-hue="1" data-paint="fill" data-encodes="hue"/);
  });
  test('a status disc keys on data-s and every finish paints it from --hs-state-*', () => {
    const html = T.buildHubSpoke(model('Hub', [['A', ['blocked']], ['B'], ['C']])).html;
    assert.match(html.match(/<path class="hub-spoke-node"[^>]*data-label="A"[^>]*>/)[0], /data-s="blocked"[^>]*data-paint="fill"/);
    // One rule serves every finish: the finish sets only the level it reads (--finish-status).
    const rule = finishCss.match(/section:is\(\.chart-finish-pigment, \.chart-finish-etch, \.chart-finish-tone\) :where\(:is\(\.hub-spoke-node, \.hub-spoke-leaf\)\[data-s\]\)[^{]*\{([^}]*)\}/);
    assert.ok(rule, 'no status rule for hub-spoke');
    assert.match(rule[1], /var\(--hs-state-hue\)/);
    assert.match(rule[1], /stroke: var\(--hs-state-ink\)/);
  });
  test('under tone, a group\'s band, arrowhead and name join the one hue through --hs-group-*', () => {
    const rule = finishCss.match(/section\.chart-finish-tone :where\(:is\(\.hub-spoke-neck, \.hub-spoke-twig, \.hub-spoke-arrow, \.hub-spoke-name\)\[data-hue\]\)[^{]*\{([^}]*)\}/);
    assert.ok(rule, 'no tone re-point for hub-spoke');
    assert.match(rule[1], /--hs-group-hue: var\(--finish-one\) !important/);
    assert.match(rule[1], /--hs-group-ink: var\(--finish-one-ink\) !important/);
    assert.doesNotMatch(finishCss, /chart-finish-(pigment|etch) :where\([^)]*hub-spoke-neck/, 'only tone re-points the group property');
    const css = fs.readFileSync(path.join(ROOT, 'lib/plugins/chart-family/kinds/hub-spoke/hub-spoke.styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    // The band, arrowhead and name read the member property, never the family slot table,
    // or the re-point above would land on nothing.
    for (const sel of [/\.hub-spoke-twig\)\[data-hue\] \{([^}]*)\}/, /\.hub-spoke-arrow\[data-hue\] \{([^}]*)\}/, /\.hub-spoke-name\[data-hue\] \{([^}]*)\}/]) {
      const body = css.match(sel)[1];
      assert.match(body, /--hs-group-(hue|ink)/);
      assert.doesNotMatch(body, /--mark-(hue|ink)/);
    }
  });
  test('with groups on the slide, tone puts the hub back on the full heading ink', () => {
    // On dark, tone's top step reaches the dimmed hub's own lightness (OKLab 0.08 on mustard-dark, under the 0.15 floor). The rule
    // lives in the generator with the other tone-only treatments, not in the member: no member stylesheet names a finish.
    const m = finishCss.match(/section\.chart-finish-tone :where\(\.hub-spoke-svg:has\(:is\(\.hub-spoke-node, \.hub-spoke-leaf\)\[data-hue\]\) \.hub-spoke-hub\)[^{]*\{([^}]*)\}/);
    assert.ok(m, 'the grouped-hub lift is missing or no longer scoped to grouped charts under tone');
    assert.match(m[1], /fill: var\(--text-heading\) !important/);
    // Pigment's and etch's hub is the first hue on a plain chart, and the NEUTRAL solid (or whisper) on a chart that draws groups:
    // the first hue is group 1's, so a first-hue hub or satellite read as a member of group 1. Neither needs tone's heading-ink lift.
    for (const f of ['pigment', 'etch']) {
      const grouped = new RegExp(`section\\.chart-finish-${f}:has\\(:is\\(\\.hub-spoke-node, \\.hub-spoke-leaf\\)\\[data-hue\\]\\) :where\\(\\.hub-spoke-hub\\)`);
      assert.match(finishCss, grouped, `${f} keeps a neutral hub on a grouped chart`);
      const plain = new RegExp(`section\\.chart-finish-${f}:not\\(:has\\(:is\\(\\.hub-spoke-node, \\.hub-spoke-leaf\\)\\[data-hue\\]\\)\\) :where\\(\\.hub-spoke-hub\\)`);
      assert.match(finishCss, plain, `${f} draws the first-hue hub only on a plain chart`);
    }
    assert.doesNotMatch(finishCss, /chart-finish-(pigment|etch) :where\(\.hub-spoke-svg:has/);
    const member = fs.readFileSync(path.join(ROOT, 'lib/plugins/chart-family/kinds/hub-spoke/hub-spoke.styles.css'), 'utf8');
    assert.doesNotMatch(member, /\.chart-finish-(pigment|etch|tone)/, 'the member does not name a finish');
  });
});

// ── icons (`{icon=…}`, engineering/decisions/2026-09-29-inline-icons.md § 14) ─────────
describe('hub-spoke — icons', () => {
  // The engine registers the icons plugin's lazy data loader (lib/plugins/data.generated.js).
  require('../../../lib/engine');
  const OFF = new Set(['icons']);
  const html = (hub, sats, hubPills = []) => `<h2>T</h2><ul>${ul(hub, sats, hubPills)}</ul>`;
  const render = (hub, sats, cls = [], hubPills = [], off = null) =>
    T.transformSection(html(hub, sats, hubPills), { classTokens: ['hub-spoke', ...cls], orientation: 'landscape', pluginsOff: off });
  const SATS = [['Billing'], ['Web store'], ['Mobile app'], ['Call center', ['at-risk']], ['Partner feeds']];
  const withIcons = (sats, rec) => sats.map(([l, p], i) => [l, [...(p || []), ...(rec[i] ? [rec[i]] : [])]]);

  test('a record reads as the item\'s icon, aliases resolved, and leaves the other pills alone', () => {
    const m = model('Warehouse', [['Billing', ['{icon=invoice}', '$4M', 'Retail']], ['Store', ['at-risk', '{icon=db, icon-only}']]], [], ['{icon=warehouse}']);
    assert.equal(m.hub.icon, 'warehouse');
    assert.equal(m.spokes[0].icon, 'invoice');
    assert.equal(m.spokes[0].value, '$4M');
    assert.equal(m.spokes[0].group, 'Retail', 'a record is never read as a group');
    assert.equal(m.spokes[1].icon, 'database');
    assert.equal(m.spokes[1].iconOnly, true);
    assert.equal(m.spokes[1].status, 'at-risk');
  });

  test('every refusal is coached, and the item keeps its name', () => {
    const md = '<!-- @meta{layout=hub-spoke} -->\n\n## T\n\n- `{icon=building, icon-only}`\n  - Fn `{icon=lambda}`\n  - Store `{icon-only}`\n'
      + '  - Risky `{icon=bucket, at-risk}`\n  - Two `{icon=bucket}` `{icon=cloud}`\n';
    const r = rules(md);
    for (const want of ['hub-spoke-icon-only-empty-name', 'hub-spoke-unknown-icon', 'hub-spoke-icon-only-without-icon', 'hub-spoke-bad-record', 'hub-spoke-extra-record']) {
      assert.ok(r.includes(want), `${want} in ${r.join(', ')}`);
    }
    assert.match(lint(md).find((f) => f.rule === 'hub-spoke-unknown-icon').message, /function/);
    const m = model('', [['Store', ['{icon-only}']], ['Fn', ['{icon=lambda}']]], [], ['{icon=building, icon-only}']);
    assert.equal(m.hub.iconOnly, false, 'an icon-only item with no name is refused');
    assert.equal(m.spokes[0].iconOnly, false);
    assert.equal(m.spokes[1].icon, '');
  });

  test('with no icon written, and with the plugin off, the chart is the same string', () => {
    const plain = render('Warehouse', SATS);
    const offIcons = render('Warehouse', withIcons(SATS, ['{icon=invoice}', '{icon=cart, icon-only}', '{icon=mobile}']), [], ['{icon=warehouse}'], OFF);
    assert.equal(offIcons, plain);
    for (const cls of [['tiered'], ['sized']]) {
      assert.doesNotMatch(render('Hub', [['A', ['10']], ['B', ['20']], ['C', ['30']]], cls), /hub-spoke-icon/);
    }
  });

  test('an icon sits inside its disc; icon-only drops the label and keeps the name as title and description', () => {
    const out = render('Warehouse', withIcons(SATS, ['{icon=invoice}', '{icon=cart, icon-only}', null, '{icon=headphones}']), [], ['{icon=warehouse}']);
    const icons = [...out.matchAll(/<g class="hub-spoke-icon"([^>]*)>(<title>[^<]*<\/title>)?<svg x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)"/g)];
    assert.equal(icons.length, 4, 'hub, Billing, Web store, Call center');
    assert.match(icons[0][1], /data-hub/);
    assert.match(out, /data-icon="cart" data-icon-only="" data-mark-for="1"><title>Web store<\/title>/);
    assert.match(out, /data-icon="headphones" data-s="at-risk"/, 'a status icon carries the state for its ink');
    assert.doesNotMatch(out, /<text class="hub-spoke-name"[^>]*data-mark-for="1"/, 'no label beside the icon-only disc');
    assert.match(out, /<desc>[^<]*Web store/, 'the name is still in the description');
    // Each satellite icon's square sits inside its disc: corner distance under the radius.
    const discs = [...out.matchAll(/<path class="hub-spoke-node" data-mark="(\d+)"[^>]*d="M([-\d.]+),([-\d.]+)/g)];
    for (const [, attrs, , x, y, w] of icons.slice(1)) {
      const k = Number(attrs.match(/data-mark-for="(\d+)"/)[1]);
      const cx = Number(x) + Number(w) / 2;
      const cy = Number(y) + Number(w) / 2;
      const d = discs.find((q) => Number(q[1]) === k);
      // circlePath starts at the disc's leftmost point (cx - r, cy).
      const r = cx - Number(d[2]);
      assert.ok(Math.abs(Number(d[3]) - cy) < 0.05 && Number(w) / Math.SQRT2 < r * 0.8, `icon ${k} inside its disc (side ${w}, r ${r})`);
    }
  });

  test('every geometry invariant holds with icons on, in each variant', () => {
    const rec = ['{icon=invoice}', '{icon=cart, icon-only}', '{icon=mobile, icon-only}', '{icon=headphones}', '{icon=exchange}'];
    for (const cls of [[], ['sized'], ['flow-out']]) {
      const sats = withIcons(SATS.map(([l, p], i) => [l, [...(p || []), `${(i + 1) * 10}%`]]), rec);
      const m = T.parseHubSpoke(ul('Hub', sats, ['{icon=warehouse, icon-only}']), ['hub-spoke', ...cls]);
      const { meta } = T.buildHubSpoke(m, { orientation: 'landscape' });
      assert.deepEqual(meta.bad, [], `${cls}: ${meta.bad}`);
      assert.equal(meta.unresolved, 0, `${cls}: unresolved labels`);
    }
    const tiered = T.parseHubSpoke(ul('Org', [['Payments', ['{icon=payment}'], [['Card', ['{icon=credit-card, icon-only}']], ['Fraud']]], ['Data', ['{icon=database, icon-only}'], [['Lake'], ['ML']]]], ['{icon=building}']), ['hub-spoke', 'tiered']);
    const t = T.buildHubSpoke(tiered, { orientation: 'landscape' });
    assert.deepEqual(t.meta.bad, []);
    assert.match(t.html, /data-icon="building" data-hub=""/);
    assert.match(t.html, /data-icon="credit-card" data-icon-only=""/);
  });

  test('a hub with an icon fits it: the fit reserves a row, and icon-only reserves no name', () => {
    const plain = HS.hubFit({ label: 'Channel revenue', value: '$120M' }, 60);
    const iconed = HS.hubFit({ label: 'Channel revenue', value: '$120M', icon: 'coin' }, 60);
    assert.ok(iconed.r > plain.r, `${iconed.r} > ${plain.r}`);
    const only = HS.hubFit({ label: 'Channel revenue', value: '', icon: 'coin', iconOnly: true }, 60);
    assert.deepEqual(only.lines, []);
  });
});

describe('hub-spoke — the rows it owns, and nothing past them', () => {
  require('../../../lib/engine');
  const { render } = require('../../../lib/engine');
  const deck = (body, cls = 'hub-spoke') => `---\nmarp: true\n---\n\n<!-- @meta{class=${cls}} -->\n\n## T\n\n${body}`;
  const findings = (md) => require('../../../lib/authoring/lint-core').findLiteralPluginKinds(md).length;

  test('a second list after a paragraph is prose: its pills, marks and icons render', () => {
    const h = render(deck('- Hub\n  - A\n  - B\n\nSource: survey\n\n- Note `{NEW}` with `[x]` and `^{database}`\n')).html;
    assert.match(h, /class="lat-pill"/);
    assert.match(h, /class="lat-icon"/);
    assert.doesNotMatch(h, /<code>\{NEW\}<\/code>/);
  });

  test('a span that draws elsewhere is coached on a row, never a group or raw text in a name', () => {
    const md = deck('- Hub\n  - Web `^{database}` store\n  - Mobile `[x]`\n  - Call `Retail`\n');
    const h = render(md).html;
    assert.match(h, />Web store</);
    assert.doesNotMatch(h, /\^\{database\}|\[x\]/);
    assert.equal(rules(md.replace(/^---[\s\S]*?---\n\n/, '')).filter((r) => r === 'hub-spoke-inline-kind').length, 2);
  });

  test('lint counts depth the way markdown-it nests: loose lists and a three-space sibling', () => {
    // A loose list keeps its depth across the blank lines: the detail span is linted.
    assert.equal(findings(deck('- Hub\n\n  - Sat\n\n    - detail `^{awsfoo}`\n')), findings(deck('- Hub\n  - Sat\n    - detail `^{awsfoo}`\n')));
    assert.ok(findings(deck('- Hub\n  - Sat\n    - detail `^{awsfoo}`\n')) >= 1);
    // Three spaces under `  - ` is still a sibling (depth 2), so the span is the chart's.
    assert.equal(findings(deck('- Hub\n  - Sat\n   - x `^{awsfoo}`\n')), 0);
  });
});

describe('hub-spoke — icon ink under a chart finish', () => {
  const sheet = fs.readFileSync(path.join(ROOT, 'lib/plugins/chart-family/chart-family.styles.generated.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/@supports[^{]*\{/g, '');
  const rulesOf = [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1].trim(), body: m[2] }));
  const ALL = 'section:is(.chart-finish-pigment, .chart-finish-etch, .chart-finish-tone) :where(';
  const MOVERS = 'section:is(.chart-finish-etch, .chart-finish-tone) :where(';
  const PIGMENT = 'section.chart-finish-pigment :where(';
  const SLOTS = ':is([data-hue="1"], [data-hue="2"], [data-hue="3"], [data-hue="4"], [data-hue="5"], [data-hue="6"], [data-hue="7"], [data-hue="8"])';
  const bodyOf = (head, mark) => {
    const r = rulesOf.find((x) => x.sel.startsWith(`${head}${mark}),`));
    assert.ok(r, `a rule for ${mark} under ${head}`);
    return r.body;
  };
  const decl = (body, prop) => {
    const m = new RegExp(`${prop}: ([^;]*?) !important;`).exec(body);
    assert.ok(m, `no ${prop} in ${body.slice(0, 80)}`);
    return m[1];
  };

  test('each finish gives the icon the ink its disc body clears, for every slot and for a status', () => {
    // A finish repaints the disc; a fixed ink measured 1.62:1 on an etch status disc. Under etch and tone the generator
    // derives the icon's ink from the same body it gives the disc (inkOn). Pigment's disc is the slot's solid, so its
    // icon takes the solid ink curated for it (chart-solids.test.js), which is the finish's ink for a slot. One rule serves every
    // slot: the slot's body is already a value on the icon (`--finish-mark-body`), so the rule names no slot.
    assert.equal(decl(bodyOf(PIGMENT, `.hub-spoke-icon${SLOTS}`), '--hs-icon-ink'), 'var(--finish-ink)', 'pigment, every slot');
    assert.match(decl(bodyOf(MOVERS, `.hub-spoke-icon${SLOTS}`), '--hs-icon-ink'), /^light-dark\(color\(from var\(--finish-mark-light-fill\) xyz-d65 [\s\S]*?\), color\(from var\(--finish-mark-dark-fill\) xyz-d65 /, 'etch and tone, every slot: each arm reads its own level');
    // A STATUS disc under pigment is the theme's status solid, so its icon takes that status's own ink (THE STATUS
    // TRIPLET, engineering/decisions/2026-11-16-status-triplets.md), picked by the finish's percent: 0% under pigment.
    // The rule names every finish and sits outside @supports, so an engine without relative color (WebKit 17.4) still
    // gets each finish's curated status ink; etch's and tone's picked ink below overrides it where the guard passes.
    assert.equal(decl(bodyOf(ALL, '.hub-spoke-icon[data-s]'), '--hs-icon-ink'), 'light-dark(color-mix(in srgb, var(--finish-ink) var(--finish-status-k), var(--status-on-ink)), color-mix(in srgb, var(--finish-ink) var(--finish-status-k-d), var(--status-on-ink)))', 'every finish, a status');
    assert.match(decl(bodyOf(MOVERS, '.hub-spoke-icon[data-s]'), '--hs-icon-ink'), /var\(--hs-state-hue\)/, 'etch and tone, a status');
  });

  test('the icon picks its ink from the very body the finish gives its disc', () => {
    // The disc's `fill` and the icon's ink are read out of the generated sheet. A slot's disc body is `--finish-mark-body`
    // and the icon's ink is computed from that same value, so an edit to a finish's disc level reaches both.
    const slotDisc = rulesOf.find((x) => x.sel.startsWith(ALL) && x.sel.includes('[data-encodes="hue"][data-paint="fill"]') && x.body.includes('light-dark(var(--finish-mark-light-fill), var(--finish-mark-dark-fill))'));
    assert.equal(decl(slotDisc.body, 'fill'), 'light-dark(var(--finish-mark-light-fill), var(--finish-mark-dark-fill))');
    // A status disc and its icon share the status body the finish sets, at its plain level, both arms (light and dark).
    // A status mixes toward its own base (`--finish-status-base`, the plain canvas), never the finish's tinted category base.
    const statusDisc = decl(bodyOf(ALL, ':is(.hub-spoke-node, .hub-spoke-leaf)[data-s]'), 'fill');
    const statusInk = decl(bodyOf(MOVERS, '.hub-spoke-icon[data-s]'), '--hs-icon-ink');
    const [l, d] = [/^light-dark\((color-mix\(.*?var\(--finish-status\), var\(--finish-status-base\)\)), (color-mix\(.*?var\(--finish-status-d\), var\(--finish-status-base\)\))\)$/.exec(statusDisc)].flatMap((m) => (m ? [m[1], m[2]] : []));
    assert.ok(l && d, `the status disc body is a light-dark of two mixes: ${statusDisc}`);
    assert.ok(statusInk.includes(`color(from ${l} xyz-d65`) && statusInk.includes(`color(from ${d} xyz-d65`), `${statusInk} does not derive from ${statusDisc}`);
  });
});

/**
 * The seam gate: every text ink a component writes is a pair the theme contract promises as text.
 *
 * tools/check-seam.js classes every text rule in every component and plugin stylesheet against
 * lib/theme/contract.js. A RATCHET: today's violations are frozen in seam.baseline.json; a new one
 * fails, and so does a frozen entry that no longer occurs. A ground the static read cannot see is
 * `ground-unknown`, never a pass: it goes to the component matrix as a rendered cell.
 *
 * The failing arms are the recorded escapes (engineering/decisions/2026-11-29-check-the-seam.md §4 and
 * §6, T2): each one's pre-fix CSS must be caught, or be named as reachable only by rendering. The CSS
 * below is copied from the pre-fix commit where one exists on main, and reconstructed from the fix's
 * own message where the squash erased it; each fixture says which.
 */
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const seam = require('../../../tools/check-seam.js');
const { known: FROZEN, declared: DECLARED = {} } = require('./seam.baseline.json');

/** Classify one fixture sheet against the real contract (or a fixture one). */
const classify = (css, pairs) => seam.census({ sheets: ['fixture.css'], read: () => css, pairs });
const classes = (rows) => rows.map((r) => `${r.ink}${r.ground ? ` on ${r.ground}` : ''}: ${r.cls}`);

describe('seam gate: the ratchet over every stylesheet', () => {
  const rows = seam.census();

  test('it reads the whole catalog', () => {
    assert.ok(seam.listSheets().length >= 90, `only ${seam.listSheets().length} sheets`);
    assert.ok(rows.length >= 700, `only ${rows.length} text rules`);
    assert.ok(rows.some((r) => r.cls === 'ok'), 'no rule resolved to a contract pair: the reader is broken');
  });

  test('no new violation, and no stale baseline entry', () => {
    const { fresh, stale } = seam.ratchet(rows, FROZEN, DECLARED);
    assert.deepEqual(fresh, [], 'new seam violations: use a contract pair, or extend the contract with its theme-alone proof');
    assert.deepEqual(stale, [], 'stale entries in seam.baseline.json: the violation is gone, delete its line');
  });

  test('the latent legend is caught: label text inked in a 3:1 mark color, and the shipped legend is clean', () => {
    // The pre-fix shape (legend.styles.css before PR B of the golden-kernel line): a mark ink on words.
    const before = classify(".legend-label > .legend-text[data-c='c1']:not(.lat-pill) { color: var(--cat-1-mark); }");
    assert.deepEqual(classes(before), ['cat-1-mark: graphic-as-text']);
    const legend = rows.filter((r) => (r.file.endsWith('legend/legend.styles.css') || /legend-text--bare/.test(r.selector)) && seam.VIOLATIONS.has(r.cls));
    assert.deepEqual(classes(legend), []);
  });

  test('the ratchet itself fails both ways, and counts copies', () => {
    const extra = { file: 'x.css', selector: 'p', prop: 'color', ink: 'qr-ink', ground: null, cls: 'unpromised-ink' };
    assert.deepEqual(seam.ratchet([...rows, extra], FROZEN, DECLARED).fresh, [seam.rowKey(extra)]);
    assert.deepEqual(seam.ratchet(rows, { ...FROZEN, 'gone|p|color|x|?|local-ink': 1 }, DECLARED).stale, ['gone|p|color|x|?|local-ink']);
    // A copy of a frozen violation is new; fixing one of two frozen copies leaves a stale count.
    const copy = rows.find((r) => seam.VIOLATIONS.has(r.cls));
    assert.deepEqual(seam.ratchet([...rows, copy], FROZEN, DECLARED).fresh, [seam.rowKey(copy)]);
    assert.deepEqual(seam.ratchet(rows.filter((r) => r !== copy), FROZEN, DECLARED).stale, [seam.rowKey(copy)]);
  });

  test('a declaration is frozen like a violation: a new one and a removed one both fail', () => {
    const extra = { file: 'x.css', selector: 'p', prop: 'color', line: 1, ink: 'border', ground: null, cls: 'declared-decorative', declared: 'seam: decorative x' };
    assert.deepEqual(seam.ratchet([...rows, extra], FROZEN, DECLARED).fresh, ['declared|x.css|p|color|seam: decorative x|border']);
    const gone = Object.keys(DECLARED)[0];
    assert.ok(gone, 'the baseline freezes at least one declaration');
    const victim = rows.find((r) => r.declared && gone.startsWith(`${r.file}|${r.selector}|${r.prop}|${r.declared}|`));
    const without = rows.filter((r) => !(r.file === victim.file && r.rid === victim.rid));
    assert.deepEqual(seam.ratchet(without, FROZEN, DECLARED).stale, [`declared|${gone}`]);
  });

  test('a frozen declaration pins its ink, and two identical declared rules count twice', () => {
    const was = seam.declarations(classify('.a { color: var(--border); /* seam: decorative x */ }'));
    const now = classify('.a { color: var(--text-body); /* seam: decorative x */ }');
    const r = seam.ratchet(now, {}, was);
    assert.deepEqual([r.fresh.length, r.stale.length], [1, 1], JSON.stringify(r));
    const twice = seam.declarations(classify('.a { color: var(--border); /* seam: decorative x */ } .a { color: var(--border); /* seam: decorative x */ }'));
    assert.deepEqual(Object.values(twice), [2]);
  });

  test('a ground declaration never overrides a ground the rule paints itself, nor a translucent stack', () => {
    // The rule paints --bg, a ground the contract knows: the declaration is ignored and the real pair is read.
    assert.deepEqual(classes(classify('.x { background: var(--bg); color: var(--on-accent); /* seam: ground accent */ }')), ['on-accent on bg: out-of-contract']);
    // Translucent: ground-unknown, as if undeclared.
    assert.deepEqual(classes(classify('.x { background: var(--actor-color); opacity: .4; color: var(--on-accent); /* seam: ground accent */ }')), ['on-accent: ground-unknown']);
    // A kind must be a whole word, and a ground declaration that names no ground declares nothing.
    assert.equal(classify('.x { color: var(--border); /* seam: decorative-ish */ }')[0].cls, 'unpromised-ink');
    assert.equal(classify('.x { color: var(--border); /* seam: ground */ }')[0].cls, 'unpromised-ink');
  });

  test('a declared ground is classed like a painted one: a promised pair is ok, an unpromised one is still a violation', () => {
    const good = classify('.dot { background: var(--actor-color); color: var(--cat-on-mark); /* seam: ground cat-{n}-mark (inline) */ }');
    assert.equal(good.length, 12);
    assert.ok(good.every((r) => r.cls === 'ok' && /^cat-\d+-mark$/.test(r.ground)), classes(good).join('\n'));
    // The journey dot's pre-fix ink: --on-accent is promised only on --accent, so declaring the ground exposes it.
    const bad = classify('.dot { background: var(--actor-color); color: var(--on-accent); /* seam: ground cat-{n}-mark */ }');
    assert.ok(bad.length === 12 && bad.every((r) => r.cls === 'out-of-contract'), classes(bad).join('\n'));
    // An unpromised ink stays a violation under a ground declaration; only decorative or graphic set it aside.
    assert.deepEqual(classes(classify('.x { color: var(--border); /* seam: ground bg */ }')), ['border: unpromised-ink']);
    assert.deepEqual(classes(classify('.x { color: var(--border); /* seam: decorative ghost numeral */ }')), ['border: declared-decorative']);
  });

  test('a rule inside an at-rule carries it in its key', () => {
    const rows = classify('@media print { section.closing h1 { color: var(--text-display); } } section.closing h1 { color: var(--text-display); }');
    assert.equal(new Set(rows.map(seam.rowKey)).size, 2);
  });
});

describe('seam gate: the recorded escapes fail on their pre-fix CSS', () => {
  test('#1207: the categorical mark as eyebrow text (the shape at a0d9c7719, split-panel.styles.css:302 and :310-336; the squash erased the pre-fix commit)', () => {
    // The fix's own comment names the inks it replaced: `--panel-mark` on the eyebrow, `--text-secondary` on the lede.
    // The ground sits on .panel-left and the inks on its children, so the lede's pair is a rendered cell; the mark is caught.
    const rows = classify(`
      section.split-panel.cat-1 { --panel-fill: var(--cat-1-fill); --panel-mark: var(--cat-1-mark); }
      section.split-panel:is(.cat-1, .cat-2) .panel-left { background: var(--panel-fill); }
      section.split-panel:is(.cat-1, .cat-2) .panel-eyebrow { color: var(--panel-mark, var(--accent)); }
      section.split-panel:is(.cat-1, .cat-2) .panel-left p { color: var(--text-secondary); }`);
    assert.deepEqual(classes(rows), ['accent: ground-unknown', 'cat-1-mark: graphic-as-text', 'text-secondary: ground-unknown']);
  });

  test('#1640: redline status ink on a tint of itself (91913c5ff^, redline.styles.css:70-90, verbatim)', () => {
    const rows = classify(`
      section.redline ins, section.redline :is(p) ins {
        text-decoration:underline; text-decoration-thickness:2px; text-decoration-color:var(--pass);
        color:var(--pass); background:var(--pass-bg); padding:0 0.234375cqi; border-radius:var(--radius-sm);
        font-style:normal; font-weight:600;
      }
      section.redline del, section.redline s {
        text-decoration:line-through; text-decoration-thickness:2px; text-decoration-color:var(--fail);
        color:var(--fail); background:var(--fail-bg); padding:0 0.234375cqi; border-radius:var(--radius-sm);
        opacity:0.85;
      }`);
    // Since PR B of the golden-kernel line the contract PROMISES the insertion's pair (lib/theme/contract.js
    // TINT_PAIRS), so the seam reads it as a contract pair, and the escape's arm is the theme-alone gate: a
    // palette whose `pass` on `pass-bg` drops below 4.5:1 fails there (theme-contract.test.js, "#1640's
    // insertion"). The deletion's 0.85 opacity composites ink and band together: a rendered cell.
    assert.deepEqual(classes(rows), ['pass on pass-bg: ok', 'fail: ground-unknown']);
  });

  test("#1640's word-cloud words are SVG text, read from the class word-cloud emits, and never pass", () => {
    const words = seam.census().filter((r) => r.selector.includes('.wc-word'));
    assert.ok(words.length > 0, 'no .wc-word rule was read: the emitted-class scan is broken');
    assert.ok(words.every((r) => r.cls !== 'ok'), words.map((r) => `${r.file}:${r.line} ${r.cls}`).join('\n'));
  });

  test('--on-accent-secondary as text on the accent rail (48b378dae^, split-panel.styles.css:211-213)', () => {
    const rows = classify(`
      section.split-panel.watermark .panel-left > p:has(> code:only-child) { position:absolute; top:50%; transform:translateY(-50%); padding:0; margin:0; color:var(--on-accent-secondary); }
      section.split-panel.watermark .panel-left > p:has(> code:only-child) > code { color:var(--on-accent-secondary); background:none; border:none; padding:0; border-radius:0; }
      section.split-panel.watermark .panel-left > h5 { position:absolute; top:var(--sp-xl); margin:0; color:var(--on-accent-secondary); }`);
    assert.deepEqual(classes(rows), Array(3).fill('on-accent-secondary: unpromised-ink'));
  });

  test("mustard's --accent ink on the canvas: the ground is inherited, so it is a rendered cell, never a pass (glossary.styles.css:25)", () => {
    const rows = classify('section.glossary td:first-child strong { color:var(--accent); padding-right:var(--sp-md); white-space:nowrap; font-weight:600; }');
    assert.deepEqual(classes(rows), ['accent: ground-unknown']);
  });
});

describe('seam gate: how a rule is read', () => {
  const pairs = [['ink-a', 'ground-a', 'promised text', 4.5, 'text'], ['mark-a', 'ground-a', 'promised graphic', 3, 'graphic']];

  test('a promised text pair passes; the same ink on another ground does not', () => {
    const rows = classify('.a { color: var(--ink-a); background: var(--ground-a); } .b { color: var(--ink-a); background-color: var(--ground-b); }', pairs);
    assert.deepEqual(classes(rows), ['ink-a on ground-a: ok', 'ink-a on ground-b: out-of-contract']);
  });

  test('a local token reduces through every definition; one that does not reduce is a local ink', () => {
    const rows = classify(`
      .x { --my-ink: var(--ink-a); } .x.alt { --my-ink: var(--mark-a); }
      .x p { color: var(--my-ink); background: var(--ground-a); }
      .y { --odd: color-mix(in srgb, var(--ink-a) 50%, white); } .y p { color: var(--odd); }`, pairs);
    assert.deepEqual(classes(rows), ['ink-a on ground-a: ok', 'mark-a: graphic-as-text', 'var(--odd): local-ink']);
  });

  test('a variant ground, a repainted element, a translucent stack and an inherited ground are rendered cells', () => {
    const rows = classify(`
      .x { --g: var(--ground-a); } .x.alt { --g: var(--ground-b); }
      .x p { color: var(--ink-a); background: var(--g); }
      .w li { color: var(--ink-a); background: var(--ground-a); } .w li.state.pass { background: var(--ground-b); }
      .y p { color: var(--ink-a); background: var(--ground-a); opacity: .6 !important; }
      .v p { fill-opacity: var(--k); color: var(--ink-a); background: var(--ground-a); }
      .z p { color: var(--ink-a); }`, pairs);
    assert.deepEqual(rows.map((r) => r.why), ['variant ground', 'variant ground', 'opacity', 'opacity', 'inherited']);
  });

  test("a local token's fallback paints when the token is unset; a global token's never does", () => {
    const rows = classify(`
      .x { --tier-ink: var(--ink-a); } .x p { color: var(--tier-ink, var(--mark-a)); background: var(--ground-a); }
      .y p { color: var(--ink-a, var(--mark-a)); background: var(--ground-a); }`, pairs);
    assert.deepEqual(classes(rows), ['ink-a on ground-a: ok', 'mark-a: graphic-as-text', 'ink-a on ground-a: ok']);
  });

  test('derived and literal inks are violations; keywords are not inks', () => {
    const rows = classify('.a { color: color-mix(in oklab, var(--ink-a) 60%, transparent); } .b { color: white; } .c { color: inherit; } .d { color: currentColor; }', pairs);
    assert.deepEqual(rows.map((r) => r.cls), ['derived-ink', 'literal-ink']);
  });

  test('SVG fill is text on a text subject or a class JS puts on SVG text; color on an icon or spark is a graphic', () => {
    assert.ok(seam.fillIsText('section .chart text.axis'));
    assert.ok(seam.fillIsText('.chart .bar-label'));
    assert.ok(!seam.fillIsText('.chart rect.bar'));
    assert.ok(seam.fillIsText(':is(section, figure) .risk-key-number', new Set(['risk-key-number'])));
    const emitted = seam.svgTextClasses();
    for (const c of ['wc-word', 'risk-key-number', 'risk-axis', 'state-index-t', 'cart-series', 'funnel-conv', 'legend-text--bare']) assert.ok(emitted.has(c), c);
    assert.ok(!seam.fillIsText('rect.branchLabelBkg.label0'), 'a fill on a shape element is a graphic, whatever the class says');
    assert.ok(seam.colorIsGraphic('section .lat-icon'));
    assert.ok(seam.colorIsGraphic('section .fc-key-swatch'));
    assert.ok(!seam.colorIsGraphic('section .icon-label'), 'a class that only starts with icon is text');
    assert.ok(!seam.colorIsGraphic('section :where(:is(.chart-status, .fc-key-swatch))'), 'one swatch in an :is() list leaves the text classes');
    assert.deepEqual(classify('section :where(:is(.chart-status, .fc-key-swatch)) { color: white; }').map((r) => r.cls), ['literal-ink']);
    assert.ok(seam.colorIsGraphic('section.logo-wall li > .logo-mark-svg'));
    assert.ok(!seam.colorIsGraphic('.legend-label > .legend-text[data-c="c1"]'));
  });
});

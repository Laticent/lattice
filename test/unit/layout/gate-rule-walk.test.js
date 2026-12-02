/**
 * The component gate's rule walk (lib/layout/gate.js `eachRule`, behind `findUnscopedSelectors` and `gateCss`) reads the
 * CSS tokenizer's tokens (Segno P5c), so a rule boundary is one only where CSS draws it. The hand-written walk matched
 * braces by count: an escaped `\{` opened a block and a `}` inside a `(` block closed one, so a top-level rule was read as
 * nested and passed. Chromium applied it to every slide (the P5c scope oracle: 315 of 3,000 accepted sheets escaped their
 * class before this change, 0 of 6,000 after, over two seeds).
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { gateCss, findUnscopedSelectors } = require('../../../lib/layout/gate.js');

const unscoped = (css) => findUnscopedSelectors(css, 'xq').map((s) => s.selector);

test('an escaped brace opens no block, so the rule after it is read at the top level and refused', () => {
  for (const junk of ['\\{', '\\{x', '\\{;', 'a:b*/,\\{', '\\"\\{section', ')\\{', '\\{\n']) {
    const css = `section.xq .a{color:var(--fg);--q:${junk}} section{visibility:hidden}`;
    assert.deepEqual(unscoped(css), ['section'], JSON.stringify(junk));
    assert.equal(gateCss(css, 'xq').ok, false, JSON.stringify(junk));
  }
});

test('a brace inside a string or a ( block is not a rule boundary, as CSS reads it', () => {
  assert.deepEqual(unscoped('section.xq .a{content:"}"} section{x:y}'), ['section'], 'a string ends nothing');
  // `(` consumes to its own `)`, `}` included, so the second "rule" is part of the first value: there is no rule to refuse.
  assert.deepEqual(unscoped('section.xq .a{--q:(}} section{visibility:hidden}'), []);
  assert.deepEqual(unscoped('section.xq .a{--q:[}} section{visibility:hidden}'), []);
});

test('nested @media and @supports rules are still read, and a scoped sheet passes', () => {
  assert.deepEqual(unscoped('section.xq .a{color:red} @media x{section.xq .b{color:red} .leak{color:red}}'), ['.leak']);
  assert.deepEqual(unscoped('@supports (a:b){@media x{.deep{color:red}}}'), ['.deep']);
  assert.deepEqual(unscoped('section.xq .a{color:red} section.xq .b:is(.c,.d){color:blue}'), []);
  assert.equal(gateCss('section.xq .a{color:var(--fg)}', 'xq').ok, true);
});

test('every at-rule that holds rules is entered, by its real name, and an unknown one fails closed (the #3746 trio)', () => {
  // Each wraps `section{visibility:hidden}`, and Chromium applied it to every slide past the old walk, which named an
  // at-rule by splitting its head on whitespace and entered only a literal `@media` or `@supports`.
  for (const at of ['@media(min-width:1px)', '@supports(display:grid)', '@layer foo', '@layer', '@container (min-width:0px)',
    '@scope (body)', '@\\6d edia screen', '@MEDIA x', '@starting-style', '<!-- @supports selector(.xq)']) {
    const css = `section.xq .a{color:var(--fg)} ${at} {section{visibility:hidden}}`;
    assert.deepEqual(unscoped(css), ['section'], at);
    assert.equal(gateCss(css, 'xq').ok, false, at);
  }
  assert.deepEqual(unscoped('section.xq .a{color:red} @unknown x {section{color:red}}'), ['@unknown x'], 'an unknown at-rule fails closed');
  let deep = 'section{visibility:hidden}';
  for (let i = 0; i < 40; i++) deep = `@media all{${deep}}`;
  assert.equal(gateCss(`section.xq .a{color:red} ${deep}`, 'xq').ok, false, 'past the nesting cap it fails closed');
  assert.equal(gateCss('section.xq .a{color:var(--fg)} @keyframes xq-k{from{opacity:0}to{opacity:1}}', 'xq').ok, true, 'keyframes hold no selector');
});

test('a rule nested in a style rule is read as the selectors it resolves to, so one that reaches past it is refused', () => {
  // Chromium applied each of these to the other slides while the walk skipped a style rule's body.
  for (const inner of [':root:has(&) section', 'section:not(&)', '& ~ section', '& + section', '~ section', '&.a ~ section',
    '@media all { :root:has(&) section', '--, :root:has(&) section', '--a, :root:has(&) section', '--b, & ~ section:not(.x)',
    '@scope (:root:has(&)) { section', '@scope (& ~ section) { :scope',
    // Round 4: an escaped quote opened a fake string that hid `&`, and a nested root may open with a combinator.
    ':root:has(*:not(.q\\") > &) section:not([z="1"])', ":root:has(:not(.q\\') > &) section:not([z='1'])",
    '@scope (~ section) { :scope', '@scope (+ section) { *']) {
    const css = `section.xq { color:var(--fg); ${inner} { visibility:hidden } }${inner.startsWith('@') ? '}' : ''}`;
    assert.equal(gateCss(css, 'xq').ok, false, inner);
    // Under a deeper parent, a sibling of `.a` stays inside the slide; an absolute `&` still reaches past it.
    const deeper = gateCss(`section.xq { .a { ${inner} { visibility:hidden } }${inner.startsWith('@') ? '}' : ''} }`, 'xq').ok;
    assert.equal(deeper, /^(?:&|~|--b|@scope \((?:&|~|\+))/.test(inner) && !inner.includes(':root'), `.a ${inner}`);
  }
  // Each of these stays inside the parent's subtree, as CSS nesting reads it.
  for (const inner of ['&:hover', '& .a', '& > .a ~ .b', '.a', '> .a', '.a + .b', '.dark &', '&:is(.a, .b) .c', 'p:has(+ q)',
    '@media print { & .a', '@container (min-width: 1px) { .a', '& & section', '@scope (:root) { section', '--q:hover, .a']) {
    const css = `section.xq { color:var(--fg); ${inner} { color:var(--fg) } }${inner.startsWith('@') ? '}' : ''}`;
    assert.deepEqual(unscoped(css), [], inner);
  }
  // A custom property whose value holds a `{}` block is a declaration, not a rule.
  assert.deepEqual(unscoped('section.xq { --q: { a: b }; color: var(--fg) }'), []);
  // A nested `@scope` whose roots stay in the parent is read as scoped.
  for (const css of ['section.xq { @scope (.a) { img { width: 100% } } }', 'section.xq { @scope { img { width: 100% } } }',
    'section.xq { @scope (:root) { section { color: red } } }']) assert.deepEqual(unscoped(css), [], css);
  // A sibling of an element inside the slide stays inside it: the list-divider idiom (the #3746 inversion, round 3).
  for (const css of ['section.xq .a { & + .b { color:var(--fg) } }', 'section.xq .a { + .b { color:var(--fg) } }',
    'section.xq .item { & + & { color:var(--fg) } }']) assert.deepEqual(unscoped(css), [], css);
  // A rule nested in an unscoped rule is not a way out either: both are refused.
  assert.deepEqual(unscoped('section { & .a { color: red } }'), ['section', '& .a']);
  // `& &` doubles the resolved selectors each level; past the cap the rule fails closed.
  let deep = 'color:red';
  for (let i = 0; i < 8; i++) deep = `& &, .a { ${deep} }`;
  assert.equal(gateCss(`section.xq { ${deep} }`, 'xq').ok, false);
});

test('@scope rooted at the component confines its rules; any other root is entered (the #3746 inversion)', () => {
  assert.deepEqual(unscoped('@scope (section.xq) { :scope { padding: var(--sp) } img { width: 100% } }'), []);
  assert.deepEqual(unscoped('@scope (section.xq) to (.stop) { :scope ~ section { x: y } }'), []);
  assert.deepEqual(unscoped('@scope (section.xq, body) { img { width: 100% } }'), ['img'], 'every root must carry the class');
  assert.deepEqual(unscoped('@scope { img { width: 100% } }'), ['img'], 'no root list: the parent of the <style>');
  // An at-rule inside a scoped @scope is still checked.
  assert.equal(gateCss('@scope (section.xq) { @page { size: a3 } }', 'xq').ok, false);
});

test('an at-rule that names something every slide shares needs the component prefix; @page fails closed (round 2)', () => {
  // `@property --color-text { … initial-value: red }` turned every slide red in Chromium.
  // A dashed registration is refused even with the prefix: a component named `fs` would own `--fs-body` (round 3).
  const refused = ['@property --color-text { syntax: "<color>"; inherits: false; initial-value: red }',
    '@property --xq-angle { syntax: "<angle>"; inherits: false; initial-value: 0deg }', '@property --x\\71-a { syntax: "*"; inherits: false }',
    '@keyframes spin { from { opacity: 0 } }', '@-webkit-keyframes spin { from { opacity: 0 } }', '@keyframes "spin" { to { opacity: 0 } }',
    '@counter-style decimal { system: numeric; symbols: "0" "1" }', '@font-face { font-family: Inter; src: url(data:font/woff2;base64,AA) }',
    '@font-face { font-family: "xq-ok", Inter; src: url(data:,) }', '@font-palette-values --p { font-family: Inter }',
    '@page { size: a3 }', '@view-transition { navigation: auto }'];
  for (const at of refused) assert.equal(gateCss(`section.xq .a{color:var(--fg)} ${at}`, 'xq').ok, false, at);
  const kept = ['@keyframes xq-spin { to { opacity: 0 } }', '@font-face { font-family: XQ-Face; src: url(data:,) }',
    '@keyframes "xq-spin" { to { opacity: 0 } }', '@counter-style xq-dots { system: cyclic; symbols: "*" }',
    '@font-face { font-family: "xq-face"; src: url(data:,) }', '@font-face { font-family: xq-face; src: url(data:,) }',
    '@font-feature-values Inter { @styleset { nice: 2 } }'];
  for (const at of kept) assert.deepEqual(unscoped(`section.xq .a{color:var(--fg)} ${at}`), [], at);
  // The finding says what to do.
  const [named] = gateCss('section.xq{} @keyframes spin{to{opacity:0}}', 'xq').findings.filter((f) => f.rule === 'scope');
  assert.match(named.message, /start the name with xq-/);
  const [at] = gateCss('section.xq{} @function --f() { result: 1px }', 'xq').findings.filter((f) => f.rule === 'scope');
  assert.match(at.message, /^at-rule "@function --f\(\)" is not one the gate can scope/);
  // A component named after a house namespace, or under one, cannot own it: `lattice-…` keyframes are Lattice's own.
  assert.equal(gateCss('section.lattice{} @keyframes lattice-image-pending-release { to { opacity: 0 } }', 'lattice').ok, false);
  assert.equal(gateCss('section.lattice-image{} @keyframes lattice-image-pending-release { to { opacity: 0 } }', 'lattice-image').ok, false);
  assert.equal(gateCss('section.fa-solid{} @font-face { font-family: fa-solid-900; src: url(data:,) }', 'fa-solid').ok, false);
  // A keyframes name is case-sensitive, so `XQ-Pulse` is not `xq-…`; a font family is not, so `XQ-Face` is `xq-face`.
  assert.equal(gateCss('section.xq{} @keyframes XQ-Pulse { to { opacity: 0 } }', 'xq').ok, false);
});

test('every dashed shared name Lattice ships sits in a house namespace the gate reserves', () => {
  // A new `@keyframes acme-x` in a shipped sheet would let a component named `acme` override it: add `acme` to
  // HOUSE_NAMESPACES (lib/layout/gate.js) in the same change.
  const fs = require('node:fs');
  const { execFileSync } = require('node:child_process');
  const { stripComments } = require('../../../lib/core/css-scan.js');
  const { HOUSE_NAMESPACES } = require('../../../lib/layout/gate.js');
  const root = `${__dirname}/../../..`;
  const files = execFileSync('git', ['ls-files', '*.css'], { cwd: root, encoding: 'utf8' }).split('\n').filter((f) => f && !f.startsWith('docs/'));
  const names = new Set();
  for (const f of files) {
    const css = stripComments(fs.readFileSync(`${root}/${f}`, 'utf8'));
    for (const m of css.matchAll(/@(?:-[a-z]+-)?(?:keyframes|counter-style)\s+["']?([\w-]+)/g)) names.add(m[1]);
    for (const face of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
      const fam = /font-family\s*:\s*([^;]+)/.exec(face[1]);
      if (fam) for (const n of fam[1].split(',')) names.add(n.trim().replace(/^["']|["']$/g, ''));
    }
  }
  assert.ok(names.size > 10, `${names.size} names read`);
  const outside = [...names].filter((n) => n.includes('-') && !HOUSE_NAMESPACES.has(n.toLowerCase().split('-')[0]));
  assert.deepEqual(outside, []);
});

test('a part is scoped only by the class outside every ( ), with no sibling combinator right after it (round 2)', () => {
  // Chromium applied each of these to the other slides (the round-2 scope oracle).
  for (const sel of ['section:not(.xq)', ':is(section.xq, section)', 'section.xq ~ section', 'section.xq+section', ':root:has(.xq) section',
    'section:where(.xq) ~ section']) {
    assert.deepEqual(unscoped(`${sel}{visibility:hidden}`), [sel], sel);
  }
  for (const sel of ['section.xq', '.xq .a', 'section.xq > .a ~ .b', 'section.xq .a + .b', 'section.xq:not(.a) .b', 'section.xq[data-x="a,b"]',
    'section.xq:where([data-family="tall"], [data-family="strip"]) > .a']) {
    assert.deepEqual(unscoped(`${sel}{color:var(--fg)}`), [], sel);
  }
});

test('a selector nested past 32 levels of ( fails closed, and a sheet past the work budget fails closed', () => {
  const nest = (n) => `section.xq ${':is('.repeat(n)}.a${')'.repeat(n)}{color:var(--fg)}`;
  assert.deepEqual(unscoped(nest(32)), []);
  assert.equal(unscoped(nest(33)).length, 1);
  // 64 wide parents × deep selectors × many children multiplied the work (20 s on 20 KB; the #3746 inversion, round 4).
  const parent = Array.from({ length: 64 }, (_, i) => `section.xq ${':is('.repeat(30)}.p${i}${')'.repeat(30)}`).join(', ');
  const kids = Array.from({ length: 300 }, (_, i) => `.b${i}{color:var(--fg)}`).join(' ');
  const findings = gateCss(`${parent} { ${kids} }`, 'xq').findings.filter((f) => f.rule === 'scope');
  assert.ok(findings.length >= 1 && /too large for the gate/.test(findings[findings.length - 1].message), JSON.stringify(findings.slice(-1)));
  // A budget spent inside an `@scope` root check must still fail the sheet: it passed with no finding while Chromium hid
  // every other slide (the #3746 checker, round 5).
  const scopes = Array.from({ length: 80 }, () => '@scope (.k) { img { color: var(--fg) } }').join(' ');
  const css = `${parent} { ${scopes} @scope (~ section) { :scope { visibility: hidden } } } @scope (body) { section { visibility: hidden } }`;
  const g = gateCss(css, 'xq');
  assert.equal(g.ok, false);
  assert.ok(g.findings.some((f) => /too large for the gate/.test(f.message)));
});

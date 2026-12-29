// The CSS Compose draws its pills, sparks, avatars, icons and videos with is picked out of the engine's stylesheet at build
// time (tools/inline-object-css.js), so the Studio never walks the preview frame's rules to find it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { inlineObjectCss, engineObjectCss, CONTEXT_PROPERTIES } = require('../../../tools/inline-object-css.js');

const ROOT = path.resolve(__dirname, '../../..');
const pick = async (css) => inlineObjectCss(css, (await import('../../../lib/core/css-rules.mjs')).cssRules(css));

test('an object rule is kept with its wrappers, and nothing else is', async () => {
  const { rules } = await pick(`
    .fey-pill{color:red}
    h2{color:blue}
    @media (min-width:1px){ @supports (gap:1px){ .fey-icon{gap:1px} .other{gap:1px} } }
    @layer x{ .fey-pill{color:green} }
    @media print{ .unrelated{color:blue} }
  `);
  assert.deepEqual(rules, ['.fey-pill{color:red}', '@media (min-width:1px){@supports (gap:1px){.fey-icon{gap:1px}}}']);
});

test('a layout that colors a pill from context is named; one that styles the pill itself is not', async () => {
  const { contextClasses } = await pick(`
    section.kpi.attention > ol > li{--fey-pill-bg:red}
    section.cards .fey-pill{--fey-pill-bg:red}
    section.table td{color:red}
    @media (min-width:1px){ section.ops > ol > li{--fey-pill-ink:red} }
  `);
  assert.deepEqual(contextClasses.sort(), ['attention', 'kpi', 'ops']);
});

test('the engine rules carry the ancestry Compose draws an object in', async () => {
  const { rules } = await engineObjectCss('section .fey-pill{color:red}');
  assert.deepEqual(rules, ['article.feybon > section .fey-pill{color:red}']);
});

test('no built-in palette styles an object, so the engine sheet holds every rule there is', async () => {
  const dir = path.join(ROOT, 'palettes');
  for (const name of fs.readdirSync(dir)) {
    const file = path.join(dir, name, `${name}.css`);
    if (!fs.existsSync(file)) continue;
    const { rules, contextClasses } = await pick(fs.readFileSync(file, 'utf8'));
    assert.deepEqual([rules, contextClasses], [[], []], `${name} styles an inline object, which Compose would not see: put the rule in the engine's CSS`);
  }
});

test('the context properties are the ones Compose carries (pill-context.ts)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'docs/src/lib/compose/pill-context.ts'), 'utf8');
  const list = src.match(/CONTEXT_PROPS = \[([^\]]+)\]/)[1].match(/--[\w-]+/g);
  assert.deepEqual(CONTEXT_PROPERTIES, list);
});

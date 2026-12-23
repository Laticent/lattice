/**
 * The build's writer for a built-in finish (portable-packages §3.6). Split out of
 * lib/finishes/finish-generate.js so the Studio, which imports that module on its eager path,
 * does not carry code only `tools/build-packages-index.js` runs. Same layer plan, engine tokens.
 */
const gen = require('./finish-generate.js');
const { bakeSpec } = require('./finish-bake-spec.js');

/**
 * A built-in finish's rule, as the build writes it into base.finish.css: the one-class selector
 * `section.finish-<name>` (plus its finish surfaces, finish-generate.js `FINISH_SURFACES`), every slot family declared (an unused one is `none`, so a built-in finish never
 * inherits a sibling's stray layer), and each face-variant slot as a rich default plus an
 * `--fin-*-opaque` mirror for base.finish.css's OPAQUE FLIP. One layer per line.
 */
function generateBuiltinFinishCss(name, recipe) {
  const { layerPlan, ENGINE_TOKENS, list, withSurfaces, SURFACE_LAYERS } = gen._builtinInternals;
  const safe = gen.safeFinishSlug(name);
  if (safe !== name) throw new Error(`finish-generate: "${name}" is not a finish name`);
  const r = gen.coerceRecipe(recipe);
  const rich = layerPlan(r, 'rich', ENGINE_TOKENS);
  const opaque = layerPlan(r, 'opaque', ENGINE_TOKENS);
  const block = (layers) => (layers.length > 1 ? `\n    ${layers.join(',\n    ')}` : ` ${list(layers)}`);
  const decl = (prop, value) => `  ${prop}:${value};`;
  const slot = (d) => {
    const i = d.indexOf(':');
    return decl(d.slice(0, i), ` ${d.slice(i + 1)}`);
  };
  const lines = [
    `${withSurfaces(`section.finish-${safe}`)} {`,
    decl('--fin-texture', block(rich.texture)),
    decl('--fin-texture-opaque', block(opaque.texture)),
    decl('--fin-wash', block(rich.wash)),
    decl('--fin-wash-opaque', block(opaque.wash)),
    decl('--fin-size', ` ${rich.size.join(', ')}`),
    decl('--fin-position', ` ${rich.size.map(() => 'top left').join(', ')}`),
    decl('--fin-repeat', ` ${rich.repeat.join(', ')}`),
  ];
  if (rich.mark.text) {
    lines.push(decl('--fin-mark', ' none'), decl('--fin-mark-opaque', ' none'), ...rich.mark.text.filter((d) => !d.startsWith('--fin-mark:')).map(slot));
  } else {
    lines.push(decl('--fin-mark', block(rich.mark.image)), decl('--fin-mark-opaque', block(opaque.mark.image)), ...rich.mark.slots.map(slot), decl('--fin-mark-text', ' ""'));
  }
  lines.push(decl('--fin-edge', ` ${rich.edge}`), decl('--fin-edge-opaque', ` ${opaque.edge}`), ...rich.edgeSlots.map(slot), decl('--fin-bake', ` ${bakeSpec(r)}`), `  ${SURFACE_LAYERS};`, '}');
  return lines.join('\n');
}

/**
 * The ENGINE flip, as base.finish.css's generated region carries it. `surfaces` is
 * finish-generate.js `FINISH_SURFACES`: a split slide's panels re-declare the rich face on
 * themselves, so the flip has to reach them too.
 */
function engineFlipCss(surfaces) {
  const body = (target, indent) => gen.exportFlipDecls(target).map((d) => `${indent}${d};`).join('\n');
  return [
    '@media print {',
    '  section.finish,',
    `  section.finish ${surfaces} {`,
    body('print', '    '),
    '  }',
    '}',
    'section.finish.lattice-exporting,',
    `section.finish.lattice-exporting ${surfaces} {`,
    body('raster', '  '),
    '}',
  ].join('\n');
}

module.exports = { generateBuiltinFinishCss, engineFlipCss };

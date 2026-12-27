/**
 * The preview runtime's PARTS, as the build makes them (lib/runtime/parts/table.mjs says what a part is and who loads it).
 *
 * Two halves, both read by tools/build-runtime.js:
 *   LAZY_PARTS   an esbuild plugin for the preview runtime: each module that lives in a part resolves to a stand-in.
 *   partBuilds   the parts themselves, one classic script each, `dist/feybon-part-<name>-min.js`.
 *
 * What goes in which part is `CONTENTS`, and what the runtime keeps in its place is `STAND_INS`. A module moved to a part
 * must have NO other importer in the runtime, or it comes back: test/unit/runtime/runtime-parts.test.js reads the finished
 * bundle's module list and fails on any module lib/runtime/parts/startup.json does not name.
 */
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const LAZY = path.join(ROOT, 'lib', 'runtime', 'parts', 'parts-lazy.js');
const at = (p) => JSON.stringify(path.join(ROOT, p));
const { PASSES } = require('../lib/plugins/passes.generated.js');

/** The layouts whose transformer lives whole in a part: transformer file → part. */
const TRANSFORMERS = {
  'logo-marks': 'tiles',
  collage: 'tiles',
  wifi: 'qr',
  contact: 'qr',
  'gift-card': 'qr',
  'qr-general': 'qr',
};
const transformersOf = (part) => Object.keys(TRANSFORMERS)
  .filter((t) => TRANSFORMERS[t] === part)
  .map((t) => `${JSON.stringify(t)}: require(${at(`lib/transformers/${t}.js`)})`)
  .join(', ');

/** Part name → its entry module. */
const CONTENTS = {
  graph: `
    const trama = require('@laticent/trama');
    const { installStateChartLayout } = require(${at('lib/plugins/chart-family/kinds/state-chart/state-chart.layout.js')});
    const { installFlowchartLayout } = require(${at('lib/plugins/chart-family/kinds/flowchart/flowchart.layout.js')});
    module.exports = {
      trama,
      installStateChartLayout: (doc, _kernel, opts) => installStateChartLayout(doc, trama.graphLayoutKernel, opts),
      installFlowchartLayout: (doc, _kernel, opts) => installFlowchartLayout(doc, trama.graphLayoutKernel, opts),
    };`,
  callouts: `module.exports = { pictureCallouts: require(${at('lib/transformers/picture-callouts.js')}) };`,
  tiles: `module.exports = { ${transformersOf('tiles')} };`,
  ink: `
    const { ROUGH_INK_STRUCTURES, pathsForPlan } = require(${at('lib/core/rough-ink.js')});
    module.exports = { ROUGH_INK_STRUCTURES, pathsForPlan };`,
  qr: `module.exports = { ${transformersOf('qr')}, qrSvg: require(${at('lib/layouts/connect/_qr-card/qr.js')}).qrSvg };`,
  drawn: `
    const { PASSES } = require(${at('lib/plugins/passes.generated.js')});
    const { drawShimFor } = require(${at('lib/plugins/draw-shims.mjs')});
    module.exports = { passes: Object.fromEntries(PASSES.map((p) => [p.name, p.createPass])), drawShimFor };`,
};

const lazy = (body) => `const lazy = require(${JSON.stringify(LAZY)}); module.exports = ${body};`;
/** Repo path of a module in a part → what the preview runtime holds instead. Names and selectors are read here, in Node. */
const STAND_INS = {
  'lib/plugins/chart-family/kinds/state-chart/state-chart.layout.js': () => lazy("{ installStateChartLayout: lazy.lazyCall('graph', 'installStateChartLayout') }"),
  'lib/plugins/chart-family/kinds/flowchart/flowchart.layout.js': () => lazy("{ installFlowchartLayout: lazy.lazyCall('graph', 'installFlowchartLayout') }"),
  'lib/transformers/picture-callouts.js': () => lazy(`lazy.lazyCallouts(${JSON.stringify(require('../lib/transformers/picture-callouts.js').GRID_ATTR)})`),
  'lib/core/rough-ink.js': () => lazy('lazy.lazyInk()'),
  'lib/plugins/passes.generated.js': () => lazy(`{ PASSES: [${PASSES.map((p) => `lazy.lazyPass(${JSON.stringify(p.name)}, ${JSON.stringify(p.fences)})`).join(', ')}] }`),
  // The stand-in for a library an embedding page draws: only the plugin's own pass asks for it, so it is in that part.
  'lib/plugins/draw-shims.mjs': () => `import lazy from ${JSON.stringify(LAZY)}; export const drawShimFor = (name, ...rest) => lazy.getPart('drawn')?.drawShimFor(name, ...rest) ?? null;`,
  ...Object.fromEntries(Object.entries(TRANSFORMERS).map(([file, part]) => [`lib/transformers/${file}.js`, () => {
    const { name, selector } = require(`../lib/transformers/${file}.js`);
    return lazy(`lazy.lazyTransformer(${[part, file, name, selector].map((v) => JSON.stringify(v)).join(', ')})`);
  }])),
  // The video card's code. Only a slide Marp rendered composes its card in the browser (lib/runtime/video-card.js), and no
  // preview holds one: the engine composed the card, code and all.
  'lib/layouts/connect/_qr-card/qr.js': () => lazy("{ qrSvg: (...args) => lazy.getPart('qr')?.qrSvg(...args) ?? '' }"),
  // The fluid viewer's chart redraw: only a `feybon --fluid` export boots it, and no preview does (build-runtime.js
  // PREVIEW_FILE). Its three calls did nothing here, so nothing is what they are.
  'lib/runtime/chart-redraw.js': () => 'const none = () => {}; module.exports = { snapshotCharts: none, redrawCharts: none, printCharts: none };',
};

const repoPath = (p) => path.relative(ROOT, p).split(path.sep).join('/');

const LAZY_PARTS = {
  name: 'lazy-parts',
  setup(build) {
    build.onLoad({ filter: /[\\/]lib[\\/].*\.m?js$/ }, (args) => {
      const make = STAND_INS[repoPath(args.path)];
      return make ? { contents: make(), loader: 'js', resolveDir: path.dirname(args.path) } : undefined;
    });
    // index.js names Trama's kernel to hand it to the two graph layouts. The graph part passes its own copy.
    build.onResolve({ filter: /^@laticent\/trama$/ }, (args) => (
      repoPath(args.importer) === 'lib/runtime/index.js' ? { path: 'trama', namespace: 'feybon-part-trama' } : undefined));
    build.onLoad({ filter: /.*/, namespace: 'feybon-part-trama' }, () => ({ contents: 'module.exports = { graphLayoutKernel: null };', loader: 'js' }));
  },
};

/** Inside a part: every module the runtime lends (lib/runtime/parts/shared.js) stays a `require` the runtime answers. */
const LENT = Object.keys(require('../lib/runtime/parts/shared.js'));
const lentModules = (part) => ({
  name: 'lent-modules',
  setup(build) {
    build.onResolve({ filter: /.*/ }, async (args) => {
      if (args.pluginData?.lent || args.kind === 'entry-point' || !/^[.@/]/.test(args.path)) return undefined;
      if (LENT.includes(args.path)) return { path: args.path, external: true };
      // Trama is the graph part's own. The callouts part, which loads after it, borrows that copy.
      if (args.path === '@laticent/trama' && part !== 'graph') return { path: 'trama', namespace: 'feybon-part-trama' };
      if (!args.path.startsWith('.') && !path.isAbsolute(args.path)) return undefined;
      const { path: file } = await build.resolve(args.path, { kind: args.kind, resolveDir: args.resolveDir, importer: args.importer, pluginData: { lent: true } });
      const id = `./${repoPath(file)}`;
      return LENT.includes(id) ? { path: id, external: true } : undefined;
    });
    build.onLoad({ filter: /.*/, namespace: 'feybon-part-trama' }, () => ({ contents: "module.exports = require('part:graph').trama;", loader: 'js' }));
    build.onResolve({ filter: /^part:/ }, (args) => ({ path: args.path, external: true }));
  },
});

/** One esbuild options object per part. `base` is the minified build's options, `plugins` its plugins. */
const partBuilds = (base, plugins) => Object.entries(CONTENTS).map(([name, contents]) => ({
  name,
  options: {
    ...base,
    entryPoints: undefined,
    stdin: { contents, resolveDir: ROOT, sourcefile: `feybon-part-${name}.js`, loader: 'js' },
    format: 'cjs',
    plugins: [lentModules(name), ...plugins],
    // A function, not a module: the runtime calls it on first use (lib/runtime/parts/parts-lazy.js `getPart`).
    banner: { js: `/*! feybon-part-${name}-min.js — generated by tools/build-runtime.js, do not edit. A part of the docs preview runtime, loaded when a slide needs it. SPDX-License-Identifier: AGPL-3.0-only. (c) 2025-2026 Laticent */\nObject.hasOwn(globalThis,"FeybonRuntimeParts")||(globalThis.FeybonRuntimeParts={});FeybonRuntimeParts[${JSON.stringify(name)}]=function(require){var module={exports:{}},exports=module.exports;` },
    footer: { js: 'return module.exports};' },
  },
}));

module.exports = { CONTENTS, LAZY_PARTS, STAND_INS, partBuilds, repoPath };

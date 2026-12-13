// .dependency-cruiser.docs.cjs
//
// Import cycles in the Studio and the docs site (docs/src) and the desktop app's scripts: the code the
// main config (.dependency-cruiser.cjs, lib/ + tools/) never reads. Run by tools/quality-areas.js as
// part of `npm run quality`. It reads the `@/` alias from tsconfig.depcruise-docs.json, not docs/tsconfig.json
// (whose `extends` needs the docs install), so it runs without the docs install (the CI lint job installs the root only). Type-only imports are
// left out (tsPreCompilationDeps: false): they vanish at build time and cannot form a runtime cycle.
// See engineering/quality-assessment.md.

module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'A dependency cycle makes change impact impossible to reason about locally. A lazy half that needs its loader takes it as a parameter or from a leaf module, never by importing the loader back.',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(node_modules|dist|test|e2e)/|\\.(test|spec)\\.[cm]?[jt]sx?$|/vendor/' },
    tsPreCompilationDeps: false,
    combinedDependencies: false,
    progress: { type: 'none' },
    tsConfig: { fileName: 'tsconfig.depcruise-docs.json' },
    enhancedResolveOptions: { extensions: ['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json'] },
  },
};

/**
 * tools/lib/share-esm.js — an esbuild plugin for the docs site's pre-bundled cores
 * (docs/src/playground/*.generated.js): every ES module under lib/ or docs/src/lib/<pkg>/dist that a core reaches
 * stays an import of its source file, so Vite serves the one copy the Studio already holds instead of a second one
 * inlined into the core. First written for the read-along core (#4165); lifted here so each core builder reuses it.
 *
 * SHARED ES MODULES STAY EXTERNAL. The kernel reaches the Segno reader, Cadenza,
 * Ordito and engine `.mjs` modules (meta-door, front-matter-keys, the plugin grammar tables …) that the
 * Studio already imports from source. Inlined, this bundle shipped a second copy of each in the Studio's
 * idle warm-up (sourcemap count, 2026-12-13, perf/studio-chunk-dedupe). Left external, each becomes an
 * `import` of the source file, and Vite serves the one copy the page shares. Only ES modules qualify:
 * Vite resolves an import of one the same way from any importer.
 *
 * Most callers are CommonJS, and esbuild cannot emit an external `require()` into ESM (it emits a
 * `__require` call that throws in a browser). So a require reads the module through a proxy that
 * re-exports it, which esbuild hoists to a top-level `import`. The proxy names ONLY what its caller
 * destructures (`const { a, b } = require(…)`): an `export *` keeps every export of the shared module
 * alive, and Rolldown then ships the parts the Studio's startup chunks had tree-shaken (+9.7 KB raw of
 * Ordito on startup, measured). A caller that reads it any other way
 * (a CommonJS door's `module.exports = require(…)`) gets `export *`.
 */

const fs = require('fs');
const path = require('path');

/**
 * @param {{ root: string, outFile: string }} where  the repo root, and the generated file the core is written to
 *   (its folder is where the external specifiers start from)
 * @returns {import('esbuild').Plugin}
 */
function shareEsm({ root: ROOT, outFile }) {
  const OUT_DIR = path.dirname(outFile);
  const isSharedEsm = (file) => file.endsWith('.mjs') && (file.startsWith(path.join(ROOT, 'lib') + path.sep) || /[\\/]docs[\\/]src[\\/]lib[\\/][^\\/]+[\\/]dist[\\/]/.test(file));
  const toPosix = (p) => p.split(path.sep).join('/');
  const specifierFor = (file) => {
    const rel = toPosix(path.relative(OUT_DIR, file));
    return rel.startsWith('.') ? rel : `./${rel}`;
  };
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // The names one importer reads from one specifier: `const { a, b: c } = require(spec)` or `require(spec).a`.
  // Null when ANY mention of `require(spec)` in the file, a comment included, is neither: then the proxy
  // re-exports everything, so a missed read can never come back undefined.
  function destructuredNames(importer, spec) {
    const src = fs.readFileSync(importer, 'utf8');
    const q = `['"]${escapeRe(spec)}['"]`;
    // Every mention counts, a backtick one included: esbuild reads `require(\`x\`)` with no substitution as the same
    // static require, so an uncounted one would share this proxy and read a name it never re-exports.
    const all = src.match(new RegExp(`require\\(\\s*[\`'"]${escapeRe(spec)}[\`'"]\\s*\\)`, 'g')) || [];
    const plain = [...src.matchAll(new RegExp(`(?:const|let|var)\\s*\\{([^{}]*)\\}\\s*=\\s*require\\(\\s*${q}\\s*\\)`, 'g'))];
    const member = [...src.matchAll(new RegExp(`require\\(\\s*${q}\\s*\\)\\.([A-Za-z_$][\\w$]*)`, 'g'))];
    if (!all.length || plain.length + member.length !== all.length) return null;
    const names = new Set(member.map((m) => m[1]));
    for (const m of plain) {
      for (const part of m[1].split(',')) {
        const t = part.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').trim();
        if (!t) continue;
        const name = t.split(/\s*[:=]\s*/)[0];
        if (!/^[A-Za-z_$][\w$]*$/.test(name)) return null;
        names.add(name);
      }
    }
    return [...names].sort();
  }
  return {
    name: 'share-esm',
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.pluginData === 'share-esm' || args.kind === 'entry-point') return undefined;
        const r = await build.resolve(args.path, { resolveDir: args.resolveDir, kind: args.kind, importer: args.importer, pluginData: 'share-esm' });
        if (r.errors.length || r.external || !isSharedEsm(r.path)) return undefined;
        // An `import` stays an `import`: the bundler sees its names.
        if (args.kind === 'import-statement' || args.namespace === 'share-esm') return { path: specifierFor(r.path), external: true };
        // A require reads the module through a proxy per (module, names). ROOT-relative: the namespace path
        // lands in the output's comments, and the bytes must not name the checkout.
        const names = args.kind === 'require-call' ? destructuredNames(args.importer, args.path) : null;
        if (process.env.SHARE_DEBUG && !names) console.error('[share-esm] export *', args.kind, path.relative(ROOT, args.importer), args.path);
        return { path: `${toPosix(path.relative(ROOT, r.path))}${names ? `?${names.join(',')}` : ''}`, namespace: 'share-esm' };
      });
      build.onLoad({ filter: /.*/, namespace: 'share-esm' }, (args) => {
        const [rel, list] = args.path.split('?');
        const spec = JSON.stringify(specifierFor(path.join(ROOT, rel)));
        if (list !== undefined) return { contents: `export { ${list.split(',').join(', ')} } from ${spec};\n`, loader: 'js', resolveDir: OUT_DIR };
        // `export default …`, `export { x as default }` and `export { default } from …` all give the module a default.
        const hasDefault = /\bexport\s+default\b|\bas\s+default\b|\bexport\s*\{[^}]*\bdefault\b/.test(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
        return { contents: `export * from ${spec};${hasDefault ? `\nexport { default } from ${spec};` : ''}\n`, loader: 'js', resolveDir: OUT_DIR };
      });
    },
  };
}

module.exports = { shareEsm };

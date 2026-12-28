---
origin: 2780
priority: P3
recorded: 2026-10-18
area: infra
severity: low
swimlane: engineering/decisions/2026-10-18-on-demand-styles.md §9
source: https://github.com/Laticent/feybon/pull/2780
---

# Slim the npm tarball: minify the two bundles, drop duplicate fonts and Mermaid variants

why now   — the tarball is 25.6 MB packed and 81.1 MB unpacked (2026-12-28, after #4586 took out the inline source maps and the files only the website and kits read). Most of the gain first measured for minifying was those maps, so measure it again. Exact-duplicate fonts and three Mermaid bundles are another 3 to 4 MB.
where     — measurements and method: engineering/decisions/2026-10-18-on-demand-styles.md §10. dist/feybon.js (7.7 MB, 4.6 MB minified), dist/feybon-runtime.js (3.4 MB, 1.7 MB), lib/plugins/mermaid/vendor (zenuml, cli assets, TTF copies), dist/fonts and lib/plugins/math/vendor (byte-identical KaTeX and weight-named font copies). Keep the license comments; do not minify lib/ sources.
done when — npm pack --dry-run --json reports a smaller tarball, the integration tier passes with the minified CLI, and no public export (dist/feybon.css, dist/feybon-runtime.js) disappeared.
evidence  — npm pack size before and after; node feybon.js on the gallery deck with the minified bundle.
verify    — tier 1 independent checker: it changes what every install runs, and it renames font files the CSS names.

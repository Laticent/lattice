---
origin: 4304
priority: P3
recorded: 2026-12-18
area: infra
severity: low
swimlane: tools/merge-eligible.mjs
deferred: off-path — none of the 85 sites is on npm run build or a hook, and fixing them is a 65-file sweep with its own Windows evidence, not the build break this PR fixes
source: https://github.com/Laticent/lattice/pull/4304
---

# 85 hand-built `file://${path}` URLs in 65 tool files break on Windows

why now   — #4304 fixed every `import(path.join(...))`, which stopped `npm run build` on Windows. Its checker and
            re-sweep found a second pattern of the same kind: a file URL built by string, `file://${somePath}`. On
            Windows the path starts with `D:\`, so the string is not a valid file URL. Two shapes:
            - `if (import.meta.url === \`file://${process.argv[1]}\`) main();` (merge-eligible.mjs, stop-merges.mjs,
              stop-billing-probe.mjs, parser-bakeoff/*): on Windows the two never match, so `main()` silently does not
              run and the tool exits 0 having done nothing.
            - `page.goto(\`file://${html}\`)` (type-voice-audit.mjs, chart-structure-census.js, parser-bakeoff/
              languages-browsers.mjs, …): the browser is handed a malformed URL.
            None is on `npm run build` or a hook today (#4304's Windows run built clean), so nothing is red.
where     — `grep -rnE 'file://\$\{' tools docs/scripts lib --include=*.mjs --include=*.js` (85 sites, 65 files on
            2026-12-18).
done when — each builds its URL with `pathToFileURL(p).href` (entry checks: `import.meta.url ===
            pathToFileURL(process.argv[1]).href`), and the grep above finds none.
evidence  — the grep count; a Windows run of one entry-checked tool that now does its work.

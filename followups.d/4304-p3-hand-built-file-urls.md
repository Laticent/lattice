---
origin: 4304
priority: P3
recorded: 2026-12-18
area: infra
severity: low
swimlane: tools/merge-eligible.mjs
deferred: off-path — none of the 257 sites (85 + 103 file-URL strings, 69 test imports) is on npm run build or a hook, and fixing them is a 182-file sweep that needs its own Windows test run, not the build break this PR fixes
source: https://github.com/Laticent/lattice/pull/4304
---

# Windows file paths still handed to `import()` or built into `file://` strings: tools/ and test/

why now   — #4304 fixed every `import(path.join(...))`, which stopped `npm run build` on Windows. Its checker and
            re-sweep found a second pattern of the same kind: a file URL built by string, `file://${somePath}`. On
            Windows the path starts with `D:\`, so the string is not a valid file URL. Two shapes:
            - `if (import.meta.url === \`file://${process.argv[1]}\`) main();` (merge-eligible.mjs, stop-merges.mjs,
              stop-billing-probe.mjs, parser-bakeoff/*): on Windows the two never match, so `main()` silently does not
              run and the tool exits 0 having done nothing.
            - `page.goto(\`file://${html}\`)` (type-voice-audit.mjs, chart-structure-census.js, parser-bakeoff/
              languages-browsers.mjs, …): the browser is handed a malformed URL.
            test/ has both shapes and #4304 left them alone: 69 `import(path.join|resolve(...))` sites in 39
            files (e.g. test/unit/export/tx3g.test.js, test/integration/export/steps-export.test.js) and 103
            `file://${...}` strings in 79 files. No test runs on Windows today (the Windows suites run the build,
            the CLI confinement checks and named Playwright specs), so nothing is red; a unit run on Windows would be.
            None of this is on `npm run build` (#4304's Windows run built clean).
where     — on 2026-12-18:
            `grep -rnE 'file://\$\{' tools docs/scripts lib test --include=*.mjs --include=*.js` (85 sites in 65 files
            outside test/, 103 in 79 files in test/);
            `grep -rnE 'import\((path\.)?(join|resolve)\(' test --include=*.mjs --include=*.js` (69 sites, 39 files).
done when — each builds its URL with `pathToFileURL(p).href` (entry checks: `import.meta.url ===
            pathToFileURL(process.argv[1]).href`; imports: `import(pathToFileURL(p).href)`), and both greps above
            find none.
evidence  — the grep count; a Windows run of one entry-checked tool that now does its work.

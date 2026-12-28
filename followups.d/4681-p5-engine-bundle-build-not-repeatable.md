---
origin: 4681
priority: P5
recorded: 2026-12-28
area: infra
severity: medium
swimlane: engineering/decisions/2026-09-29-route-budget-soft-hard.md §8
deferred: off-path — the build of the engine's browser bundle (tools/build-playground.js); #4681 changes site copy and two command-line warnings and touches no input of that bundle, and the fix moves the bytes of the shipped engine, so it needs its own PR and review
source: https://github.com/Laticent/feybon/pull/4681
---

# Two builds of one tree give different engine bundles: two library modules get `"use strict";` by chance

why now   — the site's asset version (`/playground/v/<hash>/`) is a hash of the engine's built
            files, so it can change from one build to the next with no source change, and every
            page that names it changes with it. This is very likely the difference §8 of the
            route-budget decision works around ("for a reason this sandbox does not have"); its
            temporary `docs-build` step waits for the cause to be fixed at its source. Two builds
            of the site for #4681 differed in 1,880 of 4,411 files (204 changed in place; 1,676
            have a new path: 1,584 under the renamed `/playground/v/<hash>/` folder, 45 engine
            chunks in `playground/esm/` and 47 site chunks); between them only a comment and two
            warning texts changed, in two files the bundle does not read.
where     — tools/build-playground.js: the `one-workspace-lib` plugin and the build options both
            bundles share. A `require('@laticent/…')` is resolved by the plugin (`build.resolve`),
            and the plugin's answer drops the tsconfig: a library file reached only through it
            gets no `"use strict";`. The same file reached by an `import` statement is resolved by
            esbuild itself, which finds docs/tsconfig.json (it extends Astro's strict preset) and
            marks the file strict, so its wrapper gets the directive. esbuild scans in parallel,
            so for a file reached both ways the first edge to arrive decides. Two library files
            are reached both ways: docs/src/lib/segno/dist/read.mjs (`require`d by
            lib/authoring/lint-core.js, `import`ed by lib/core/meta-door.mjs) and
            docs/src/lib/ordito/dist/index.mjs (`require`d by lib/core/auto-split.js, re-exported
            by lib/core/rawtext-close.mjs). The 13 bytes rename the chunk that holds the module
            and every chunk that imports it.
done when — repeated builds of one tree give the same bytes for every file under
            docs/public/playground/, a test holds that, and §8's temporary CI step is retired or
            its note updated. One way: pass `tsconfigRaw: '{}'` to both bundles, so no tsconfig
            reaches any input (12 of 12 builds then agree, see evidence).
evidence  — 2026-12-28, esbuild 0.28.2, on #4681's branch (no file the PR changes is one of the
            bundle's 605 inputs, or one of the files named above). Four `npm run playground:build`
            runs in a row, nothing changed between them: three different `feybon-playground.js`
            (14, 15, 15 and 16 directives; the four files are equal once every `"use strict";` is
            removed) and three different `esm/` sets. In one process, 12 builds of `ESM_OPTIONS`
            with nothing written: 5 with 18 directives and 7 with 19, two sets of chunk names. The
            same 12 builds with `tsconfigRaw: '{}'`: all 12 with 17 directives and one set of
            chunk names. One library alone, 4 builds a case: a `require` through the plugin gives
            0 directives, the same `require` without the plugin gives 1. Reached both ways in a
            three-file build through the plugin, `@laticent/ordito` got the directive in 11 of 12
            builds and none in 1; with `tsconfigRaw: '{}'` no case got one.
verify    — node -e "const e=require('esbuild'),{ESM_OPTIONS:o}=require('./tools/build-playground.js');(async()=>{const s=new Set();for(let i=0;i<12;i++){const r=await e.build({...o,outdir:'.scratch/w',write:false,logLevel:'silent'});s.add(r.outputFiles.map(f=>f.path.split('/').pop()).sort().join())}console.log(s.size)})()"
            prints 1 (one set of chunk names in 12 builds); today it prints more than 1 (2 or 3
            in the runs so far).

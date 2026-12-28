---
origin: 3294
priority: P3
recorded: 2026-11-23
area: engine
severity: low
swimlane: engineering/development.md (the Node matrix and engines)
deferred: off-path — main had it before #3294; #3294 fixed only its own instance (css-tokens.js, now CommonJS), and this one is a different module the change does not touch
---
# On Node 24, requiring lib/ while a deep import of a front-matter-fence.mjs importer is still loading throws

why now   — Node 24 refuses to `require` an ES module that an `import` is still loading (ERR_REQUIRE_ESM_RACE_CONDITION).
            lib/core/front-matter-fence.mjs is imported by six ES modules and required by 28 CommonJS files, so a
            caller who starts one of those imports and then requires lib/ before it settles crashes. Reproduced on main
            099acad7 with Node 24.22.3: start `import('lib/core/boundary-parser.mjs')`, then `require('lib/core/auto-split.js')`
            throws. The merge queue's `unit (node 24)` leg ejected #3294 on the same race through the CSS tokenizer,
            which #3294 fixed by making that one file CommonJS (test/unit/core/css-tokens-load-race.test.js). The bundled
            CLI is not affected (esbuild loads nothing at run time); a consumer loading lib/ unbundled on Node 24 is.
            PR CI runs Node 22 only, so a new instance reaches the merge queue before anything sees it.
            No public entry reaches it (checked on main 2541297f, Node 24.22.3, 2026-11-23): requiring the package
            loads front-matter-fence.mjs up front; importing the package raced against requiring it works; the CLI
            renders HTML, PDF, PPTX and the player; the docs/Studio build passes. Only a deep import of an internal
            .mjs, which the package's exports map does not offer, then a require, reaches it: tests and tools.
            Changed 2026-11-30: the package root is now an ES module (lib/engine/index.mjs), so `import()` of the
            package and a `require` of it racing it throws on Node 24 (reproduced on 24.22.3 against an installed
            copy), and Node 22 fails some racing shapes too. Those root cases are documented in
            docs/src/content/docs/getting-started.md ("Use the engine from code"); they are not this item's to fix. The internal
            case above is unchanged.
            Changed 2026-12-01: main went red on Node 24 when #3729 made css-comments.mjs and sanitize-diagram-svg.mjs
            import the tokenizer, which put them in css-tokens-load-race.test.js's scan; both raced (the second through
            sanitize-style-text.mjs). The comment walk is now CommonJS (css-comments.js), the sanitizer's body is
            CommonJS (sanitize-style-text.js) behind a re-export door (.mjs), and the test holds all three one-path
            modules. boundary-parser.mjs still races the same way (checked on Node 24.23.0).
where     — lib/core/front-matter-fence.mjs, boundary-parser.mjs (and any other `.mjs` under lib/ that a CommonJS file
            requires and an ES module imports: front-matter-keys.mjs is the next to check). Add each one fixed to
            ONE_PATH in test/unit/core/css-tokens-load-race.test.js.
done when — every `.mjs` under lib/ is reached by one load path (CommonJS like css-tokens.js, or ES-only), and a test
            like css-tokens-load-race.test.js holds each one on Node 24; or the owner decides the unbundled Node 24
            path is not supported and says so in engineering/development.md.

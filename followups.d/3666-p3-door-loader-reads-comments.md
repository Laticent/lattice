---
origin: 3666
priority: P3
recorded: 2026-12-05
area: engine
severity: medium
swimlane: lib/packages/code-door-worker.js
deferred: off-path — #3666 S4 PR 3b tripped it with one comment and reworded the comment; hardening the loader changes how the code door's sanitizer page is built, a HARD RULE #22 surface that wants its own review
source: https://github.com/Laticent/lattice/issues/3666
---

# The code door's page loader and the docs dev shim read a `require('./…')` in a comment as a real one

why now   — PR 3b added a comment to lib/core/remote-ref.js that spelled a sibling call as an example. The code door's
            sanitizer page (lib/packages/code-door-worker.js `REQUIRE_SIBLING`, :50) inlined it as a file to load and
            threw ENOENT, so every code-package render would have failed; the docs dev server's shim
            (docs/src/plugins/vite-cjs-lib-dev.mjs `REQUIRE_SIBLING` / `inlineSiblingLeaves`) refused the module for nine
            Studio importers. The integration test (test/integration/export/code-package-parity.test.js) and the shim
            test (docs/src/plugins/vite-cjs-lib-dev.test.ts) caught it before commit, but a comment should not be able to
            take the code door down.
where     — lib/packages/code-door-worker.js `asPageScript` (:50-54) and its `require(` check; the docs shim's two regexes.
done when — both loaders find sibling calls with a reader that skips comments and strings (the code door already parses
            JavaScript elsewhere), and a unit test plants a commented call in a scratch sibling and expects it ignored.
evidence  — the planted test, failing before and passing after; code-package-parity and the shim test unchanged.
verify    — tier 2 checker (the sanitizer page is a #22 surface).

---
origin: 3810
priority: P3
recorded: 2026-12-05
area: infra
severity: low
deferred: large — about 300 lines of rules and their tests; the owner asked for the gate first, and nothing calls the rules now
swimlane: engineering/workflow/merging.md §Merging
source: https://github.com/Laticent/lattice/pull/3810
---

# Trim tools/merge-eligible.mjs to the readers other tools still use

why now   — The owner retired the safe-to-undo flow with the old merge gate (2026-12-05, #3810), so
            nothing runs merge-eligible's eligibility rules any more: `reasons`, `pathReason`,
            `ceilingReason`, `raiseReasons`, ALLOWED_ROOTS and the CLI. Its GitHub readers are still
            used: merge-question.mjs (`gh`, `queueFacts`, `ejectedReason`, `proxyRerun`) and
            cc-query-core.mjs (`cardField`).
where     — tools/merge-eligible.mjs, test/unit/tools/merge-eligible.test.js and
            merge-eligible.fuzz.test.js.
done when — the readers move to a small module (or stay, renamed), and the rules, the CLI and
            their tests are gone; nothing imports a removed name.
evidence  — grep: only merge-question.mjs and cc-query-core.mjs import merge-eligible.mjs.
verify    — node --test test/unit/tools/*.test.js; npm run build:check.

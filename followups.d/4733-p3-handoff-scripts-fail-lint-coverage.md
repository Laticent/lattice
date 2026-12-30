---
origin: 4733
priority: P3
recorded: 2026-12-28
area: infra
severity: low
swimlane: engineering/decisions/2026-11-23-handoff-folder.md
deferred: off-path — it is the handoff tooling and a build gate, not the home page
source: https://github.com/Laticent/feybon/pull/4733
---

# A script in the handoff folder blocks the checkpoint that carries it

why now   — `handoffs.d/README.md` says "Biome and the pre-commit unit run skip `handoffs.d/`, so a
            throwaway script never blocks a checkpoint". The lint-coverage step of `build:check` does
            not know that: it counts every tracked source file, `.json` too, finds the ones in the
            handoff folder outside Biome, and fails the push hook.
where     — the lint-coverage step of `npm run build:check` ("lint coverage SHRANK"), `biome.jsonc:69`
            (`"!handoffs.d"`), `handoffs.d/README.md` §What may go in, and what the gate checks.
done when — a checkpoint whose `artifacts/tools/` holds a `.mjs` file passes the push hook, or the
            README says to give such a file another ending.
evidence  — #4733's first checkpoint, 2026-12-28 21:39 UTC: "lint coverage SHRANK — 17 tracked source
            file(s) are no longer linted", all 17 under `handoffs.d/`. Naming them `.mjs.txt` passed.
            A `.json` file did the same on 2026-12-29.
verify    — tier 1 checker if the gate changes, because it reads every tracked source file.

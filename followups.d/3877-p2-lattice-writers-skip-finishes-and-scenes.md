---
origin: 3877
priority: P2
recorded: 2026-12-06
area: engine
severity: medium
swimlane: spec/LATTICE-FILE-1.0.md §4
deferred: off-path — ga:1.0 (owner, 2026-12-06); #3877 states the rule at MUST; both writers need a code change and tests
source: https://github.com/Laticent/lattice/pull/3877
---

# `.lattice` writers skip saved finishes and motion scenes

why now   — LATTICE-FILE §4 says a writer MUST copy each saved package the deck uses (a theme, a component, a
            finish, a motion scene) into `packages/<type>/<name>/`, and §6 makes it part of writer conformance.
            Studio's `DeckPackages` is `{ themes, components, finishes }` with no scenes
            (`docs/src/components/studio/share-export.ts:165`), though `motionPackage` exists
            (`package-zip.ts:117`). The CLI (`lattice.js:2263-2288`) adds only the installed theme and the
            components the deck names, never an installed finish or scene. A deck that uses one opens on another
            machine without it.
where     — `share-export.ts` `latticeBlob`, `lattice.js` `.lattice` output.
done when — both writers copy every saved package type the deck uses, and a test per writer fails without it.
progress  — finishes done on #3919: the CLI's .lattice output and its --reopenable copy carry the installed finishes
            a deck uses (the Studio already carried its saved finishes). Motion scenes wait on the owner: a deck
            never names a scene (Insert inlines it; portable-packages §5, lib/packages/kinds.js:99), so "a scene
            the deck uses" has no definition; the ❓ card on #3919 asks whether to drop scenes from §4 or to name
            them at Insert.

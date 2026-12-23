---
origin: 4509
priority: P3
recorded: 2026-12-23
area: website
severity: low
swimlane: engineering/decisions/2026-12-16-vocabulary-rename.md
deferred: off-path — the rename's migration is #4403's; found when its sweep left a demo deck's lens unapproved (fixed in #4509)
source: https://github.com/Laticent/lattice/pull/4509
---

# The rename's `theme:` → `palette:` fix leaves an approved lens unapproved, and nothing says why

```text
  P3 · lattice lint --fix and the Studio's on-open migration (#4403) rewrite `theme: <palette>` to `palette:`
       why now   — approval v2 hashes the deck's source inputs, so the rewrite reads as a change: `--lens <id>`
                   then refuses with "the deck changed since the lens was approved", and the Lenses panel shows the
                   view as changed. By design an approval covers the deck, but the author did not change it; the
                   migration did, and no message names the cause.
       repro     — examples/lens-positional-css.md at main b817dc4f: `lattice examples/lens-positional-css.md
                   x.html --lens board`
       where     — the rename migration (lib/authoring renamed-key fix; the Studio's deck-open migration) and
                   docs/src/lib/lente/approve.ts
       done when — the migration re-approves a lens that was current before its rewrite (hash before, rewrite,
                   re-hash after, only when it matched), or the refusal names the rename, with a test
```

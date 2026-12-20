---
origin: 4344
priority: P1
recorded: 2026-12-18
area: website
severity: medium
swimlane: engineering/decisions/2026-11-28-vault-slice-3-as-built.md
deferred: off-path — the boot cache's one slot per origin predates the per-tab deck; giving each tab its own cached text is its own storage design
source: https://github.com/Laticent/lattice/pull/4344
---

# A tab that reloads onto a deck other than the last used gets no cached text

```text
  P1 · the boot cache holds only the deck last used in any tab
       why now   — #4344 gave each tab its own open deck, so a reload of tab A stays on A's deck even
                   after tab C switched. The boot cache (lattice-studio-boot-src) is one slot per
                   origin and follows the deck last used, so A's reload finds no cached text for its
                   deck and waits for the vault (checker on #4344, read from the code). Two effects:
                   an edit typed just before such a reload, not yet in the vault, is not replayed
                   (no worse than before #4344, when the reload booted the wrong deck); and a user deck
                   with a non-16:9 size paints 16:9 until hydration, then snaps.
       where     — studio-store.ts writeBootCache and its callers (deck-shelf-io.ts queueSave/hydrate,
                   saveToShelf); studio.astro's boot-cache read; seedBoot.
       done when — a reload of a tab whose deck is not the last used paints its deck's text and ratio
                   at once and replays an unsaved edit, with an e2e arm: tab C switches, tab A types,
                   A reloads before the save lands, A's edit is there.
       evidence  — that e2e, red before and green after; a before/after first-paint capture.
       verify    — tier 1 checker (storage path).
```

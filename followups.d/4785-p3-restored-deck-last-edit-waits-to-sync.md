---
origin: 4785
priority: P3
recorded: 2026-12-30
area: website
severity: low
swimlane: engineering/decisions/2026-11-28-vault-slice-3-as-built.md
source: https://github.com/Laticent/feybon/pull/4785
deferred: off-path — already on `main`; it is about bringing back a deleted deck, not about the Drive question
---

# A deck deleted within seconds of an edit, then brought back, does not sync that edit

```text
  P3 · [no ticket] send up the pending edit of a deck brought back from the Trash
       why now   — reproduced in engine.test.ts on 2026-12-30: edit a deck, remove it before the
                   edit becomes an update file (4 s, PROMOTE_MS), restore it, and sync six more
                   times over six minutes. The phase stays "syncing" with 2 pending, and the
                   other device never gets the edit. The text is safe in this browser. Not tried
                   in a browser; a reload or the next edit probably sends it (not checked).
       where     — docs/src/components/studio/deck-vault.ts: remove() forgets the tab's own
                   unsent edits, restore() brings back their pending file, and nothing in the open
                   tab promotes a pending file it no longer counts as its own.
       done when — the restored deck's last edit reaches Drive while the tab stays open.
       evidence  — that sequence as a test, failing before the fix.
       verify    — tier 1 checker.
```

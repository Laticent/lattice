---
origin: 4601
priority: P3
recorded: 2026-12-28
area: website
severity: low
deferred: off-path — a product UI change; this branch is a test-only flake fix (#33 keeps it on its own branch), and the flake desk scoped the busy state out of it
swimlane: engineering/decisions/2026-11-06-flaky-tests.md
source: the deck-import flake fix (docs-test job 161596614093)
---

# Importing a deck shows nothing until it opens

```text
  P3 · [no ticket] give "Import deck…" and a dropped file a busy state while the reader runs
       why now   — importDeckFile (StudioShell.tsx, "ONE reader for every format") loads the
                   deck-import chunk, reads the file and opens the deck with no feedback in
                   between. A Markdown deck opens fast; a large PDF or PowerPoint, or a cold
                   chunk on a slow network, leaves the person with no sign the click worked.
                   Found while fixing the import test's flake; not reproduced as a user report.
       where     — StudioShell.tsx importDeckFile / openFeybonImport.
       done when — a busy notice (or the toast's loading tone) shows from the file choice until
                   the deck opens or the error toast replaces it.
       evidence  — e2e: a slowed reader shows the busy state, then the deck.
       verify    — tier 1 checker.
```

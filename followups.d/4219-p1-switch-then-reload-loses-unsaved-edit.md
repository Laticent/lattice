---
origin: 4219
priority: P1
recorded: 2026-12-14
area: website
severity: high
swimlane: engineering/decisions/2026-11-28-vault-slice-3-as-built.md
deferred: off-path — a product storage fix in the deck shelf (deck-shelf-io.ts, studio-store.ts); #4219 adds tests only, and one feature is one PR (#17)
source: https://github.com/Laticent/lattice/pull/4219
---

# Switching decks, then reloading or closing the tab at once, can lose the edit

why now   — Typed text is lost. Type into deck A, switch to deck B before A's 400 ms autosave fires, and
            reload or close the tab while the switch's vault write is still in flight: A comes back without
            the edit. The typed-text invariant found it. On gecko at `--workers=4` with the save held open
            (`__holdSaves`), a reload right after the switch lost the sentence 3 times in 100. The same shape
            showed once in 90 unheld. With the reload delayed until the vault holds A's new text: 60/60 green.
where     — `docs/src/components/studio/deck-shelf-io.ts` `hydrate` (about lines 174-185): the only backstop
            for a save a reload cut off is the boot cache (`BOOT_SRC_LS`), which holds the ACTIVE deck alone.
            After a switch, the deck just left is not the active deck, so its cut-off save has no copy.
            The `pagehide` listener (`promoteAll`) is async, so a reload does not wait for it.
done when — A deck's latest text survives a reload or tab close that lands while its vault write is in
            flight, whichever deck is active. For example, a per-deck pending copy in localStorage kept
            until the vault write lands, replayed on hydrate the way the boot cache is.
evidence  — `docs/e2e/typed-text-invariant.spec.ts` "when the deck is switched before the save lands":
            drop its wait for the flush (the `expect.poll` on `storedDecks` before `reload`) and run
            `--project=gecko --workers=4 --repeat-each=100`. That variant is the fix's failing arm.
verify    — that variant at `--workers=4 --repeat-each=100` on gecko, desktop and webkit-phone, green.

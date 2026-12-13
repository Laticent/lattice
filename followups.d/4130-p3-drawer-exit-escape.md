---
origin: 4130
priority: P3
recorded: 2026-12-13
area: website
deferred: off-path — pre-existing in every phone drawer row that opens a panel; the fix is in how the drawer hands focus to the panel it opens, a separate investigation from the menu redesign
severity: low
swimlane: engineering/decisions/2026-12-12-studio-settings-ia.md
source: https://github.com/Laticent/lattice/pull/4130
---

# An Escape during the phone drawer's exit animation is lost

On a phone, tapping a ☰ drawer row that opens a panel (Settings, Library, Reader views, Version history) closes
the drawer and opens the panel in the same commit. For the drawer's ~200 ms exit animation, an Escape (a
hardware keyboard on a phone) does not close the new panel. Measured on `webkit-phone` with the Settings loading
shell: Escape pressed while the closing Menu dialog was still mounted failed 3 runs in 6; pressed after it left,
10 in 10 passed. Focus was on the panel's own "Back to Menu" button in every run, so it is not focus.

`docs/e2e/panel-shells.spec.ts` ("Escape closes a sheet while its shell is still up") now waits for the Menu
dialog to leave before pressing Escape, since that test is about the shell's Escape, not the hand-off.

Next step: find which layer consumes the key during the exit (Radix's dismissable-layer stack or the closing
dialog's focus scope returning focus to the ☰ trigger), then fix it so Escape reaches the newest panel at once.

```text
  P3 · [no ticket] Escape reaches the panel a phone drawer row opens, even during the drawer's exit
       done when — panel-shells' Escape test passes on webkit-phone with its "wait for the Menu dialog to leave"
                   line removed, --repeat-each 10 and under four workers.
```

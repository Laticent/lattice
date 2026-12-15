---
origin: 4209
priority: P3
recorded: 2026-12-14
area: website
severity: medium
swimlane: engineering/decisions/2026-11-28-vault-slice-3-as-built.md
deferred: off-path — #4209 fixes what a delete does, not how a touch user reaches it
source: https://github.com/Laticent/lattice/pull/4209
---

# A touch user may not reach Delete in the deck switcher

why now   — The trash button on each switcher row is `hidden group-hover:block`: it shows only on hover.
            In Playwright's desktop-touch and webkit-phone projects a real tap never reached it (the click
            timed out), so #4209's test sends the click to the button directly. A touch user may have no
            way to delete a deck from the switcher. A real phone is UNVERIFIED.
where     — docs/src/components/studio/StudioShell.tsx, the switcher's `Delete ${d.title}` button.
done when — a touch user can delete a deck by tapping, and a touch project drives it with a real tap.
evidence  — the tap path in docs/e2e/decks.spec.ts on desktop-touch and webkit-phone.
verify    — on a real iPhone, open the deck switcher and delete a deck.

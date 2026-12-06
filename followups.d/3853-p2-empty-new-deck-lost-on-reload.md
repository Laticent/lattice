---
origin: 3853
priority: P2
recorded: 2026-12-06
area: website
severity: medium
swimlane: engineering/decisions/2026-11-17-compose-empty-deck.md
deferred: off-path — a Studio boot-path defect from #3833, not the test premise this PR fixes; its guard protects the boot-slide restore and needs its own both-armed test
source: https://github.com/Laticent/lattice/pull/3853
---

# A new empty deck is not where a reload lands

why now   — since #3833 New deck opens an EMPTY deck, and `StudioShell` saves the reload pointer
            (`lattice-studio-active`) only once the deck has a slide: its effect returns while
            `focusChunk < 0` (docs/src/components/studio/StudioShell.tsx, the `saveActiveDeck(deck.id,
            activeSlide, …)` effect). An empty deck has no slide, so the pointer keeps naming the deck you
            left. Measured on desktop Chromium, main 73b61917: open the Studio (welcome deck), ⌘K → New deck,
            reload. The pointer still reads `{"deckId":"welcome"}`, and the reload opens the welcome deck,
            not the new one. The new deck is still in the deck list, empty.
where     — the guard exists so the boot navigation's restore is not overwritten with slide 0 before it
            runs (its comment: "the checker's catch"). The fix must save the pointer for an empty deck
            without reopening that window, e.g. save `{ deckId, slideIndex: 0 }` once the deck's source has
            loaded and is empty.
done when — New deck, then reload, opens the new empty deck with the caret ready (the D1 behavior), and a
            reload on a deck with slides still boots on the slide you left.
evidence  — an e2e test with both arms: red on main for the empty-deck reload, green with the fix, and the
            existing boot-slide restore still green.
verify    — HARD RULE #34 runs on desktop, webkit-phone and gecko; it touches the Studio's boot path.

---
origin: 4845
priority: P2
recorded: 2026-12-31
area: website
severity: medium
deferred: off-path — the popover fix changes where focus goes when a popover closes; here a sheet closes, and `main` did the same
swimlane: engineering/jank.md
source: https://github.com/Laticent/feybon/pull/4845
---

# After "Models & keys…" in the chat, Escape on the sheet leaves the keyboard nowhere

why now   — a keyboard user loses their place: the focus lands on the page itself, not on the chat they came from.
where     — the chat's model menu (`docs/src/components/studio/ChatCost.tsx`, "Models & keys…") opens the Settings sheet; the sheet's
            hand-back finds no button to return to.
done when — Escape on that sheet puts the focus on the chat's model button or its message box.
evidence  — seen by the checker of #4845 on desktop and WebKit tablet, before and after that fix.
verify    — a browser test: open the menu, choose "Models & keys…", press Escape, read what holds the focus.

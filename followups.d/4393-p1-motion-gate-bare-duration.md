---
origin: 4393
priority: P1
recorded: 2026-12-19
area: website
severity: medium
swimlane: engineering/motion.md §5
deferred: off-path — the checkChromeMotion gate's rules (tools/check-chrome-motion.js), which CI enforces; #4393 fixes the sheet only
---
# Teach the motion gate that a bare `duration-*` animates every property

why now   — #4363 dropped `transition` from `sheetBox` and kept `data-[state=open]:duration-500`, so transition-property
            fell back to `all` and every phone sheet slid its height and top for 500 ms (fixed in #4393). The gate flags
            `transition-all` and explicit layout transitions, not a `duration-*` with no transition property beside it.
where     — `tools/check-chrome-motion.js` RULES (the `transition-all` and `layout-transition` entries).
done when — a class list in scope with a `duration-*` utility and no `transition`, `transition-[…]` or `animate-in/out`
            class is a `layout-transition` hit, and the gate's tests cover it.
evidence  — #4393's measurement: on main the Design tab had not moved in the blur frame; with `transition` restored it moves
            54 px at once.
verify    — remove `transition` from `sheetBox` on a branch: the gate fails; restore it: the gate passes.

---
origin: 4393
priority: P1
recorded: 2026-12-19
area: website
severity: medium
swimlane: engineering/motion.md §5
deferred: off-path — the checkChromeMotion gate's rules (tools/check-chrome-motion.js), which CI enforces; #4328 fixed the sheet, #4393 records it
---
# Teach the motion gate that a bare `duration-*` animates every property

why now   — #4363 dropped `transition` from `sheetBox` and kept `data-[state=open]:duration-500`, so transition-property
            fell back to `all` and every phone sheet slid its height and top for 500 ms (fixed in #4328). The gate flags
            `transition-all` and explicit layout transitions, not a `duration-*` with no transition property beside it.
where     — `tools/check-chrome-motion.js` RULES (the `transition-all` and `layout-transition` entries).
done when — a class list in scope with a `duration-*` utility and no `transition`, `transition-[…]` or `transition-<named>`
            utility is a `layout-transition` hit, whether or not `animate-in/out` is present (`animate-*` sets `animation`,
            not `transition-property`), and the gate's tests cover it.
evidence  — #4393's measurement: on main 36c07f5 the Design tab had not moved in the blur frame; with the transition limited
            (this branch's `transition`, before #4328's `transition-[transform,opacity]` replaced it) it moved 54 px at once.
verify    — remove `transition-[transform,opacity]` from `sheetBox` on a branch (the d7f8c2a class list): the gate fails;
            restore it: the gate passes.

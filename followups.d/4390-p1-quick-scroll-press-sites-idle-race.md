---
origin: 4390
priority: P1
recorded: 2026-12-19
area: website
severity: low
swimlane: engineering/decisions/2026-11-06-flaky-tests.md
deferred: off-path — two press sites in the same spec that were not seen failing; #4390 changed only what failed, under a 3-round refine cap
source: https://github.com/Laticent/lattice/pull/4390
---
# Two more quick-scroll presses race the control's idle hide

why now   — #4390 found that a press made after a separate wait for `shown` loses to QuickScroll's 1.5 s idle hide on a
            loaded runner, and that a touch-only reveal loses the intent window when the scroll event lands late. It
            fixed the end-jump tests (`pressDown`, the rail-pick test). Two other sites in the same file have the first
            shape and have not been seen failing: the Playground "a wheel shows the rail, a click reaches the last slide"
            test (`shown(down)` then `down.click()`, near `:45`), and the Compose "a resize while a button is hovered"
            test (`shown(up)` then `up.hover()`, near `:219`).
where     — docs/e2e/quick-scroll.spec.ts
done when — both sites use `engageWhenShown` (or show why they cannot race), with #34's evidence. The Playground test
            must still see the control idle out once the pointer leaves: engaging it keeps it shown only until a real
            pointerleave, so its `page.mouse.move(5, 5)` still releases it.
evidence  — a failing arm (a 2 s gap before the press: red on the old shape, green on the new), then repeat and load
            runs on the projects each test runs on.
verify    — npx playwright test e2e/quick-scroll.spec.ts -g "click reaches the last slide|resize while a button" --retries=0

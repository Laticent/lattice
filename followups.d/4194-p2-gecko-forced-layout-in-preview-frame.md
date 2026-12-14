---
origin: 4194
priority: P2
recorded: 2026-12-14
area: website
severity: low
swimlane: engineering/gotchas/studio-playground.md
deferred: blocked — the trigger is not found: no script reads layout in the loading frame, and the warning needs the Studio page as parent
source: https://github.com/Laticent/lattice/pull/4194
---
# Firefox logs "Layout was forced before the page was fully loaded" for the Studio's preview frame

why now   — the owner asked for a clean console on a normal Studio session; this is the one Firefox line #4194 left.
where     — the Studio's `iframe.live` srcdoc document (`docs/src/playground/single-slide-render.ts` `srcdoc()`), parent `/studio/`.
done when — a Firefox Studio session on a prose deck logs no "Layout was forced" line, and the `LET_THROUGH` entry for it in `docs/e2e/console-quiet.spec.ts` is deleted.
evidence  — measured in Firefox 159 for #4194:
            - It fires once per live-frame write, 80-500 ms after it, and once for the `ssr-saved-slide` frame.
            - The same srcdoc on a blank same-origin page never warns: with the Studio's CSP, written attached or detached, scaled or hidden.
            - Ruled out by A/B: service workers blocked; the font gate's `offsetHeight` removed; the runtime's `matchMedia('print')` removed.
            - A recorder injected at the top of the frame's `<head>`, through a wrapped `srcdoc` setter, finds no layout read while the frame is `loading`. The only read is `matchMedia`.
            - Note: Playwright's Firefox init scripts reach a srcdoc frame only after it has loaded, so they cannot see the load phase.
verify    — `npx playwright test e2e/console-quiet.spec.ts --project=gecko` with the `LET_THROUGH` entry removed.

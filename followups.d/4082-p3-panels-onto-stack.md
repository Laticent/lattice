---
origin: 4082
priority: P3
recorded: 2026-12-12
area: website
deferred: large — about 40 space-y and margin sites across every Studio drawer and three shared choosers; each needs its own before/after look, so it is its own line of work, not this Settings PR
severity: low
swimlane: engineering/decisions/2026-12-12-studio-settings-ia.md
source: https://github.com/Laticent/lattice/pull/4082
---

# Move the Studio drawers' hand-rolled spacing onto `Stack`

```text
  P3 · [no ticket] replace space-y-* and one-off mt-* column spacing in the Studio drawers with Stack
       why now   — PR 4082 found that margin-based spacing vanishes on this site: landing.css resets
                   every h1-h3 to margin 0 outside any layer, and no global Preflight means a <p>
                   keeps the browser's 1em. A Settings heading sat flush on its card (owner, real
                   iPhone). 4082 added components/ui/stack.tsx (flex column + gap), moved
                   PanelSection onto it, and fixed Settings with a heading padding plus a scoped
                   paragraph reset; Settings now has zero margins (settings-no-margin.test.ts).
                   The other drawers, and the choosers Settings embeds but shares with the chat
                   chip (TtsSettings, ModelPicker, OnDeviceTier), still mix space-y-*, gap and mt-*.
       where     — grep -rn "space-y-" docs/src/components/studio (about 40 sites); Library, Share,
                   Chat, Coach, Reader views, the Inspector.
       done when — no space-y-* in docs/src/components/studio; column spacing comes from Stack;
                   screenshots at 1440, 820 and 390 show no heading flush on its content.
```

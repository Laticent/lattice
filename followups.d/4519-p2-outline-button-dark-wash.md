---
origin: 4519
priority: P2
recorded: 2026-12-24
area: engine
severity: medium
deferred: off-path — it was there before PR 4519, and fixing it changes bytes in every exported player, which needs the owner's sign-off on its own PR
swimlane: engineering/decisions/2026-07-13-native-widget-shadcn-ownership.md
source: https://github.com/Laticent/lattice/pull/4519
---

# The outline button's dark fill is too light under its text on five palettes

why now   — in dark mode the outline button fills with 30% of the border color, and 50% on hover. On onyx and the four
            a11y palettes its text is under the 4.5:1 floor in three cases: 3.95:1 on hover; on a raised surface
            (`--bg-alt`), 3.47:1 at rest and 3.32:1 on hover. Concrete sits on the floor at rest on a raised surface
            (4.50:1). At rest on the canvas it passes on every palette (lowest 4.5:1).
where     — the Studio's button and the exported player share it: `--ctl-wash` and `--ctl-wash-hover` in
            lib/ui/controls.tokens.css, the dark rules in lib/ui/controls.css, and docs/src/components/ui/button.tsx.
            Change both sides together: docs/e2e/control-parity.spec.ts compares them.
done when — the text is 4.5:1 or better at rest and on hover, on both surfaces, on every palette.
evidence  — light and dark renders of an exported player on onyx, before and after, signed off by the owner.
verify    — `npm run build`, then the control-parity spec, light and dark.

---
"@laticent/lattice": patch
---

Studio's sheets and drawers now slide on the iOS drawer curve instead of a symmetric ease-in-out, and every eased Studio transition uses sharper shared curves. The new UI motion contract (`engineering/motion.md`) sets the tokens (`--ease-out`, `--ease-in-out`, `--ease-drawer` and a duration scale) and the rules for how chrome moves, and a ratchet gate keeps new hand-written curves, `ease-in`, layout-property transitions, `scale(0)` and motion without a reduced-motion variant out of Studio and the docs site.

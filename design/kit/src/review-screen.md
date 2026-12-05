---
name: review-screen
description: Use before calling any screen, slide, page or component done: look at it rendered at every size and mode you ship, score it on the 10/10 rubric, fix what falls short, and look again.
---

# Review a screen to 10/10

## The loop

1. **Render it for real.** Capture the actual surface, not a mock, at every size and mode you ship.
   On the web: 1440, 820 and 390px wide, light and dark, and at 200% zoom.
2. **Look at every screenshot.** Read every word at real size. Do not review from the code.
3. **Score it** on the seven axes of `design-taste`: styling, aesthetics, readability, docs ↔ render,
   design-system compliance, consistency, redundancy. Write ✓, ⚠ or ✗ per axis with the reason.
4. **Fix the worst axis first**, at its cause: a token or a shared rule before a one-off override.
5. **Re-render and re-score** with fresh eyes. Stop at 10, or after three rounds with the remaining
   gaps written down as tasks.

## What to check on every screen

- Hierarchy survives a blur; one reading size; no text below it that a person must read.
- Every color, size, space and layer is a token. No literal color, hand-set size, one-off spacing
  or ad hoc layer number.
- Text clears 4.5:1 on its worst surface, in both modes.
- Nothing touches an edge; padding is even; alignment is consistent.
- Nothing overflows, clips, wraps one word alone, or shifts while loading.
- Every word is needed, and every heading states its claim.

## Evidence

A review names the surface and carries its artifact: "phone, dark, 390px: screenshot attached".
A surface you could not reach is marked UNVERIFIED, never "checked". Passing tests are not a review.

Sources: `engineering/decisions/2026-06-06-layout-audit/README.md`, `engineering/visual-review.md`,
`engineering/quality-assessment.md`.

---
name: design-type
description: Use when choosing or checking type in any interface: twelve role-named sizes from one scale, the step and measure numbers that keep a hierarchy readable, and a checklist of common mistakes.
---

# Type: twelve roles, one scale

## The rules

- **Size by role, never by hand.** Every run of text takes one of twelve role tokens
  (`--fs-body`, `--fs-h2`, …). A literal `font-size: 13px` in a component is a defect.
- **One reading size.** `--fs-body` is the floor for prose. Below it is code, a label, navigation or
  decoration, never something a person must read as text.
- **Aliases are locked.** `h6 = meta`, `h5 = body`, `h4 = message`. Do not invent a size between rungs.
- **Steps a reader compares are at least 1.25× apart, measured in x-height.** Chrome to body, body to
  heading. Two roles closer than that read as the same role.
- **Two roles on one view differ on two axes or more**: size, weight, case, face, color.
- **Lines run 45–75 characters.** Cap measure in `ch` or `em`, never in px.
- **Scale the ladder, never a rung.** For a small screen or a far room, multiply the whole scale.
- **Fit by cutting.** Never shrink a role to make text fit.

## The scale

Ratios are Lattice's landscape scale relative to `--fs-body`; px are at a 16px body. On screens, keep
`--fs-meta` at 12px or more.

<!-- kit:type-scale -->

## The checklist

<!-- kit:include design/type-concepts.md#Using these outside Lattice: a checklist -->

Sources: `lib/typography/scale.js`, `design/typography.md`, `design/type-concepts.md`,
`engineering/typography.md`.

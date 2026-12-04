---
name: design-type
description: Use when choosing or checking type on any medium: twelve role-named sizes, their ratios to body on wide, square and narrow frames, and the step and measure numbers that keep a hierarchy readable.
---

# Type: twelve roles, one scale

The system fixes the roles and the ratios between them. Each medium sets the unit (rem on the web,
pt in print, a fraction of the frame on a slide): see the adapter.

## The rules

- **Size by role, never by hand.** Every run of text takes one of twelve roles. A hand-set size in a
  component is a defect.
- **One reading size.** Body is the floor for prose. Below it is code, a label, navigation or
  decoration, never something a person must read as text. Never set reading text below 12px on a
  screen or 9pt in print.
- **Aliases are locked.** `h6 = meta`, `h5 = body`, `h4 = message`. Do not invent a size between rungs.
  One exception in Lattice's scale today: on the square frame `h4` is 1.20 and `message` 1.25 (the
  table below). Use the table's numbers there; elsewhere the aliases are exact.
- **Steps a reader compares are at least 1.25× apart, measured in x-height.** Chrome to body, body to
  heading. Closer than that, two roles read as one.
- **Two roles on one view differ on two axes or more**: size, weight, case, face, color.
- **Lines run 45–75 characters.** Set measure in characters, never in a fixed width.
- **The ladder adapts to the frame, as a whole.** On a narrow frame the display roles compress (a
  title that is 3× body on a wide frame is about 2× on a phone) while body holds. Never shrink one role
  on its own. Rank can change with the frame: `emphasis` is above `h2` on a wide frame and below it on
  a narrow one, so never let one stand in for the other.
- **Fit by cutting.** Never shrink a role to make text fit.

## The ratios

Each role as a multiple of body, from Lattice's curated scales. Wide is a landscape frame, narrow a
portrait or phone frame.

<!-- kit:type-ratios -->

## The checklist

<!-- kit:include design/type-concepts.md#Using these outside Lattice: a checklist -->

Sources: `lib/typography/scale.js`, `design/typography.md`, `design/type-concepts.md`,
`engineering/typography.md`.

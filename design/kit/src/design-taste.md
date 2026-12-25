---
name: design-taste
description: Use before designing or judging anything a person sees (a screen, a slide, a page, a print piece): the Laticent taste in rules, and the 10/10 bar a surface must clear before it ships.
---

# Taste: the Laticent bar

"It renders" is the floor. A surface a person sees ships at 10/10 or it is not done.

## The rules

- **One job per view.** A screen, a slide or a page does one thing. If you cannot title it in one
  line, it is two views.
- **Hierarchy is strict.** Every level differs visibly from its neighbors; blur the screen and the
  order still reads. One reading size; everything smaller is a label, code or chrome, never prose.
- **Restraint over decoration.** Color, weight and motion are signals. Spend each one on meaning,
  never to fill space. A second accent is a second message.
- **Tokens, never values.** Every color, size, space and layer comes from a named token. A literal
  color, a hand-set size or a one-off layer number in a layout is a defect (see `design-tokens`).
- **Layouts are palette-blind.** A layout names roles (`--text-body`, `--accent`), never hues.
  A palette supplies the values; light, dark and color-vision palettes need no layout edits.
- **The container owns the space.** A parent sets the space between its children; a child never
  pushes its neighbors away (see `design-space`).
- **Fixed things stay fixed.** A header, a mark or a button holds its position as content grows
  (see `review-jank`).
- **Fit by cutting, never by shrinking.** When content overflows, cut words or split the view. Never
  drop text below the reading size to make it fit.
- **Words are design.** Headings state the claim, active voice, concrete nouns (see `design-voice`).
  Names take title case and sentences take sentence case (see `design-style`).
- **Measured, not guessed.** A claim about contrast, size or speed carries a number or a screenshot.

## The 10/10 rubric

Score a surface on seven axes. Each is ✓ clean, ⚠ nit or ✗ real problem. The score is a judgment
from the seven marks, not a sum. Any ✗ keeps it below 9: in Lattice's audit of 58 layouts, one ✗
scored 6–8 and two or more scored 4–7. 10 means seven ✓ at every size you ship.

| Axis | The question |
|---|---|
| Styling | Does every element use the system's tokens and layouts? |
| Aesthetics | Is it balanced, aligned, calm? Would you put it in front of the board? |
| Readability | Can a person read every word at real distance and size, in both modes? |
| Docs ↔ render | Does it look the way its docs and specs say it does? |
| Design-system compliance | No literals, no off-scale sizes or spaces, no stray layers? |
| Consistency | Does it match its siblings: same spacing, radii, type roles? |
| Redundancy | Does it earn its place, or is it a near-duplicate of another view? |

Verdict: keep at 9–10, polish at 7–8, rework at 6 or below. Fix systemic defects first: one
token or rule fixed lifts every surface that shares it.

Sources: `design/design-principles.md`, `engineering/decisions/2026-06-06-layout-audit/README.md`,
`engineering/owner-profile.md`.

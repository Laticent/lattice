---
name: design-taste
description: Use before designing or judging any screen, page or component: the Laticent taste in rules, and the 10/10 bar a human-facing surface must clear before it ships.
---

# Taste: the Laticent bar

"It renders" is the floor. A surface a person sees ships at 10/10 or it is not done.

## The rules

- **One job per view.** If you cannot title it in one line, it is two views.
- **Hierarchy is strict.** Every level differs visibly from its neighbors; blur the screen and the
  order still reads. One reading size; everything smaller is a label, code or chrome, never prose.
- **Restraint over decoration.** Color, weight and motion are signals. Spend each one on meaning,
  never to fill space. A second accent is a second message.
- **Tokens, never values.** Every color, size, space and layer comes from a named token. A literal
  hex, px font size or `z-index: 9999` in a component is a defect (see `design-tokens`).
- **Components are palette-blind.** A component names roles (`--text-body`, `--accent`), never hues.
  A theme supplies the values; light, dark and color-vision palettes need no component edits.
- **Space with padding and gap.** Never `margin`. The parent owns the space between its children.
- **Fixed things stay fixed.** A header, a mark or a button holds its position as content grows
  (see `review-jank`).
- **Fit by cutting, never by shrinking.** When content overflows, cut words or split the view. Never
  drop text below the reading size to make it fit.
- **Words are design.** Headings state the claim, active voice, concrete nouns (see `design-voice`).
- **Measured, not guessed.** A claim about contrast, size or speed carries a number or a screenshot.

## The 10/10 rubric

Score a surface on seven axes. Each is ✓ clean, ⚠ nit or ✗ real problem. Any ✗ caps the score at 6;
10 means seven ✓ at every size you ship.

| Axis | The question |
|---|---|
| Styling | Does every element use the system's tokens and components? |
| Aesthetics | Is it balanced, aligned, calm? Would you show it in a boardroom? |
| Readability | Can a person read every word at real distance and size, in both modes? |
| Docs ↔ render | Does it look the way its docs and specs say it does? |
| Design-system compliance | No literals, no off-scale sizes, no margin, no stray layers? |
| Consistency | Does it match its siblings: same spacing, radii, type roles? |
| Redundancy | Does it earn its place, or is it a near-duplicate of another view? |

Verdict: keep at 9–10, polish at 7–8, rework at 6 or below. Fix systemic defects first: one
token or rule fixed lifts every surface that shares it.

Sources: `design/design-principles.md`, `engineering/decisions/2026-06-06-layout-audit/README.md`,
`engineering/owner-profile.md`.

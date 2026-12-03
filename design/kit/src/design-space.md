---
name: design-space
description: Use when laying out any component or page: one spacing scale, space with padding and gap and never margin, cards and alignment, and named z-planes instead of z-index numbers.
---

# Space and depth

## Space

- **One scale.** Space comes from `--sp-*` tokens. Never an arbitrary value.

| Token | At a 16px base | Use |
|---|---|---|
| `--sp-xs` | 8px | inside compact cards |
| `--sp-sm` | 16px | between related elements |
| `--sp-md` | 24px | between sections of one view |
| `--sp-lg` | 32px | between major blocks |
| `--sp-xl` | 48px | edge padding of a page or panel |
| `--sp-2xl` | 64px | breathing room around a hero |

- **No `margin`. Space with `padding` and `gap`.** The parent owns the space between its children
  (`display: flex | grid; gap: var(--sp-sm)`). Margins collapse, leak out of components and double up
  where two components meet.
- **Cards:** 10–16px radius, a `--border` hairline, 16–24px padding, an optional shadow at blur
  8–16px and 3–6% opacity. A card never touches the edge of its container.
- **Alignment is consistent.** Pick left or centered for a view and keep it. Asymmetry only when the
  layout calls for it (a split panel, an image beside text).

## Depth: named z-planes

Never write a bare `z-index` number. Each layer is a named plane, and a new layer joins the list
with a reason. Lattice's planes, lowest first:

<!-- kit:z-planes -->

For a web app, keep the shape: background, decoration behind content, content, chrome (headers,
nav), alarms, stamps on top, the viewer's own overlays last. Leave gaps between planes so a new one
fits without renumbering.

Sources: `design/design-principles.md`, `design/forms.md`, `lib/base/base.tokens.css`.

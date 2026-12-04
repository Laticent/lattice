---
name: design-space
description: Use when laying out anything on any medium: one 8-unit spacing scale, the container owns the space between its children, cards, alignment, and named depth planes instead of ad hoc stacking.
---

# Space and depth

## Space

- **One scale, on an 8-unit base**: 8, 16, 24, 32, 48, 64 (and 2, 4 for hairline gaps). Never an
  arbitrary value. Each medium sets the unit (rem on the web: see `web-layout`).

| Step | Units | Use |
|---|---|---|
| xs | 8 | inside compact cards |
| sm | 16 | between related elements |
| md | 24 | between sections of one view |
| lg | 32 | between major blocks |
| xl | 48 | edge padding of a page or panel |
| 2xl | 64 | breathing room around a hero |

- **The container owns the space.** A parent sets the gap between its children and the padding at its
  edges. A child never pushes its neighbors away, so a component dropped anywhere keeps its spacing.
- **Related things sit closer than unrelated things.** Space shows grouping before any line or box.
- **Cards:** a corner of 10–16 units (on the radius scale: 12 by default, 14 for a large card;
  the 8-unit step is for buttons and chips), a `--border`
  hairline, 16–24 units of padding, and at most one soft shadow (blur 8–16 units, opacity
  0.03–0.06). A card never touches the edge of its container. The web tokens are in `web-layout`.
- **Alignment is consistent.** Pick left or centered for a view and keep it. Asymmetry only when the
  layout calls for it (a split panel, an image beside text).

## Depth: named planes

Never stack by an ad hoc number. Each layer is a named plane, and a new layer joins the list with a
reason. Lowest first:

1. **Below**: decoration behind content (backgrounds, watermarks).
2. **Content**: the work itself.
3. **Chrome**: headers, navigation, footers that hold their place.
4. **Transient**: menus, popovers, dialogs, in that order.
5. **Alerts**: toasts and signals about the surface.
6. **Marks**: anything stamped on top (a tooltip, a "draft" stamp).

Leave gaps between planes so a new one fits without renumbering. The web planes are in `web-layout`.

Sources: `design/design-principles.md`, `design/forms.md`, `lib/base/base.tokens.css`.

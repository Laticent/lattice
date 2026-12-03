---
name: web-type
description: Use when setting type in a web app: the twelve roles as rem and clamp() tokens, why body stays 1rem, fluid display sizes that still scale with browser zoom and the user's text size, and measure in ch.
---

# Web type: rem, clamp(), zoom

The web adapter for `design-type`. The roles and ratios come from there. Here they become CSS.

## The rules

- **Sizes are `rem`.** `1rem` is the user's own default size (16px unless they changed it). `px`
  ignores that setting; never set a font size in `px`.
- **Body is `1rem`, fixed.** It is the reading size and it does not change with the viewport. A
  person who set their browser to 20px gets 20px body.
- **Display roles are fluid with `clamp(min, preferred, max)`.** They grow from a phone to a desktop
  width, so a title compresses on a narrow screen while body holds (the ratios in `design-type`).
- **The preferred value always has a `rem` term**, `clamp(<min>rem, <base>rem + <n>vw, <max>rem)`
  as in the table below, never `5vw` alone. A `vw`-only size ignores the user's text-size setting and shrinks when they zoom, which
  fails WCAG 1.4.4 (text resizes to 200%).
- **Know what zoom does to a fluid role.** Zooming narrows the viewport, so a fluid role grows by less
  than the zoom. Measured in Chromium at a 1440px window: body, compact and meta scale exactly (200% at
  200% zoom); h2–h4 reach about 190%, h1 163% and hero 151% at 200% zoom, and pass 200% by 300–400% zoom.
  Reading text is what WCAG 1.4.4 protects, so keep every reading role fixed rem, and keep max ÷ min
  at 2.5 or less for any fluid role.
- **Nothing reads below `0.75rem` (12px).**
- **Measure in `ch`.** `max-inline-size: var(--measure)` with `--measure: 65ch`.
- **Line height is unitless**: about 1.5 for body, 1.1–1.25 for display roles.
- **Load fonts without a jump.** `font-display: swap` with a metric-matched fallback
  (`size-adjust`, `ascent-override`), or hold the reveal until `document.fonts.ready` (`review-jank`).

## The tokens

Generated from Lattice's type scale: each role's min is its narrow-frame ratio at 360px, its max is
its wide-frame ratio at 1280px and wider. These are in this kit's `tokens.css`.

<!-- kit:web-type -->

## Using them

```css
body { font-size: var(--fs-body); line-height: 1.5; }
h1 { font-size: var(--fs-h1); line-height: 1.1; }
.prose { max-inline-size: var(--measure); }
```

Sources: `lib/typography/scale.js`, `design/type-concepts.md`, `engineering/typography.md`.

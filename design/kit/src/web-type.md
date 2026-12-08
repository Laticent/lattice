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
- **Know what zoom does to a fluid role, and choose.** Zooming narrows the viewport, so any size that
  responds to the viewport grows by less than the zoom. At a 1440px window and 200% zoom, body, compact
  and meta reach exactly 200%; h2–h4 about 190%, h1 163% and hero 151%. They pass 200% only at 300–400%
  zoom. (Computed from the tokens, and confirmed in Chromium by emulating zoom as a narrower viewport
  at a higher pixel ratio, not by real browser zoom.) WCAG 1.4.4 covers ALL text, headings included,
  and auditors disagree on whether reaching 200% at a higher zoom passes. So:
  - **Default (fluid):** titles compress on phones; headings fall short of 200% at 200% zoom. Keep
    max ÷ min at 2.5 or less.
  - **Strict:** set each display role to a fixed rem, its 1280px value in the table below. Every
    role then zooms exactly, and titles no longer compress on phones.
  Never let a breakpoint or a container query shrink type either: under zoom it fires too.
- **Nothing reads below `0.75rem` (12px).**
- **Measure in `ch`, and apply it.** `--measure: 65ch` caps nothing until a rule reads it: give every
  block of reading text (`p`, `li`, `.prose`) `max-inline-size: var(--measure)`, even when the task
  names only `body` and headings.
- **Line height is unitless**: about 1.5 for body, 1.1–1.25 for display roles.
- **Load fonts without a jump.** `font-display: swap` with a metric-matched fallback
  (`size-adjust`, `ascent-override`), or hold the reveal until `document.fonts.ready` (`review-jank`).

## The tokens

Generated from Lattice's type scale. Body and h5 are 1rem. Every other role's max, at 1280px and
wider, is its wide-frame ratio; its min, at 360px, is the smaller of its narrow and wide ratios, so no
role grows as the screen narrows. A role whose min and max differ by less than 0.05rem is one fixed
size (body-compact: 0.838rem, its wide ratio). No role goes below the 0.75rem (12px) reading floor:
meta and h6 sit at 0.75rem, above their ratios of 0.64–0.70. These are in this kit's `tokens.css`.

<!-- kit:web-type -->

## Using them

```css
body { font-size: var(--fs-body); line-height: 1.5; }
h1 { font-size: var(--fs-h1); line-height: 1.1; }
p, li, .prose { max-inline-size: var(--measure); }
```

Sources: `lib/typography/scale.js`, `design/type-concepts.md`, `engineering/typography.md`.

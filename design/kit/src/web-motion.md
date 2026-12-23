---
name: web-motion
description: Use when UI chrome moves on the web: sheets, dialogs, menus, toasts, hover and press. Whether it should move at all, the motion tokens, ease-out timing, transform and opacity only, reduced motion.
---

# Web motion: how interface chrome moves

The web adapter for motion. It covers the chrome around content (sheets, drawers, side panels,
dialogs, popovers, menus, toasts, hints, press feedback, swipe to dismiss), not motion an author
puts inside a slide or a page. The rules below are the ones Lattice holds its own interface to,
included word for word from its motion contract, so the two cannot drift.

## Should it move at all?

<!-- kit:include engineering/motion.md#2. Ask first: should it move at all? -->

## The tokens

<!-- kit:include engineering/motion.md#3. Tokens -->

## The rules

<!-- kit:include engineering/motion.md#4. Rules -->

## Start here

Declare the token table's values on `:root` first (or load the Laticent UI kit's `tokens.css`, which defines them):
`var(--dur-menu)` with no definition drops the whole declaration.

```css
/* A menu: grows from its trigger, fades and scales from 0.95, leaves faster than it came.
   Keyframes, not a transition: Radix removes a closing node when its animation ends. */
@keyframes menu-in  { from { opacity: 0; transform: scale(0.95); } }
@keyframes menu-out { to   { opacity: 0; transform: scale(0.95); } }
.menu { transform-origin: var(--radix-popover-content-transform-origin, top left); }
.menu[data-state="open"]   { animation: menu-in var(--dur-menu) var(--ease-out); }
.menu[data-state="closed"] { animation: menu-out 150ms var(--ease-out); }
@media (prefers-reduced-motion: reduce) {
  @keyframes menu-in  { from { opacity: 0; } }
  @keyframes menu-out { to   { opacity: 0; } }
}
```

A surface the person can close while it opens (a sheet, a drawer) uses a transition instead, with
`@starting-style` for the enter and a hold for the exit: rule 8 above.

**Gate it.** A check that fails the build keeps these rules true. Flag a hand-written curve, a bare
`ease-in`, `transition-all`, a transition on `width`, `height`, `top`, `left`, `margin` or `padding`,
`scale(0)`, a duration with no transition to time, and an enter or exit animation with no
reduced-motion variant. Review the rest (exit timing, the overlay leaving last, reversals, a leaving
element kept until its exit ends) with a recording of the surface opening, closing and reversed
mid-flight.

Sources: `engineering/motion.md`, `docs/src/components/ui/tokens.css`.

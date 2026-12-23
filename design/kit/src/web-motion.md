---
name: web-motion
description: Use when UI chrome moves on the web: sheets, dialogs, menus, toasts, hover and press. Whether it should move at all, the motion tokens, ease-out timing, transform and opacity only, reduced motion.
---

# Web motion: how interface chrome moves

The web adapter for motion. It covers the chrome around content (sheets, drawers, side panels,
dialogs, popovers, menus, toasts, hints, press feedback, swipe to dismiss), not motion an author
puts inside a slide or a page. The text below is Lattice's motion contract,
`engineering/motion.md`, included word for word, so the rules here and the rules the code is held to
cannot drift. Its file paths point at Lattice's own code; the numbers and rules hold anywhere.

## Should it move at all?

<!-- kit:include engineering/motion.md#2. Ask first: should it move at all? -->

## The tokens

<!-- kit:include engineering/motion.md#3. Tokens -->

## The rules

<!-- kit:include engineering/motion.md#4. Rules -->

## Start here

```css
/* A menu: grows from its trigger, fades and scales from 0.95, leaves faster than it came. */
.menu { transform-origin: var(--radix-popover-content-transform-origin, top left);
        transition: opacity var(--dur-menu) var(--ease-out), transform var(--dur-menu) var(--ease-out); }
.menu[data-state="closed"] { opacity: 0; transform: scale(0.95); transition-duration: 150ms; }
@media (prefers-reduced-motion: reduce) { .menu[data-state="closed"] { transform: none; } }
```

**Gate it.** A check that fails the build on a hand-written curve, `transition-all`, a transition on
`width`, `height`, `top`, `left`, `margin` or `padding`, `scale(0)`, or an enter or exit animation
with no reduced-motion variant keeps these rules true. Lattice's is `tools/check-chrome-motion.js`.

Sources: `engineering/motion.md`, `docs/src/components/ui/tokens.css`.

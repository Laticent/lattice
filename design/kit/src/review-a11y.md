---
name: review-a11y
description: Use when reviewing any surface for accessibility: contrast in both modes, color never the only signal, text alternatives, reading and focus order, keyboard paths, type size, zoom and motion.
---

# Accessibility review

A screen-reader user, a keyboard user and a color-blind viewer get the same product as everyone else.

## Check each, on the real surface

- **Contrast.** Text 4.5:1 on its worst surface, in light and dark; meaningful marks 3:1
  (see `design-color`).
- **Color alone.** Every state that color shows is also shown by text, icon shape or position. Check
  in a color-vision palette or a simulator.
- **Text alternatives.** Every meaningful image has alt text that says what it shows and why it is
  there; a decorative one has `alt=""`. A chart has its numbers in text or a table.
- **Reading order.** The reading order (on the web, the DOM order; in a PDF, the tag order) matches the visual order. Headings form an outline with no skipped
  levels.
- **Keyboard.** Every action works with the keyboard alone, in a sensible order, with a visible focus
  ring. Nothing traps focus. Escape closes what it opened.
- **Names.** Every control has an accessible name; icon-only buttons have a label.
- **Size and zoom.** Reading text at the body size or more; the page works at 200% zoom and at 320px
  wide without horizontal scrolling.
- **Motion.** Respect `prefers-reduced-motion`. Nothing flashes more than three times a second.
- **Media.** Video has captions; audio has a transcript.

## Evidence

Name the tool and the surface for each check: "VoiceOver, Safari, phone: reads the chart's numbers".
What you could not test is UNVERIFIED, not passed.

Sources: `design/skills/accessibility-review.md`, `design/theming.md`.

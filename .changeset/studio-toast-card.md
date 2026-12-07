---
---

Studio notices now look like familiar toasts: a small card in the theme's own light or dark surface, with a 20 px icon on a square tinted by its tone, one line and an optional button, in the bottom-right corner on a desktop or tablet and at the top on a phone. A notice that reports a failure shows the error mark instead of the info mark. The card's edge stands 3:1 or more against the page in every palette, and in dark mode the card sits one step lighter than the page.

Only a notice that stays until it is closed shows a close button. Those notices no longer carry an "OK" button that did nothing, and a notice that leaves on its own shows no close button (Esc and a swipe still close it).

The card replaces the dark capsule that showed bottom-center in both color modes. `notify()` takes `tone: 'error'`, and the failure messages that raise through it now pass it. The Studio's toaster still rises over the slide strip while the strip is on screen, because the corner covers the strip's last pills at every desktop and tablet width. The phone rule that lifted a toast over a panel's dock is gone, since a phone's toasts now stand at the top.

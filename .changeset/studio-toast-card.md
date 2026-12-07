---
---

Studio notices now look like familiar toasts: a small card in the theme's own light or dark surface, with an icon, one line, an optional button and a close button, in the bottom-right corner on a desktop or tablet and at the top on a phone. A notice that reports a failure shows the error mark instead of the info mark.

The card replaces the dark capsule that showed bottom-center in both color modes. `notify()` takes `tone: 'error'`, and the failure messages that raise through it now pass it. The Studio's toaster still rises over the slide strip while the strip is on screen, because the corner covers the strip's last pills at every desktop and tablet width. The phone rule that lifted a toast over a panel's dock is gone, since a phone's toasts now stand at the top.

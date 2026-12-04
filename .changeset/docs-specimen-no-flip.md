---
---

A layout page now switches between its live slide and the slide's source at once, with no 3D turn.

The Specimen on 91 pages turned a 350 ms flip between its two faces; the docs reader audit found it delayed every switch and failed six of the seven motion standards it was held to. The reduced-motion path, an instant swap, is now the only path, and `docs/e2e/specimen-switch.spec.ts` fails if a face shows late or the stage animates. Issue #3785, slice 0d.

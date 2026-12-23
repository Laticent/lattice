---
---

The React ui kit ships in Laticent/kits as `ui/`, with its own site at laticent.github.io/kits.

No package changes: the kit publishes to the kits repository, not to npm. It carries one `tokens.css` an app imports after Tailwind, every component with its manifest, `SKILL.md`, the manifest schema (also served at lattice.style/schemas/ui.manifest.schema.json) and the Apache-2.0 license. New since inbox round 1: a settings window, an app menu, a toolbar spacer, `usePhone` and `useShortcut`, a bottom sheet that is the Studio's phone drawer, a dialog centered above the software keyboard, a page that holds still under either on a touch screen, no keyboard on open, one focus ring on a field, and focus that returns to what opened a dialog.

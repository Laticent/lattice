---
origin: 4024
priority: P3
recorded: 2026-12-12
area: website
deferred: off-path — D1 packages the app; this is a font audit of the Studio itself, which ships the same on the website
severity: low
swimlane: engineering/decisions/2026-09-24-lattice-studio-desktop.md
source: https://github.com/Laticent/lattice/issues/4024
---

# On a bare Fedora, the Studio's editor serif and the ⌘ key hint fall back

```text
  P3 · [no ticket] check which Studio text relies on system fonts in the desktop app
       why now   — the rpm, launched in a bare fedora:41 container (D1), drew Compose's
                   headings in a sans and the search pill's ⌘K as a box. Ubuntu drew both.
                   Fedora Workstation ships more fonts, so a real desktop may not show it.
       done when — the editor's face and the key hint render the same on a minimal Fedora,
                   or the deps name the font package; screenshot before and after
       cost      — S: find the font stack, self-host or depend on the font, or draw ⌘ (#29)
```

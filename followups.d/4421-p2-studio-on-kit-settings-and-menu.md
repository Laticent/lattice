---
origin: 4421
priority: P2
recorded: 2026-12-21
area: website
severity: low
swimlane: docs/src/components/ui/SKILL.md
deferred: blocked — the typography slice comes first and sets the type roles these parts use; the Studio's versions also need app-only slots first
source: https://github.com/Laticent/lattice/pull/4421
---

# Draw the Studio's Settings and ☰ menu with the kit's `settings-window` and `app-menu`

ui-kit slice 4 (#4421) added `settings-window` and `app-menu` to the kit, built from the Studio's own patterns
(`engineering/decisions/2026-12-12-studio-settings-ia.md` §3 and §4). The Studio still draws its own:
`SettingsFrame` in `docs/src/components/studio/panel-shells.tsx`, `StudioMenuBody.tsx`, and the phone drawer in
`StudioDrawer.tsx`. Two copies of one pattern drift, so the Studio should move onto the kit's.

## Why not in #4421

- **Type first.** The typography slice is next on the ui-kit line, and it sets the kit's type roles. These rows use
  13px and 11px today; moving the Studio now and again after the type roles would change its look twice.
- **App-only parts.** The Studio's versions use pieces the kit does not have: `PanelBody` and `PanelDock`
  (`ui/panel.tsx`), the settings search (`settings-map.ts`), the tour doors and the light/dark footer row. The kit
  parts need slots for them first.

done when — `SettingsFrame` renders through `settings-window`, and the ☰ dropdown and the phone drawer render through
`app-menu`. A production-build diff of Settings and ☰ at 1440, 820 and 390, light and dark, shows only named
changes, the Settings and menu e2e specs pass by mouse and by touch, and the route budget holds.
